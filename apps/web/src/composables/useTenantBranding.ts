import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import { getPublicTenant } from '../api/public';
import { resolveTenantSlug } from '../lib/tenant';
import { useAuthStore } from '../stores/auth';

/**
 * Tenant branding for public pages and the footer. A signed-in session already carries the tenant, so the public lookup
 * only runs while anonymous. The explicit `?tenant=` query and a tenant subdomain both select the workspace.
 */
export function useTenantBranding() {
  const route = useRoute();
  const auth = useAuthStore();

  const slug = computed(() => {
    const requested = route.query['tenant'];
    const explicit = Array.isArray(requested) ? requested[0] : requested;
    return resolveTenantSlug(
      typeof explicit === 'string' ? explicit : undefined,
      window.location.hostname,
      import.meta.env['VITE_TENANT_BASE_DOMAIN'] as string | undefined,
    );
  });

  const query = useQuery({
    queryKey: computed(() => ['public', 'tenant', slug.value ?? 'default']),
    queryFn: () => getPublicTenant(slug.value),
    enabled: computed(() => auth.user === null),
    staleTime: 5 * 60_000,
    retry: false,
  });

  return {
    slug,
    tenant: computed(() => auth.user?.tenant ?? query.data.value ?? null),
    isPending: computed(() => auth.user === null && query.isPending.value),
    isError: computed(() => auth.user === null && query.isError.value),
    refetch: query.refetch,
  };
}
