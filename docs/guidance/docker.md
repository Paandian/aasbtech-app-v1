# Docker

The local MySQL 8 for V4 runs in Docker on **port 3307** (XAMPP keeps 3306). It mirrors production:
MySQL 8.0.46, `utf8mb4_0900_ai_ci`, `+00:00`, `lower_case_table_names=0`, strict mode.

## The four words

| Word             | Meaning                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------ |
| **Image**        | a read-only template (`mysql:8.0`). Not running, holds nothing of yours                    |
| **Container**    | a running copy (`aasb-mysql8`). Safe to stop, start, delete                                |
| **Volume**       | the disk it writes to (`aasb-mysql8-data`). **Your data lives here**, not in the container |
| **Port mapping** | `3307:3306` = "Windows port 3307 → container port 3306"                                    |

Deleting the container does not delete the volume. `down -v` does.

## Daily

```bash
docker compose -f docker-compose.dev.yml up -d          # start (first run creates everything)
docker compose -f docker-compose.dev.yml stop           # stop, keep data
docker compose -f docker-compose.dev.yml start          # start again
docker compose -f docker-compose.dev.yml logs -f mysql8 # server log
docker compose -f docker-compose.dev.yml ps             # what is running
docker compose -f docker-compose.dev.yml down           # remove container, KEEP data
docker compose -f docker-compose.dev.yml down -v        # remove container AND data (destructive)
```

## Database UI

```bash
docker compose -f docker-compose.dev.yml --profile tools up -d   # MySQL + Adminer
```

Then <http://localhost:8082> — system **MySQL**, server **`mysql8`**, user `root`, password `aasb_dev`,
database `aasbtech_app_v1` (or `v3_raw`).

The server field matters: Adminer runs inside the Docker network, where the database is called `mysql8`. `127.0.0.1`
there means the Adminer container itself.

Alternatives: `pnpm db:studio` (Prisma Studio, no extra container), or any desktop client on `127.0.0.1:3307`.

## SQL prompt without any Windows client

```bash
docker exec -it aasb-mysql8 mysql -uroot -paasb_dev aasbtech_app_v1
```

## Restore a dump

```bash
# the v3_raw dump creates its own schema and uses it
docker exec -i aasb-mysql8 mysql -uroot -paasb_dev < data\v3_raw-20261125.sql
```

PowerShell does not support `<`; run it through `cmd /c "..."` or use the `docker exec -i` form above from Git Bash.

## Check parity

```bash
pnpm db:check
```

Expect `parity check passed`. On Docker the root password is `aasb_dev`; on a portable MySQL install it is empty — that
is the only difference in `DATABASE_URL`.

## Troubleshooting

| Symptom                                                                    | Cause                                                        | Fix                                                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `failed to connect to the docker API at npipe://…dockerDesktopLinuxEngine` | Docker Desktop is not running                                | start Docker Desktop, wait ~1 min                                             |
| `Access denied for user 'root' … (using password: NO)`                     | `.env` was copied from the portable install (empty password) | `mysql://root:aasb_dev@127.0.0.1:3307/…`                                      |
| `port is already allocated`                                                | something else owns 3307                                     | `docker ps`, stop the other container                                         |
| Tables disappeared                                                         | `down -v` was used                                           | restore the dump, then `pnpm migrate-v3:reset -- --yes` and `pnpm migrate-v3` |
