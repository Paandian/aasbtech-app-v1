import 'dotenv/config';

import { createPrismaClient } from '../../apps/api/src/db/prisma.js';

/**
 * Guard for `pnpm db:migration`: migrations must be authored against MySQL 8, the production server.
 *
 * Prisma emits different DDL per server flavour (JSON becomes LONGTEXT on MariaDB, collation defaults differ), so a
 * migration authored on XAMPP's MariaDB would not describe the schema production runs. Applying migrations
 * (`pnpm db:deploy`) is fine on either server; creating them is not.
 */

const prisma = createPrismaClient();

try {
  const rows = await prisma.$queryRaw<Array<{ version: string }>>`SELECT VERSION() AS version`;
  const version = String(rows[0]?.version ?? '');

  if (/mariadb/i.test(version)) {
    console.error(`refusing to create a migration against ${version}`);
    console.error('Migrations are authored on MySQL 8 (docker-compose.dev.yml or a portable MySQL 8 server).');
    console.error('On a MariaDB/XAMPP machine use `pnpm db:deploy`, which applies the committed migrations unchanged.');
    process.exitCode = 1;
  } else {
    console.log(`migration target: ${version}`);
  }
} finally {
  await prisma.$disconnect();
}
