# Working on a machine without Docker

Two setups are supported. Both run the same code; they differ in how close the database is to production.

|                      | XAMPP MariaDB 10.4         | MySQL 8.0 (Docker or portable) | Production           |
| -------------------- | -------------------------- | ------------------------------ | -------------------- |
| V4 schema            | applies                    | applies                        | —                    |
| Collation            | `utf8mb4_general_ci`       | `utf8mb4_0900_ai_ci`           | `utf8mb4_0900_ai_ci` |
| `JSON` columns       | `LONGTEXT` (`utf8mb4_bin`) | native `JSON`                  | native `JSON`        |
| `ONLY_FULL_GROUP_BY` | supported, off by default  | on                             | on                   |
| Strict writes        | off by default             | on                             | on                   |
| Authoring migrations | **no**                     | **yes**                        | —                    |

All four rows above were measured on this machine, not assumed.

## The one rule that matters

**Migrations are authored on MySQL 8 only.** Apply them anywhere.

```bash
pnpm db:deploy     # apply committed migrations — safe on MariaDB and MySQL 8
pnpm db:migration  # create a migration — refuses to run on MariaDB (scripts/db/require-mysql8.mjs)
```

The reason is concrete: on MariaDB, Prisma emits `LONGTEXT` where MySQL 8 emits `JSON`. A migration authored on XAMPP
would therefore describe a schema production does not run. Applying the committed migration on MariaDB is fine — the
reverse is not.

## Option A — XAMPP MariaDB (everyday UI, API and workflow work)

1. Create the schema:

   ```sql
   CREATE DATABASE aasbtech_app_v1 CHARACTER SET utf8mb4;
   ```

2. Point `.env` at it:

   ```env
   DATABASE_URL="mysql://root@127.0.0.1:3306/aasbtech_app_v1"
   ```

3. Make XAMPP strict. Edit `C:\xampp\mysql\bin\my.ini`, under `[mysqld]`:

   ```ini
   sql_mode="STRICT_ALL_TABLES,ONLY_FULL_GROUP_BY,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION"
   ```

   Restart MySQL from the XAMPP control panel. Without this, a truncated string or a zero date silently succeeds in
   development and fails in production.

4. Apply and seed:

   ```bash
   pnpm db:deploy
   pnpm db:seed
   ```

### What is still not identical

- **Collation.** `utf8mb4_general_ci` sorts and compares slightly differently from `0900_ai_ci` (accent handling, a few
  symbols). Anything that depends on ordering by a name, or on a unique string match with accents, must be checked on
  MySQL 8.
- **JSON.** Stored as `LONGTEXT`; Prisma reads and writes it identically, but raw JSON SQL differs. Do not use
  `JSON_TABLE` in reports — MariaDB does not have it, and it is not needed for any of the 17 reports.
- **No `CHECK` constraints or generated columns** are used anywhere in the schema, so there is nothing else to diverge
  on. That was a deliberate design choice (`docs/decisions.md` #1).

This is the right setup for building screens, the workflow engine, auth, and the ETL scripts' Node code. It is not the
setup for signing off a report total or a migration gate.

## Option B — portable MySQL 8, no Docker

Exact parity, no admin rights, no service install. Download the `mysql-8.0.x-winx64.zip` community archive once:

```powershell
# extract to C:\mysql8, then:
cd C:\mysql8
bin\mysqld --initialize-insecure --datadir=C:\mysql8\data
bin\mysqld --datadir=C:\mysql8\data --port=3307 --console
```

First start runs the server on 3307, so it coexists with XAMPP on 3306. In a second terminal:

```sql
mysql -u root -P 3307 -h 127.0.0.1
CREATE DATABASE aasbtech_app_v1 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

`.env` becomes `DATABASE_URL="mysql://root@127.0.0.1:3307/aasbtech_app_v1"`, then `pnpm db:deploy && pnpm db:seed`.

To match production exactly, add a `C:\mysql8\my.ini`:

```ini
[mysqld]
port=3307
datadir=C:\mysql8\data
character-set-server=utf8mb4
collation-server=utf8mb4_0900_ai_ci
default-time-zone=+00:00
sql_mode=ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
lower_case_table_names=0
```

and start with `bin\mysqld --defaults-file=C:\mysql8\my.ini --console`.

## Where the V3 data lives

XAMPP on 3306 holds the V3 snapshot in `auth_crud` (31 tables, 44,204 casefiles — the SRS baseline). It stays there on
every machine; V4 never writes to it. The Phase 4 ETL reads it into a `v3_raw` schema and transforms into the V4 schema,
which is why both servers can coexist on one machine.
