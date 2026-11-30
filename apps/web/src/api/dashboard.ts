import { apiFetch } from './client';

import type { DirectorDashboard } from '@aasb/contracts';

export async function getDirectorDashboard(): Promise<DirectorDashboard> {
  return (await apiFetch<{ data: DirectorDashboard }>('/dashboard/director')).data;
}
