import { describe, expect, it } from 'vitest';

import { readCookie } from './cookies.js';

describe('readCookie', () => {
  it('finds a cookie among several', () => {
    expect(readCookie('theme=dark; aasb_refresh=abc123; other=1', 'aasb_refresh')).toBe('abc123');
  });

  it('decodes an encoded value', () => {
    expect(readCookie('aasb_refresh=a%2Fb%2Bc', 'aasb_refresh')).toBe('a/b+c');
  });

  it('returns null for a missing header, a missing name, an empty value or malformed encoding', () => {
    expect(readCookie(undefined, 'aasb_refresh')).toBeNull();
    expect(readCookie('theme=dark', 'aasb_refresh')).toBeNull();
    expect(readCookie('aasb_refresh=', 'aasb_refresh')).toBeNull();
    expect(readCookie('aasb_refresh=%E0%A4%A', 'aasb_refresh')).toBeNull();
  });

  it('does not match a name by prefix', () => {
    expect(readCookie('x_aasb_refresh=value', 'aasb_refresh')).toBeNull();
  });
});
