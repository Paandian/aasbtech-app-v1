import { PrismaMariaDb } from '@prisma/adapter-mariadb';

import { PrismaClient } from '../generated/prisma/client.js';

import { poolConfigFromUrl } from './connection.js';

/**
 * Prisma 7 no longer bundles a query engine: the connection is owned by a driver adapter, and the MariaDB driver
 * speaks to MySQL 8 fine. One client per process (srs/to-be/01 "Data access").
 *
 * The pool pins `time_zone='+00:00'` on every connection because the shared V3 MySQL instance runs at `+08`; see
 * `db/connection.ts`. The client itself is generated into src/generated/prisma and is gitignored.
 */
export function createPrismaClient(): PrismaClient {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }
  const adapter = new PrismaMariaDb(poolConfigFromUrl(url));
  return new PrismaClient({ adapter });
}
