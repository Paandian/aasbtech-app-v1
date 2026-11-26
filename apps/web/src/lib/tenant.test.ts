import { describe, expect, it } from 'vitest';

import { resolveTenantSlug } from './tenant';

describe('tenant slug resolution', () => {
  it('uses an explicit query slug', () => {
    expect(resolveTenantSlug('AASB', 'localhost')).toBe('aasb');
    expect(resolveTenantSlug('second-firm', 'app.example.com')).toBe('second-firm');
  });

  it('reads a tenant subdomain only under the configured base domain', () => {
    expect(resolveTenantSlug(undefined, 'aasb.aasbtech.com', 'aasbtech.com')).toBe('aasb');
    expect(resolveTenantSlug(undefined, 'aasb.localhost', 'localhost')).toBe('aasb');
    expect(resolveTenantSlug(undefined, 'aasb.aasbtech.com')).toBeUndefined();
    expect(resolveTenantSlug(undefined, 'aasb.aasbtech.com', 'example.com')).toBeUndefined();
  });

  it('stays on the default tenant for the product host, a reserved label or an IP', () => {
    expect(resolveTenantSlug(undefined, 'v4.aasbtech.com', 'aasbtech.com')).toBeUndefined();
    expect(resolveTenantSlug(undefined, 'www.aasbtech.com', 'aasbtech.com')).toBeUndefined();
    expect(resolveTenantSlug(undefined, 'staging.aasbtech.com', 'aasbtech.com')).toBeUndefined();
    expect(resolveTenantSlug(undefined, '127.0.0.1', 'aasbtech.com')).toBeUndefined();
    expect(resolveTenantSlug(undefined, 'nested.aasb.aasbtech.com', 'aasbtech.com')).toBeUndefined();
  });

  it('ignores an invalid explicit slug', () => {
    expect(resolveTenantSlug('Bad Slug!', 'localhost')).toBeUndefined();
    expect(resolveTenantSlug('-leading', 'localhost')).toBeUndefined();
  });
});
