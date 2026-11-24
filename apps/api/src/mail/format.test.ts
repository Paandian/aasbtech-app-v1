import { describe, expect, it } from 'vitest';

import { escapeHtml, formatPayload, humanizeCode, humanizeKey, maskEmail } from './format.js';

describe('mail formatting', () => {
  it('masks an address and survives a malformed one', () => {
    expect(maskEmail('manager@aasb.local')).toBe('m***@aasb.local');
    expect(maskEmail('nonsense')).toBe('***');
  });

  it('humanizes a template code and a payload key differently', () => {
    expect(humanizeCode('CASE_ASSIGNED')).toBe('Case Assigned');
    expect(humanizeCode('')).toBe('Notification');
    expect(humanizeKey('casefile_id')).toBe('Casefile id');
  });

  it('escapes HTML metacharacters', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });

  it('renders a payload as readable lines and ignores non-objects', () => {
    expect(formatPayload({ casefile_id: 42, phase: 'INTAKE', nested: { a: 1 } })).toEqual([
      'Casefile id: 42',
      'Phase: INTAKE',
      'Nested: {"a":1}',
    ]);
    expect(formatPayload(null)).toEqual([]);
    expect(formatPayload(['a'])).toEqual([]);
  });
});
