export const MAX_TEXT_LENGTH = 2000;
export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DISPLAY_NAME_LENGTH = 30;

export const DISPLAY_NAME_REQUIRED_ERROR =
  'You must type in a display name before joining a chat room.';
export const DISPLAY_NAME_LENGTH_ERROR =
  'Display name must be between 1 and 30 characters.';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/bmp',
  'image/x-ms-bmp',
]);

export function isValidUuidV4(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_REGEX.test(value.trim());
}

export type DisplayNameValidationResult =
  | { valid: true; value: string }
  | { valid: false; error: string };

export function validateDisplayName(value: unknown): DisplayNameValidationResult {
  if (typeof value !== 'string') {
    return { valid: false, error: DISPLAY_NAME_REQUIRED_ERROR };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: DISPLAY_NAME_REQUIRED_ERROR };
  }
  if (trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    return { valid: false, error: DISPLAY_NAME_LENGTH_ERROR };
  }
  return { valid: true, value: trimmed };
}

export function isValidDisplayName(value: unknown): value is string {
  return validateDisplayName(value).valid;
}

export function isAllowedImageMimeType(mimeType: string): boolean {
  return ALLOWED_IMAGE_MIME_TYPES.has(mimeType.toLowerCase());
}
