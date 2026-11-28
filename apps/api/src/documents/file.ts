import { basename } from 'node:path';

/** One upload ceiling for casefile documents and claim attachments. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docm',
  'docx',
  'dot',
  'xls',
  'xlsx',
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'bmp',
  'tif',
  'tiff',
  'gif',
  'rtf',
  'zip',
]);

export function isAllowedFile(originalName: string, mimeType: string): boolean {
  const extension = originalName.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_EXTENSIONS.has(extension)) return false;
  const mime = mimeType.toLowerCase();
  return !mime.startsWith('text/') && !mime.includes('javascript') && mime !== 'image/svg+xml';
}

/** Keeps the display name printable and bounded; the path never comes from the browser. */
export function cleanName(originalName: string): string {
  const name = basename(originalName.replaceAll('\\', '/'))
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .slice(0, 255);
  return name.length > 0 ? name : 'document';
}

/** RFC 6266: ASCII fallback plus the UTF-8 form, so a Malay or Chinese filename survives. */
export function fileDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
