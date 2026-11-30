import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';

const FILER_URL = process.env.SEAWEEDFS_FILER_URL || 'http://localhost:8888';
const BUCKET_PATH = process.env.SEAWEEDFS_BUCKET_PATH || '/chat-images';

export interface UploadedImageResult {
  filename: string;
  imageUrl: string;
  fullImageUrl: string;
}

async function fetchFromSeaweedFS(
  targetUrl: string,
  init?: RequestInit
): Promise<Response> {
  try {
    return await fetch(targetUrl, init);
  } catch (err) {
    const causeCode =
      err instanceof Error &&
      'cause' in err &&
      typeof err.cause === 'object' &&
      err.cause !== null &&
      'code' in err.cause
        ? (err.cause as { code?: string }).code
        : undefined;

    if (causeCode === 'ECONNREFUSED') {
      throw new Error(
        `SeaweedFS filer is unreachable at ${FILER_URL}. Make sure SeaweedFS is running (e.g., "npm run dev:seaweedfs").`,
        { cause: err }
      );
    }
    throw err;
  }
}

async function putWebpToSeaweedFS(buffer: Buffer, filename: string): Promise<void> {
  const targetUrl = `${FILER_URL.replace(/\/$/, '')}${BUCKET_PATH}/${filename}`;
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: 'image/webp' });
  formData.append('file', blob, filename);

  const response = await fetchFromSeaweedFS(targetUrl, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(
      `SeaweedFS upload failed (${response.status}): ${errorText || response.statusText}`
    );
  }
}

export async function uploadImageVariantsToSeaweedFS(
  chatBuffer: Buffer,
  fullBuffer: Buffer
): Promise<UploadedImageResult> {
  const id = uuidv4();
  const chatFilename = `${id}-chat.webp`;
  const fullFilename = `${id}-full.webp`;

  await Promise.all([
    putWebpToSeaweedFS(chatBuffer, chatFilename),
    putWebpToSeaweedFS(fullBuffer, fullFilename),
  ]);

  return {
    filename: chatFilename,
    imageUrl: `/api/images/${chatFilename}`,
    fullImageUrl: `/api/images/${fullFilename}`,
  };
}

export async function fetchImageFromSeaweedFS(filename: string): Promise<Response> {
  const cleanName = path.basename(filename);
  const targetUrl = `${FILER_URL.replace(/\/$/, '')}${BUCKET_PATH}/${cleanName}`;
  return fetchFromSeaweedFS(targetUrl);
}
