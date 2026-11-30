import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import {
  detectImageFormat,
  ImageValidationError,
  processUploadedImage,
} from '../src/services/imageProcessor.js';

describe('imageProcessor', () => {
  it('processes valid PNG, JPEG, and TIFF into chat (<=600) and full (<=1600) WebP variants', async () => {
    const baseImage = sharp({
      create: {
        width: 2400,
        height: 1200,
        channels: 3,
        background: { r: 40, g: 120, b: 200 },
      },
    });

    const buffers = await Promise.all([
      baseImage.clone().png().toBuffer(),
      baseImage.clone().jpeg().toBuffer(),
      baseImage.clone().tiff().toBuffer(),
    ]);

    for (const buf of buffers) {
      const { chatBuffer, fullBuffer } = await processUploadedImage(buf);
      const chatMeta = await sharp(chatBuffer).metadata();
      const fullMeta = await sharp(fullBuffer).metadata();

      expect(chatMeta.format).toBe('webp');
      expect(chatMeta.width).toBe(600);
      expect(chatMeta.height).toBe(300);

      expect(fullMeta.format).toBe('webp');
      expect(fullMeta.width).toBe(1600);
      expect(fullMeta.height).toBe(800);
    }
  });

  it('does not enlarge images smaller than the target dimensions', async () => {
    const smallPng = await sharp({
      create: {
        width: 200,
        height: 100,
        channels: 3,
        background: { r: 10, g: 20, b: 30 },
      },
    })
      .png()
      .toBuffer();

    const { chatBuffer, fullBuffer } = await processUploadedImage(smallPng);
    const chatMeta = await sharp(chatBuffer).metadata();
    const fullMeta = await sharp(fullBuffer).metadata();

    expect(chatMeta.width).toBe(200);
    expect(chatMeta.height).toBe(100);
    expect(fullMeta.width).toBe(200);
    expect(fullMeta.height).toBe(100);
  });

  it('auto-rotates according to EXIF orientation and strips EXIF/GPS metadata', async () => {
    const orientedJpeg = await sharp({
      create: {
        width: 400,
        height: 200,
        channels: 3,
        background: { r: 200, g: 50, b: 50 },
      },
    })
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: {
          IFD0: { Make: 'TestCamera' },
          IFD3: { GPSLatitudeRef: 'N' },
        },
      })
      .toBuffer();

    const { chatBuffer, fullBuffer } = await processUploadedImage(orientedJpeg);
    const chatMeta = await sharp(chatBuffer).metadata();
    const fullMeta = await sharp(fullBuffer).metadata();

    // Orientation 6 rotates 90 deg CW: 400x200 -> 200x400
    expect(chatMeta.width).toBe(200);
    expect(chatMeta.height).toBe(400);
    expect(chatMeta.exif).toBeUndefined();
    expect(fullMeta.exif).toBeUndefined();
  });

  it('rejects images exceeding 40 megapixels with a natural language error', async () => {
    const oversizedPng = await sharp({
      create: {
        width: 7000,
        height: 7000,
        channels: 3,
        background: { r: 0, g: 0, b: 0 },
      },
    })
      .png({ compressionLevel: 1 })
      .toBuffer();

    await expect(processUploadedImage(oversizedPng)).rejects.toThrowError(
      ImageValidationError
    );
    await expect(processUploadedImage(oversizedPng)).rejects.toThrowError(
      /40 megapixels/i
    );
  });

  it('blocks spoofed .exe files, SVG XSS, GIFs, WebPs, and corrupted files via magic bytes', async () => {
    const fakeExe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00This program cannot be run in DOS mode');
    await expect(processUploadedImage(fakeExe)).rejects.toThrowError(ImageValidationError);

    const svgXss = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
    await expect(processUploadedImage(svgXss)).rejects.toThrowError(/SVG/i);

    const gifBuf = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .gif()
      .toBuffer();
    await expect(processUploadedImage(gifBuf)).rejects.toThrowError(/GIF and WebP/i);

    const webpBuf = await sharp({
      create: { width: 10, height: 10, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .webp()
      .toBuffer();
    await expect(processUploadedImage(webpBuf)).rejects.toThrowError(/GIF and WebP/i);

    const brokenJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    await expect(processUploadedImage(brokenJpeg)).rejects.toThrowError(/corrupted|unreadable/i);
  });

  it('recognizes BMP and HEIC/HEIF magic bytes', () => {
    const bmpHeader = Buffer.from([0x42, 0x4d, 0x00, 0x00, 0x00, 0x00]);
    expect(detectImageFormat(bmpHeader)).toBe('bmp');

    const heicHeader = Buffer.from([
      0x00, 0x00, 0x00, 0x18,
      0x66, 0x74, 0x79, 0x70, // 'ftyp'
      0x68, 0x65, 0x69, 0x63, // 'heic'
      0x00, 0x00, 0x00, 0x00,
    ]);
    expect(detectImageFormat(heicHeader)).toBe('heic');
  });
});
