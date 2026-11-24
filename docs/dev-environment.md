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

Exact parity, no admin rights, no service install, no Docker. One download per machine.

### 1. Download and extract

From <https://dev.mysql.com/downloads/mysql/> take **MySQL Community Server 8.0.x → Windows (x86, 64-bit) → ZIP
Archive** (the "no thanks, just start my download" link). Extract to `C:\mysql8`, so `C:\mysql8\bin\mysqld.exe` exists.

### 2. Initialise the data directory

```powershell
cd C:\mysql8
bin\mysqld --initialize-insecure --datadir=C:\mysql8\data
```

- `--initialize-insecure` creates `root` with **no password** (local dev only; the port is bound to 127.0.0.1).
- **Do not pass `--lower-case-table-names=0` on Windows.** NTFS is case-insensitive by default, and MySQL rejects that
  combination at initialisation _and_ at startup with `MY-010158` ("configured to use case sensitive table names but the
  data directory is on a case-insensitive file system"), then aborts. Windows therefore runs
  `lower_case_table_names=1`. That is harmless for V4 — every identifier is lower-case `snake_case` (README
  convention #6) — but `pnpm db:check` prints a warning instead of an `ok` for this one setting. It must be decided
  **at initialisation**; changing it later requires a fresh data directory.
- If the Docker container is still running, stop it first: they both want port 3307. `docker stop aasb-mysql8`.

<details>
<summary>Optional: exact parity with <code>lower_case_table_names=0</code></summary>

Only needed if you are testing identifier case-sensitivity itself. It requires an **Administrator** PowerShell and a
fresh data directory, and has not been exercised on this project's machines — verify with `pnpm db:check` before
relying on it.

```powershell
# 1. stop the server, then recreate an empty data directory
Remove-Item C:\mysql8\data -Recurse -Force
New-Item -ItemType Directory C:\mysql8\data | Out-Null

# 2. elevate first: mark the directory case-sensitive (per-directory NTFS flag)
fsutil file setCaseSensitiveInfo C:\mysql8\data enable
fsutil file queryCaseSensitiveInfo C:\mysql8\data   # must say enabled

# 3. set lower_case_table_names=0 in my.ini, then initialise
bin\mysqld --defaults-file=C:\mysql8\my.ini --initialize-insecure --console
```

If `MY-010158` returns, the directory flag did not take effect; fall back to `lower_case_table_names=1`.

</details>

### 3. Configure

Create `C:\mysql8\my.ini`:

```ini
[mysqld]
port=3307
bind-address=127.0.0.1
datadir=C:\mysql8\data
character-set-server=utf8mb4
collation-server=utf8mb4_0900_ai_ci
default-time-zone=+00:00
sql_mode=ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION
# Windows default. 0 is rejected on a case-insensitive NTFS data directory (see step 2).
lower_case_table_names=1
```

### 4. Start it

```powershell
C:\mysql8\bin\mysqld --defaults-file=C:\mysql8\my.ini --console
```

Leave that window open, or register it as a scheduled task at logon if you want it always running. It does not touch
the XAMPP service.

`scripts/db/mysql-console.ps1` opens both windows for you, client included:

```powershell
.\scripts\db\mysql-console.ps1                      # server window, then mysql client window
.\scripts\db\mysql-console.ps1 -Database aasbtech_app_v1
```

Double-clicking `scripts/db/mysql-console.cmd` runs the same script without touching the execution policy. It starts the
server only when `127.0.0.1:3307` is not already listening, waits until the port accepts connections, then opens the
client — so running it twice cannot start two servers. `-MySqlRoot`, `-Port` and `-User` override the defaults.

### 5. Create the schema and point the app at it

```powershell
C:\mysql8\bin\mysql -u root -P 3307 -h 127.0.0.1
```

```sql
CREATE DATABASE aasbtech_app_v1 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
```

`.env` (note: no password, because of `--initialize-insecure`):

```env
DATABASE_URL="mysql://root@127.0.0.1:3307/aasbtech_app_v1"
```

```bash
pnpm db:generate  # fresh clone only — the generated client is gitignored
pnpm db:deploy
pnpm db:seed
pnpm db:check     # must print "parity check passed"
```

### 6. Prove it on every machine

`pnpm db:check` prints the server version, collation, `sql_mode`, time zone, `lower_case_table_names`, a UTF-8
round-trip and the table count, and exits non-zero if anything that changes behaviour differs from production. Run it
after setting up a machine and after any server upgrade.

```
server 8.0.46

ok    MySQL 8                  8.0.46
ok    collation (database)     utf8mb4_0900_ai_ci
ok    sql_mode has ONLY_FULL_GROUP_BY yes
ok    sql_mode has STRICT_TRANS_TABLES yes
ok    time_zone                +00:00
ok    lower_case_table_names   0
ok    utf8mb4 round-trip       ä
info  tables in schema         42

parity check passed
```

On a portable Windows install (Option B) the `lower_case_table_names` line reads `warn … 1` instead of `ok … 0`,
because NTFS cannot use 0 — see step 2. Every other line must match, and the check still exits 0.

## Browsing the database without SQL

| Tool               | Start                                   | Notes                                                                                                                                                       |
| ------------------ | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma Studio      | `pnpm db:studio`                        | Zero setup: reads `DATABASE_URL` from `.env`. Browses and edits rows table by table; no SQL editor. It prints a `http://localhost:<port>` URL and opens it. |
| phpMyAdmin (XAMPP) | <http://localhost/phpmyadmin/?server=2> | The full interface, already installed with XAMPP. Choose "MySQL 8 portable (3307)" in the server list. Needs XAMPP's Apache running; its MySQL is not used. |
| Desktop client     | HeidiSQL, DBeaver, MySQL Workbench      | Host `127.0.0.1`, port `3307`, user `root`, empty password. Host and port are the only differences from XAMPP's server.                                     |

The second phpMyAdmin server is a machine-level setting, not part of this repository. On a new Windows machine, add it
to `C:\xampp\phpMyAdmin\config.inc.php`, just before the "End of servers configuration" comment:

```php
$i++;
$cfg['Servers'][$i]['verbose'] = 'MySQL 8 portable (3307)';
$cfg['Servers'][$i]['auth_type'] = 'config';
$cfg['Servers'][$i]['user'] = 'root';
$cfg['Servers'][$i]['password'] = '';
$cfg['Servers'][$i]['extension'] = 'mysqli';
$cfg['Servers'][$i]['AllowNoPassword'] = true;
$cfg['Servers'][$i]['host'] = '127.0.0.1';
$cfg['Servers'][$i]['port'] = '3307';
$cfg['Servers'][$i]['connect_type'] = 'tcp';
```

That entry auto-logs in as `root` with an empty password, exactly as XAMPP's default server does. Keep Apache bound to
localhost, or stop it when phpMyAdmin is not in use.

## Where the V3 data lives

XAMPP on 3306 holds the V3 snapshot in `auth_crud` (31 tables, 44,204 casefiles — the SRS baseline). It stays there on
every machine; V4 never writes to it. The Phase 4 ETL reads it into a `v3_raw` schema and transforms into the V4 schema,
which is why both servers can coexist on one machine.
