import { Router, type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import type { PrismaClient } from '@prisma/client';
import { extractPlainText, sanitizeTipTapHtml } from '../utils/sanitize.js';
import {
  isAllowedImageMimeType,
  isValidUuidV4,
  MAX_IMAGE_SIZE_BYTES,
  MAX_TEXT_LENGTH,
  validateDisplayName,
} from '../utils/validation.js';
import type { UploadedImageResult } from '../services/seaweedfs.js';
import {
  ImageValidationError,
  processUploadedImage,
} from '../services/imageProcessor.js';

export interface RoomsRouterDeps {
  prisma: Pick<PrismaClient, 'room' | 'message'>;
  uploadImage: (
    chatBuffer: Buffer,
    fullBuffer: Buffer
  ) => Promise<UploadedImageResult>;
  broadcastToRoom: (roomId: number, payload: Record<string, unknown>) => void;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedImageMimeType(file.mimetype)) {
      cb(
        new Error(
          'Only PNG, JPEG, HEIC, HEIF, TIFF, and BMP images are allowed (GIF and WebP are not accepted).'
        )
      );
      return;
    }
    cb(null, true);
  },
});

function handleUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  upload.single('image')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Image attachment must be 10 MB or smaller.' });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        res.status(400).json({ error: 'Maximum 1 picture attachment per message is allowed.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }

    if (err instanceof Error) {
      res.status(400).json({ error: err.message });
      return;
    }

    res.status(400).json({ error: 'Invalid file upload.' });
  });
}

export function createRoomsRouter(deps: RoomsRouterDeps): Router {
  const router = Router();
  const { prisma, uploadImage, broadcastToRoom } = deps;

  router.get('/', async (_req, res) => {
    try {
      const rooms = await prisma.room.findMany({
        orderBy: { id: 'asc' },
      });
      res.json({ rooms });
    } catch (err) {
      console.error('Failed to fetch rooms:', err);
      res.status(500).json({ error: 'Failed to load chat rooms.' });
    }
  });

  router.get('/:roomId/messages', async (req, res) => {
    const roomId = Number(req.params.roomId);
    if (!Number.isInteger(roomId) || roomId <= 0) {
      res.status(400).json({ error: 'Invalid roomId.' });
      return;
    }

    try {
      const room = await prisma.room.findUnique({ where: { id: roomId } });
      if (!room) {
        res.status(404).json({ error: 'Chat room not found.' });
        return;
      }

      const messages = await prisma.message.findMany({
        where: { roomId },
        orderBy: { messageId: 'asc' },
      });

      res.json({ room, messages });
    } catch (err) {
      console.error('Failed to fetch room messages:', err);
      res.status(500).json({ error: 'Failed to load chat history.' });
    }
  });

  router.post('/:roomId/messages', handleUploadMiddleware, async (req, res) => {
    const roomId = Number(req.params.roomId);
    if (!Number.isInteger(roomId) || roomId <= 0) {
      res.status(400).json({ error: 'Invalid roomId.' });
      return;
    }

    const { displayName, clientMessageId, content } = req.body as {
      displayName?: string;
      clientMessageId?: string;
      content?: string;
    };

    const nameCheck = validateDisplayName(displayName);
    if (!nameCheck.valid) {
      res.status(400).json({ error: nameCheck.error });
      return;
    }
    const cleanDisplayName = nameCheck.value;

    if (!isValidUuidV4(clientMessageId)) {
      res.status(400).json({ error: 'clientMessageId must be a valid UUID v4.' });
      return;
    }

    const file = req.file;

    try {
      const existing = await prisma.message.findUnique({
        where: { clientMessageId },
      });

      if (existing) {
        res.status(200).json({ message: existing, duplicate: true });
        return;
      }

      const room = await prisma.room.findUnique({ where: { id: roomId } });
      if (!room) {
        res.status(404).json({ error: 'Chat room not found.' });
        return;
      }

      const rawHtml = typeof content === 'string' ? content : '';
      const sanitizedHtml = rawHtml ? sanitizeTipTapHtml(rawHtml) : '';
      const plainText = sanitizedHtml ? extractPlainText(sanitizedHtml) : '';

      if (plainText.length > MAX_TEXT_LENGTH) {
        res.status(400).json({
          error: `Message text exceeds the ${MAX_TEXT_LENGTH} character limit.`,
        });
        return;
      }

      const hasText = plainText.trim().length > 0;
      const hasImage = Boolean(file);

      if (!hasText && !hasImage) {
        res.status(400).json({
          error: 'Empty messages or messages with only whitespace are not allowed.',
        });
        return;
      }

      let imageUrl: string | null = null;
      let fullImageUrl: string | null = null;
      if (file) {
        let processed;
        try {
          processed = await processUploadedImage(file.buffer);
        } catch (imgErr) {
          if (imgErr instanceof ImageValidationError) {
            res.status(400).json({ error: imgErr.message });
            return;
          }
          throw imgErr;
        }
        const uploaded = await uploadImage(processed.chatBuffer, processed.fullBuffer);
        imageUrl = uploaded.imageUrl;
        fullImageUrl = uploaded.fullImageUrl;
      }

      try {
        const saved = await prisma.message.create({
          data: {
            clientMessageId,
            roomId,
            senderName: cleanDisplayName,
            content: hasText ? sanitizedHtml : null,
            format: 'tiptap-html',
            version: 1,
            imageUrl,
            fullImageUrl,
          },
        });

        broadcastToRoom(roomId, {
          type: 'message',
          message: saved,
        });

        res.status(201).json({ message: saved, duplicate: false });
      } catch (createErr: unknown) {
        // Handle concurrent retry race condition on unique clientMessageId
        if (
          typeof createErr === 'object' &&
          createErr !== null &&
          'code' in createErr &&
          (createErr as { code?: string }).code === 'P2002'
        ) {
          const raceExisting = await prisma.message.findUnique({
            where: { clientMessageId },
          });
          if (raceExisting) {
            res.status(200).json({ message: raceExisting, duplicate: true });
            return;
          }
        }
        throw createErr;
      }
    } catch (err) {
      console.error('Failed to save message:', err);
      res.status(500).json({ error: 'Failed to save message.' });
    }
  });

  return router;
}
