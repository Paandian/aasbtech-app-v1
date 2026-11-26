const TENANT_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const RESERVED = new Set(['www', 'app', 'api', 'admin', 'v4', 'staging', 'uat', 'demo', 'dev']);

/**
 * The workspace slug a public page is being viewed for. An explicit `?tenant=` wins. A tenant subdomain is only trusted
 * under the configured base domain (`VITE_TENANT_BASE_DOMAIN`), so the product's own host (`v4.aasbtech.com`) is never
 * mistaken for a tenant. Without either, the API falls back to the single active tenant.
 */
export function resolveTenantSlug(
  explicit: string | undefined,
  hostname: string,
  baseDomain?: string,
): string | undefined {
  const requested = explicit?.trim().toLowerCase();
  if (requested) return TENANT_SLUG.test(requested) ? requested : undefined;

  const host = hostname.trim().toLowerCase();
  const base = baseDomain?.trim().toLowerCase().replace(/^\./, '');
  if (!host || !base) return undefined;

  if (host.endsWith(`.${base}`)) {
    const first = host.slice(0, -(base.length + 1));
    if (first && !first.includes('.') && !RESERVED.has(first) && TENANT_SLUG.test(first)) return first;
  }

  return undefined;
}
