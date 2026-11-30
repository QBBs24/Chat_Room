import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { v4 as uuidv4 } from 'uuid';
import { createApp } from '../src/app.js';

interface StoredMessage {
  messageId: number;
  clientMessageId: string;
  roomId: number;
  senderName: string;
  content: string | null;
  format: string;
  version: number;
  imageUrl: string | null;
  fullImageUrl: string | null;
  createdAt: Date;
}

function createMockDeps() {
  const rooms = [
    { id: 1, name: 'General', description: 'General chat', createdAt: new Date() },
    { id: 2, name: 'Random', description: 'Random chat', createdAt: new Date() },
  ];
  const messages: StoredMessage[] = [];
  let nextId = 1;

  const prisma = {
    room: {
      findMany: vi.fn(async () => rooms),
      findUnique: vi.fn(async ({ where }: { where: { id: number } }) =>
        rooms.find((r) => r.id === where.id) ?? null
      ),
    },
    message: {
      findMany: vi.fn(async ({ where }: { where: { roomId: number } }) =>
        messages
          .filter((m) => m.roomId === where.roomId)
          .sort((a, b) => a.messageId - b.messageId)
      ),
      findUnique: vi.fn(async ({ where }: { where: { clientMessageId: string } }) =>
        messages.find((m) => m.clientMessageId === where.clientMessageId) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Omit<StoredMessage, 'messageId' | 'createdAt'> }) => {
        if (messages.some((m) => m.clientMessageId === data.clientMessageId)) {
          const err = new Error('Unique constraint failed') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const created: StoredMessage = {
          ...data,
          messageId: nextId++,
          createdAt: new Date(),
        };
        messages.push(created);
        return created;
      }),
    },
  };

  const uploadImage = vi.fn(async (_chatBuf: Buffer, _fullBuf: Buffer) => ({
    filename: 'mock-chat.webp',
    imageUrl: '/api/images/mock-chat.webp',
    fullImageUrl: '/api/images/mock-full.webp',
  }));

  const broadcastToRoom = vi.fn();

  return { prisma, uploadImage, broadcastToRoom, messages };
}

describe('Chat Rooms API', () => {
  let deps: ReturnType<typeof createMockDeps>;

  beforeEach(() => {
    deps = createMockDeps();
  });

  it('lists the 2 seeded rooms', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);
    const res = await request(app).get('/api/rooms');
    expect(res.status).toBe(200);
    expect(res.body.rooms).toHaveLength(2);
    expect(res.body.rooms[0].name).toBe('General');
  });

  it('rejects joining/posting without a display name with natural language error', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);
    const res = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', '   ')
      .field('clientMessageId', uuidv4())
      .field('content', '<p>Hello</p>');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('You must type in a display name before joining a chat room.');
  });

  it('rejects display names exceeding 30 characters and trims valid 1-30 char names', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);

    const tooLongRes = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'a'.repeat(31))
      .field('clientMessageId', uuidv4())
      .field('content', '<p>Hello</p>');

    expect(tooLongRes.status).toBe(400);
    expect(tooLongRes.body.error).toBe('Display name must be between 1 and 30 characters.');

    const exact30WithSpaces = `  ${'b'.repeat(30)}  `;
    const okRes = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', exact30WithSpaces)
      .field('clientMessageId', uuidv4())
      .field('content', '<p>Hello</p>');

    expect(okRes.status).toBe(201);
    expect(okRes.body.message.senderName).toBe('b'.repeat(30));
  });

  it('denies empty or whitespace-only messages without an image', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);
    const res = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', uuidv4())
      .field('content', '<p>   &nbsp;  </p>');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/empty|whitespace/i);
  });

  it('sanitizes TipTap HTML, saves format & version, and broadcasts after DB save', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);
    const cid = uuidv4();
    const res = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', cid)
      .field(
        'content',
        '<p><strong>Bold</strong> <script>alert(1)</script><a href="javascript:alert(1)">bad</a> <a href="https://example.com">good</a></p>'
      );

    expect(res.status).toBe(201);
    expect(res.body.duplicate).toBe(false);
    expect(res.body.message.format).toBe('tiptap-html');
    expect(res.body.message.version).toBe(1);
    expect(res.body.message.content).not.toContain('<script>');
    expect(res.body.message.content).not.toContain('javascript:');
    expect(res.body.message.content).toContain('https://example.com');
    expect(deps.broadcastToRoom).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate entries when retrying with the same clientMessageId', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);
    const cid = uuidv4();

    const first = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', cid)
      .field('content', '<p>Hello once</p>');

    expect(first.status).toBe(201);
    expect(first.body.message.messageId).toBe(1);

    const retry = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', cid)
      .field('content', '<p>Hello once</p>');

    expect(retry.status).toBe(200);
    expect(retry.body.duplicate).toBe(true);
    expect(retry.body.message.messageId).toBe(1);
    expect(deps.messages).toHaveLength(1);
    expect(deps.broadcastToRoom).toHaveBeenCalledTimes(1);
  });

  it('rejects text exceeding 2000 characters', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);
    const longText = 'a'.repeat(2001);
    const res = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', uuidv4())
      .field('content', `<p>${longText}</p>`);

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('2000');
  });

  it('allows image-only messages and rejects non-image attachments', async () => {
    const app = createApp(deps as unknown as Parameters<typeof createApp>[0]);

    const badRes = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', uuidv4())
      .attach('image', Buffer.from('hello'), {
        filename: 'note.txt',
        contentType: 'text/plain',
      });
    expect(badRes.status).toBe(400);

    const spoofedExeRes = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', uuidv4())
      .attach('image', Buffer.from('MZ\x90\x00This is an exe'), {
        filename: 'malware.jpg',
        contentType: 'image/jpeg',
      });
    expect(spoofedExeRes.status).toBe(400);
    expect(spoofedExeRes.body.error).toMatch(/not a valid or supported image/i);

    const validPng = await sharp({
      create: { width: 100, height: 80, channels: 3, background: { r: 10, g: 200, b: 100 } },
    })
      .png()
      .toBuffer();

    const goodRes = await request(app)
      .post('/api/rooms/1/messages')
      .field('displayName', 'Alice')
      .field('clientMessageId', uuidv4())
      .attach('image', validPng, {
        filename: 'pic.png',
        contentType: 'image/png',
      });
    expect(goodRes.status).toBe(201);
    expect(goodRes.body.message.imageUrl).toBe('/api/images/mock-chat.webp');
    expect(goodRes.body.message.fullImageUrl).toBe('/api/images/mock-full.webp');
    expect(goodRes.body.message.content).toBeNull();
  });
});
