import sharp, { type Sharp } from 'sharp';

export const MAX_INPUT_PIXELS = 40_000_000;
export const CHAT_VARIANT_MAX_DIM = 600;
export const FULL_VARIANT_MAX_DIM = 1600;
export const WEBP_QUALITY = 80;
export const WEBP_EFFORT = 4;

export type SupportedImageFormat = 'png' | 'jpeg' | 'heic' | 'tiff' | 'bmp';

export interface ProcessedImageVariants {
  chatBuffer: Buffer;
  fullBuffer: Buffer;
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageValidationError';
  }
}

const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
]);

const UNSUPPORTED_ANIMATED_MSG =
  'GIF and WebP images are not supported. Please upload a PNG, JPEG, HEIC, HEIF, TIFF, or BMP image.';

const SVG_XSS_MSG =
  'SVG and HTML files are not allowed for security reasons. Please upload a PNG, JPEG, HEIC, HEIF, TIFF, or BMP image.';

const INVALID_IMAGE_MSG =
  'The uploaded file is not a valid or supported image. Please upload a valid PNG, JPEG, HEIC, HEIF, TIFF, or BMP image.';

function isHeicOrHeif(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  // ISO Base Media File Format: box size (4 bytes) + 'ftyp' (4 bytes)
  if (buffer.toString('ascii', 4, 8) !== 'ftyp') return false;

  const boxSize = buffer.readUInt32BE(0);
  const majorBrand = buffer.toString('ascii', 8, 12);
  if (HEIF_BRANDS.has(majorBrand)) return true;

  // Check compatible brands starting at offset 16 within the ftyp box
  const limit = Math.min(buffer.length, Math.max(16, boxSize));
  for (let offset = 16; offset + 4 <= limit; offset += 4) {
    const brand = buffer.toString('ascii', offset, offset + 4);
    if (HEIF_BRANDS.has(brand)) return true;
  }

  return false;
}

/**
 * Validates the uploaded file's magic bytes and rejects unsupported,
 * broken, or potentially malicious formats (e.g. .exe renamed to .jpg, SVG XSS, GIF, WebP).
 */
export function detectImageFormat(buffer: Buffer): SupportedImageFormat {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new ImageValidationError(INVALID_IMAGE_MSG);
  }

  // Block GIF (GIF87a / GIF89a)
  const header6 = buffer.toString('ascii', 0, Math.min(6, buffer.length));
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    throw new ImageValidationError(UNSUPPORTED_ANIMATED_MSG);
  }

  // Block WebP (RIFF....WEBP)
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    throw new ImageValidationError(UNSUPPORTED_ANIMATED_MSG);
  }

  // Block SVG / XML / HTML XSS payloads
  const textPrefix = buffer
    .toString('utf8', 0, Math.min(512, buffer.length))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  if (
    textPrefix.startsWith('<svg') ||
    textPrefix.startsWith('<?xml') ||
    textPrefix.startsWith('<!doctype') ||
    textPrefix.startsWith('<html') ||
    textPrefix.startsWith('<script')
  ) {
    throw new ImageValidationError(SVG_XSS_MSG);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // BMP: 42 4D ('BM')
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'bmp';
  }

  // TIFF: little-endian (49 49 2A 00) or big-endian (4D 4D 00 2A)
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return 'tiff';
  }

  // HEIC / HEIF
  if (isHeicOrHeif(buffer)) {
    return 'heic';
  }

  throw new ImageValidationError(INVALID_IMAGE_MSG);
}

function createVariantPipeline(
  base: Sharp,
  maxDimension: number
): Promise<Buffer> {
  return base
    .clone()
    .resize(maxDimension, maxDimension, {
      fit: 'inside',
      withoutEnlargement: true,
      kernel: sharp.kernel.lanczos3,
    })
    .webp({ quality: WEBP_QUALITY, effort: WEBP_EFFORT })
    .toBuffer();
}

/**
 * Validates magic bytes, enforces the 40MP pixel cap, auto-rotates via EXIF,
 * strips all EXIF/GPS metadata, and produces chat + full-screen .webp variants.
 */
export async function processUploadedImage(
  buffer: Buffer
): Promise<ProcessedImageVariants> {
  detectImageFormat(buffer);

  try {
    // 1. Set { limitInputPixels: 40_000_000, failOn: 'warning' }
    // 2. Call .rotate() (auto-orients and strips EXIF/GPS since withMetadata is not called)
    const base = sharp(buffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'warning',
    }).rotate();

    // 3. Resize with Lanczos3 + 4. Encode as .webp (quality: 80, effort: 4)
    const [chatBuffer, fullBuffer] = await Promise.all([
      createVariantPipeline(base, CHAT_VARIANT_MAX_DIM),
      createVariantPipeline(base, FULL_VARIANT_MAX_DIM),
    ]);

    return { chatBuffer, fullBuffer };
  } catch (err) {
    if (err instanceof ImageValidationError) {
      throw err;
    }

    const message = err instanceof Error ? err.message : '';
    if (/pixel limit/i.test(message)) {
      throw new ImageValidationError(
        'This image exceeds the maximum allowed resolution of 40 megapixels.'
      );
    }

    throw new ImageValidationError(
      'The uploaded image file appears to be corrupted or unreadable. Please try a different image.'
    );
  }
}
