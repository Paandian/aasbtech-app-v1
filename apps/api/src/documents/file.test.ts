import { describe, expect, it } from 'vitest';

import { cleanName, fileDisposition, isAllowedFile } from './file.js';

describe('document file rules', () => {
  it('accepts the casefile allowlist and rejects SVG/script/text', () => {
    expect(isAllowedFile('report.pdf', 'application/pdf')).toBe(true);
    expect(isAllowedFile('scan.JPG', 'image/jpeg')).toBe(true);
    expect(isAllowedFile('claim.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(true);
    expect(isAllowedFile('notes.txt', 'text/plain')).toBe(false);
    expect(isAllowedFile('logo.svg', 'image/svg+xml')).toBe(false);
    expect(isAllowedFile('payload.html', 'application/xhtml+xml')).toBe(false);
    expect(isAllowedFile('no-extension', 'application/pdf')).toBe(false);
  });

  it('strips path segments and control characters from the display name', () => {
    expect(cleanName('..\\..\\etc\\passwd.pdf')).toBe('passwd.pdf');
    expect(cleanName('claim\u0000.pdf')).toBe('claim.pdf');
    expect(cleanName('   ')).toBe('document');
  });

  it('keeps a UTF-8 filename in the disposition header', () => {
    expect(fileDisposition('tuntutan 2026.pdf')).toBe(
      `attachment; filename="tuntutan 2026.pdf"; filename*=UTF-8''tuntutan%202026.pdf`,
    );
  });
});
