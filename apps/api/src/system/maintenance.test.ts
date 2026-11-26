import { describe, expect, it, vi } from 'vitest';

import { createMaintenanceService, DEFAULT_MAINTENANCE_MESSAGE } from './maintenance.js';

import type { PrismaClient } from '../generated/prisma/client.js';

function fakePrisma(rows: Array<{ key: string; value: unknown }>) {
  return {
    setting: { findMany: vi.fn(async () => rows) },
    tenant: { findFirst: vi.fn(async () => ({ id: 1n })) },
  } as unknown as PrismaClient;
}

function future(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function past(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

describe('maintenance state', () => {
  it('is off when the switch is absent or false', async () => {
    const service = createMaintenanceService(fakePrisma([]));
    const state = await service.get(1n);

    expect(state).toMatchObject({
      enabled: false,
      active: false,
      state: 'off',
      message: DEFAULT_MAINTENANCE_MESSAGE,
      starts_at: null,
      ends_at: null,
    });
  });

  it('is active immediately when enabled without a window', async () => {
    const service = createMaintenanceService(fakePrisma([{ key: 'maintenance.enabled', value: true }]));
    const state = await service.get(1n);
    expect(state).toMatchObject({ enabled: true, active: true, state: 'active' });
  });

  it('is scheduled before the window starts', async () => {
    const start = future(60);
    const end = future(120);
    const service = createMaintenanceService(
      fakePrisma([
        { key: 'maintenance.enabled', value: true },
        { key: 'maintenance.starts_at', value: start },
        { key: 'maintenance.ends_at', value: end },
      ]),
    );

    const state = await service.get(1n);
    expect(state).toMatchObject({ enabled: true, active: false, state: 'scheduled', starts_at: start, ends_at: end });
  });

  it('is active inside the window and expired after it', async () => {
    const start = past(60);
    const end = future(60);
    const service = createMaintenanceService(
      fakePrisma([
        { key: 'maintenance.enabled', value: true },
        { key: 'maintenance.starts_at', value: start },
        { key: 'maintenance.ends_at', value: end },
      ]),
    );
    expect(await service.get(1n)).toMatchObject({ active: true, state: 'active' });

    const expired = createMaintenanceService(
      fakePrisma([
        { key: 'maintenance.enabled', value: true },
        { key: 'maintenance.starts_at', value: past(120) },
        { key: 'maintenance.ends_at', value: past(60) },
      ]),
    );
    expect(await expired.get(1n)).toMatchObject({ active: false, state: 'expired' });
  });

  it('uses the configured message and falls back to the default for a blank one', async () => {
    const custom = createMaintenanceService(
      fakePrisma([
        { key: 'maintenance.enabled', value: true },
        { key: 'maintenance.message', value: '  Planned upgrade  ' },
      ]),
    );
    expect((await custom.get(1n)).message).toBe('Planned upgrade');

    const blank = createMaintenanceService(
      fakePrisma([
        { key: 'maintenance.enabled', value: true },
        { key: 'maintenance.message', value: '   ' },
      ]),
    );
    expect((await blank.get(1n)).message).toBe(DEFAULT_MAINTENANCE_MESSAGE);
  });

  it('resolves the active tenant for the public sign-in banner', async () => {
    const prisma = fakePrisma([{ key: 'maintenance.enabled', value: true }]);
    const service = createMaintenanceService(prisma);
    expect(await service.forPublic()).toMatchObject({ enabled: true, active: true });
  });
});
