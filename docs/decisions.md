# Decisions

Design decisions taken during the V4 build that amend or interpret the SRS. Each one names the alternative and the cost
of reversing it, per `srs/to-be/AGENTS.md` (a decision without a reversal cost is a preference).

The spec is the input; this file records where the implementation deliberately differs, so the difference is reviewable
rather than discovered later.

---

## 1. No CHECK constraints, no generated columns

**Decision.** The database has plain columns, foreign keys, indexes and unique constraints only. Rules that the target
model expressed as `CHECK` constraints or a generated column live in Zod schemas and the service layer.

Specifically:

| Target model said                                 | V4 does                                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `tat_threshold` `CHECK (alert_days <= max_days)`  | Zod refinement on create/update                                                                 |
| Amounts `>= 0`, phase-dependent nullability       | Zod + service invariant, tested                                                                 |
| `casefile_assignment.active_key` generated column | Plain nullable `active_key` written by the assignment service; `UNIQUE` still enforced by MySQL |

**Why.** Prisma cannot describe either construct, so both would have to be hand-written SQL appended to a migration. That
works, but it makes the schema an incomplete description of the database: `prisma migrate dev` compares the schema with
the migration history, and objects it cannot model are exactly where drift starts. On a system whose whole reason for
existing is that documented behaviour matched reality, an incomplete schema is a poor trade for two SQL statements.

**What is still enforced by the database.** The one rule that actually prevents corruption — one active holder per role
per casefile (V3 defect WFL-02) — is enforced by `UNIQUE (active_key)`. The service sets
`active_key = '{casefile_id}:{role_type}'` while `ended_at IS NULL` and `NULL` once ended. MySQL allows many NULLs in a
unique index, which is the partial-unique behaviour the spec wanted.

**Cost to reverse.** Adding the CHECK constraints later is a plain migration that Prisma ignores (checks are not
modelled, so they create no drift). Adding the generated column later is an `ALTER TABLE` plus deleting the line that
maintains `active_key`. Both are contained.

---

## 2. Field names are snake_case, matching columns exactly

**Decision.** Prisma fields are `snake_case` (`casefile.work_state`, `document.section_code`). Model names are
PascalCase; tables are mapped to singular `snake_case` via `@@map`.

**Why.** `srs/to-be/01` requires `snake_case` JSON matching the database with "no transformation layer to drift". Letting
Prisma produce camelCase and mapping it per endpoint is exactly that layer. With this choice the object Prisma returns is
the object the API sends.

**Cost to reverse.** A rename across every service and DTO. Reversing means reintroducing a mapper, which is the thing
being avoided.

---

## 3. Actor and assignee references are indexed ids, not foreign keys

**Decision.** `casefile.created_by`, `casefile.closed_by`, `casefile.cancelled_by`, `casefile_assignment.user_id`,
`casefile_event.actor_user_id`, `casefile_comment.user_id`, `document.uploaded_by`, `audit_event.actor_user_id` and
similar carry an index but no `FOREIGN KEY`.

Structural ownership — tenant, casefile, branch, department, insurer, handler, workflow, claim group — does carry real
foreign keys.

**Why.** Users are soft-deleted in normal operation, so an FK would rarely fire; but audit and event rows must survive a
deliberate hard delete or a data fix, because they are the historical record. An FK on `actor_user_id` would allow a user
delete to fail, or force cascading destruction of audit history. V3's real integrity failures were structural
(`claims.caseId` orphan, missing casefile FKs), not actor references.

The service validates the user on write, so bad ids do not enter through the API.

**Cost to reverse.** One migration adding the FKs once the retention policy for users is settled; rows with a deleted
actor would need a sentinel user or nullable FK first.

---

## 4. `casefile_claim.total` is computed, not stored

**Decision.** The eight amount components are stored; `total` is summed by the service and returned in the DTO. The
schema has no `total` column.

**Why.** The target model marked it `GENERATED` — the same unsupported-construct problem as decision 1. A plain stored
total would be a second source of truth that can disagree with its parts after a partial update. Reports sum the
components in SQL, which is one expression, not a maintenance burden.

**Cost to reverse.** Add a column and backfill with `SUM`; no behaviour changes.

---

## 5. Tables added beyond `srs/to-be/00`

| Table                  | Source                                | Why it exists                                                                                                                                               |
| ---------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `idempotency_key`      | `to-be/02` idempotency rule           | The contract requires `Idempotency-Key` on transitions, uploads and payments and says the key and response are stored for 24 hours. No table was specified. |
| `migration_issue`      | `to-be/03` quarantine                 | Specified as a table in the migration plan but absent from the data model. Needed by P4-11/P4-15.                                                           |
| `legacy_claim`         | `to-be/00` migration mapping          | Named as the archive target for the 41,616 V3 `claims` rows; columns mirror `db:claims`.                                                                    |
| `password_reset_token` | `03-functional-spec/01` requirement 6 | Single-use reset/activation tokens were required but no table was specified. Hash, expiry and `used_at` live here.                                          |
| `mfa_recovery_code`    | `03-functional-spec/01` requirement 7 | Recovery codes were required but no table was specified. One hashed, single-use row per code.                                                               |

`legacy_claim` has no foreign keys and no relations on purpose: the source contains an orphan `caseId`, and the archive's
job is to preserve rows, not to repair them.

---

## 6. Table collation is inherited, not pinned

**Decision.** Generated migrations are normalised by `scripts/db/strip-collation.mjs`, which removes Prisma's hard-coded
`COLLATE utf8mb4_unicode_ci`. Tables inherit the server default for `utf8mb4` — `utf8mb4_0900_ai_ci` on the Docker dev
server and on production.

**Why.** Prisma always emits `utf8mb4_unicode_ci` for MySQL. Production's V3 schema is `utf8mb4_0900_ai_ci`, and the
migration plan uses cross-schema `INSERT … SELECT` and reconciliation joins between `v3_raw` and `v4`. Mixing collations
across schemas produces "illegal mix of collations" errors on comparison and breaks gate queries at the worst possible
moment (T-0, inside a two-hour window).

**How it is applied.** `pnpm db:migration` = `migrate dev --create-only` → strip → `migrate dev`. A plain
`pnpm db:migrate` still works, but the generated SQL keeps Prisma's collation, so use `db:migration` for new migrations.
The script is idempotent and also usable on a single file.

**Cost to reverse.** One line in the script; or delete it and accept `utf8mb4_unicode_ci` everywhere, which is valid on
MySQL 8 but differs from V3 and complicates the ETL.

---

## 7. Local database is MySQL 8 in Docker, not XAMPP

**Decision.** V4 development runs against `mysql:8.0` on port 3307 (`docker-compose.dev.yml`). XAMPP's MariaDB 10.4 stays
on 3306 for the V3 `auth_crud` snapshot only.

**Why.** XAMPP ships MariaDB 10.4, which has no `utf8mb4_0900_ai_ci`, no `ONLY_FULL_GROUP_BY` in the same form, and
different JSON semantics. Development on it would hide exactly the class of defect the rebuild exists to remove — and the
SRS's report SQL is written to MySQL 8 strict mode. Verified parity of the container: MySQL 8.0.46 (the production
version), `utf8mb4_0900_ai_ci`, `ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES`, `time_zone=+00:00`,
`lower_case_table_names=0`.

**Cost to reverse.** Change `DATABASE_URL`; the schema uses no MySQL-8-only features.

**Machines without Docker.** XAMPP's MariaDB 10.4 is a supported fallback for day-to-day work — verified: the committed
migration applies cleanly (41 tables, all 58 FKs), `ONLY_FULL_GROUP_BY` and `STRICT_ALL_TABLES` are available, and
Prisma round-trips JSON through the `LONGTEXT` fallback. What differs: collation (`utf8mb4_general_ci`), JSON storage
type, and a non-strict default `sql_mode` that must be set in `my.ini`. The rule that keeps this safe is that migrations
are **authored** on MySQL 8 only; `pnpm db:migration` refuses to run against MariaDB. Full setup, measurements and the
portable-MySQL-8 alternative are in `docs/dev-environment.md`.

---

## 8. Transfers are assignment operations, not transitions

**Decision.** The three V3 transfer actions (branch, adjuster, clerk) have no row in `workflow_transition`. They end one
`casefile_assignment` and open another through `POST /casefiles/:id/assignments` and `.../assignments/:aid/end`, guarded
by `casefile.transfer`.

By contrast, the assigning actions that _do_ move the file — `ASSIGN_BRANCH`, `ASSIGN_EDITOR`, `ASSIGN_CLERK` — have
transition rows, so the assignment endpoint runs the same transition engine as every other workflow write.

**Why.** V3's transfers reset the phase (`INFI` went back to clerk acceptance) and overwrote the previous holder. The
redesign's stated goal is that a transfer keeps history and does not reset the phase
(`srs/10-workflow-redesign-proposal.md`). Modelling a transfer as a transition would reintroduce exactly that behaviour.
Keeping `ASSIGN_*` in the transition table preserves the "one write path" rule from `to-be/02` without needing a special
case.

**Cancel.** `CANCEL` has 16 rows, one per live `(phase, work_state)` pair, instead of the V3 "any except `CLO`/`CANC`"
guard. The set is data, so an audit can enumerate exactly which positions may be cancelled, and a new phase cannot
silently become cancellable.

**Cost to reverse.** Add three transition rows per transfer and delete the phase-preserving branch in the assignment
service.

---

## 9. Prisma 7, not 8

**Decision.** Pin `prisma@7.10.1` and `@prisma/client@7.10.1`.

**Why.** The npm `latest` tag currently resolves to `8.0.0-rc.35`, a release candidate. A rebuild of a production system
does not run on an RC. 7.10.1 is the current stable (`prev` dist-tag).

**Cost to reverse.** Nothing structural: the schema language is compatible. Revisit when 8.0.0 is stable and its upgrade
guide has been read.

---

## 10. Session tokens: jose, 15-minute access, rotating refresh cookie

**Decision.** `jose` signs HS256 access tokens (15 minutes, `Authorization: Bearer`) with `JWT_SECRET`, `iss` and `aud`.
The refresh token is 256 random bits, stored only as SHA-256 in `refresh_token`, sent in an `httpOnly`, `SameSite=Lax`
cookie scoped to `/api/v1/auth` (`Secure` in production), and rotated on every use. Reusing a rotated token revokes the
whole `family_id`, and logout revokes the family. Sign-in is by email, per `srs/03-functional-spec/01`, replacing the
P3-08 contract's `username` field.

**Why.** The SRS fixes the 15-minute access token and the cookie attributes. `jose` is ESM-native and has no native
dependency, so it behaves identically on Windows development and the Ubuntu production host; the alternative
(`jsonwebtoken`) is CommonJS and would need interop handling. Hashing the refresh token means a database dump contains
no live sessions, and storing `family_id`/`replaced_by_id` is what makes replay detection possible.

**Cost to reverse.** The token service is one module (`apps/api/src/auth/tokens.ts`) and the cookie is one route helper.
Switching libraries, lifetimes or to RS256 is contained; rotating `JWT_SECRET` invalidates every access token at once.

---

## 11. Passwords stay bcrypt; new hashes at cost 10

**Decision.** Hash new passwords with `bcryptjs` at cost 10, and verify existing hashes at whatever cost they carry.
Keep bcrypt for the migration rather than switching to argon2id.

**Why.** V3 hashed with `bcryptjs` at cost 8 (`app/controllers/auth.controller.js`), and Phase 4 copies `user.password`
verbatim. Argon2id would be stronger, but every migrated user would need a forced password reset or a dual-algorithm
verifier anyway. `bcryptjs` is pure JavaScript (no build step on Windows or Ubuntu) and cost 10 is the OWASP floor.
`PASSWORD_COST` is the one place to change.

**Cost to reverse.** Verify-then-rehash: when a hash's prefix is not bcrypt, verify with the new algorithm and rewrite
the row on success. No schema change.

---

## 12. Encrypted fields: AES-256-GCM, one key, versioned values

**Decision.** Encrypt `mfa_secret_enc` (this increment's successor) and `nric_enc` (P5-02) with AES-256-GCM under one
`APP_ENCRYPTION_KEY` (32 bytes, base64, from the host environment). Each value uses a random 96-bit IV and is stored as
`v1.<iv>.<tag>.<ciphertext>` (base64url). The caller supplies an AAD context (`mfa:<user_id>`, `nric:<user_id>`) that is
authenticated but not stored, so a ciphertext copied to another row fails to open.

**Why.** Both fields are optional and few, so a single key is enough; the version prefix means a rotation or a move to a
KMS-managed key does not require guessing at old ciphertexts. Application-level encryption is the SRS Q-5 assumption,
and keeping the key out of the database is the point.

**Cost to reverse.** Re-encrypt rows under the new key/format using the embedded version; nothing else reads the
ciphertext. Moving to per-purpose keys keeps the same storage format with a different prefix.

---

## 13. Password reset is a hashed, single-use link

**Decision.** `POST /auth/password/forgot` always answers 204 and only does work for an active account. It mints a
32-byte token, stores its SHA-256 in `password_reset_token` with a 30-minute expiry (`PASSWORD_RESET_TTL_MINUTES`), marks
any older unused token used, and hands the link to a `Mailer`. `POST /auth/password/reset` consumes the token with a
conditional update, sets the new hash, clears lockout state and revokes every refresh family. Reuse or expiry answers
`400 INVALID_REQUEST`. The development `Mailer` logs the link; SMTP is wired at P3-15.

**Why.** V3's AUTH-06 defect was a reset token that survived use, and AUTH-04 was an unthrottled reset endpoint that
also enumerated accounts. A 204 in every case removes the second problem; the conditional `used_at` update removes the
first even under two concurrent requests. Hashing the token means a database dump cannot be used to take over accounts.
Setting a password is also the recovery path for a compromised account, so it ends every session rather than keeping
any of them.

**Cost to reverse.** Replace `createLogMailer` in `server.ts` with an SMTP implementation; the service and table do not
change. Shortening or lengthening the window is one environment variable.

---

## 14. TOTP with single-use recovery codes

**Decision.** Use `otplib` 13 (ESM, no native dependency) for RFC 6238 TOTP: SHA-1, six digits, 30-second steps, one
step of tolerance either side. The secret is sealed with the decision-12 key using the context `mfa:<user_id>`. Enrolment
stores the secret but leaves `mfa_enabled` false until a code is confirmed; confirmation returns ten recovery codes,
stored hashed in `mfa_recovery_code`, each usable once. A TOTP-enabled sign-in without a code answers
`401 MFA_REQUIRED` — the one error code added to the contract for this feature — and the client resubmits with
`totp_code` or `recovery_code`.

**Why.** TOTP is what the SRS names (`AUTH-10`), and the one-step window is what Google Authenticator, Authy and
1Password expect. Keeping `mfa_enabled` false during enrolment means an abandoned enrolment cannot lock a user out. A
single error code is needed so the client knows to show the code field without revealing whether the password was right;
`INVALID_CREDENTIALS` still covers a wrong code. Recovery codes are separate hashed rows because the SRS requires them
and a compromised authenticator is otherwise a permanent lockout.

**Cost to reverse.** Swap the issuer/digits/period in `auth/totp.ts` (existing secrets would need re-enrolment). Removing
`MFA_REQUIRED` is a client-visible contract change, so it waits for a major version.

---

## 15. The outbox worker is one MySQL-backed process

**Decision.** `apps/api/src/worker` runs as its own process (`worker` / `worker:start`). Every poll claims up to
`OUTBOX_BATCH_SIZE` EMAIL notifications whose `scheduled_at <= UTC_TIMESTAMP(3)` and `attempts < OUTBOX_MAX_ATTEMPTS`
with `SELECT … FOR UPDATE SKIP LOCKED`, marks them `SENDING` and increments `attempts` in the same transaction, then
delivers one at a time. Success is `SENT` + `sent_at`; failure is `FAILED` + `last_error` and a retry at 1, 2, 4, 8 …
minutes, capped at an hour. Each non-empty batch writes one `job_run` with counts. At boot any `SENDING` row is requeued,
because the SRS fixes one worker instance. BELL rows are left untouched; the client owns the in-app feed.

**Why.** The SRS rejects Redis on a 3.8 GB host and asks for at-least-once delivery with `job_run` history.
Incrementing `attempts` at claim time means a crash still counts against the retry budget, and `SKIP LOCKED` keeps a
mistaken second process from double-sending. Claiming EMAIL only keeps the bell out of the delivery path. There is no
SMTP yet, so the sender logs a masked address and the template code; P3-15 replaces it without touching the queue.

**Cost to reverse.** A lease column (`claimed_at`) plus a claim timeout would allow multiple workers without requeueing
at boot; the claim SQL and the startup hook are the only places to change. Swapping the sender for SMTP or an HTTP
provider is one file.

---

## 16. `GET /auth/session` exists so a reload has an authoritative user

**Decision.** Add `GET /api/v1/auth/session` behind `authenticate`. It returns the same `SessionUser` shape as sign-in:
id, username, full name, roles and permissions, read from the database on every call.

**Why.** The access token is held in memory and the refresh cookie survives a reload, but `/auth/refresh` returns only a
new token — not who the user is. Without a session endpoint the client would have to keep roles and permissions in
storage and render from a stale copy after a role change. This is a deliberate addition to the `to-be/02` authentication
table: one extra request on restore, and the payload always reflects the database the next time the tab is opened.

**Cost to reverse.** Delete one route and one client call; the sign-in response is unchanged. The alternative (persist
the session payload) is also supported by the existing response shape if the extra round trip ever matters.

---

## 17. The web client never persists a token

**Decision.** The access token lives in a module-level variable in `apps/web/src/api/client.ts` and is never written to
Pinia, `localStorage` or `sessionStorage`. The refresh token stays in the server's `httpOnly` cookie. `sessionStorage`
holds one non-secret hint (`aasb.session = 1`) so a first visit does not fire a refresh that cannot succeed. Concurrent
401s share one refresh promise, and only one retry follows it.

**Why.** This is the client half of decisions 10 and 12 and the direct fix for V3's AUTH-03 (tokens in `localStorage`).
Keeping the token out of Pinia also means devtools, a state dump or a future persistence plugin cannot leak it by
accident. The hint is not a credential: clearing it only costs one extra 401.

**Cost to reverse.** Putting the token in Pinia would make it visible to every component and any devtools extension;
moving it to storage would reintroduce the XSS exposure. The refresh endpoint and cookie do not change either way.

---

## 18. CI is one GitHub Actions job on MySQL 8

**Decision.** `.github/workflows/ci.yml` runs on pushes to `main`, pull requests and manual dispatch. Node 22 comes from
`.nvmrc`; pnpm is enabled through corepack, so the version is the `packageManager` field rather than a second pin. A
`mysql:8.0` service supplies the database. The job installs from the lockfile, generates the Prisma client, runs
typecheck/lint/format, applies migrations, seeds, runs `db:check`, both test suites and the build, then uploads
`apps/api/dist`, `apps/web/dist` and `packages/contracts/dist` for seven days.

**Why.** The repo already has every gate as a pnpm script; CI just orders them. Corepack avoids a separate pnpm action
and keeps one version authority. `db:check` is run against a real MySQL 8, not skipped, because it is the check that
catches the collation/time-zone drift that would otherwise reach staging. The admin seed is deliberately left unset:
CI does not need a login, and no credential exists in the workflow. GitHub service containers cannot take extra
`mysqld` flags, so the one setting the image does not default correctly — `time_zone` — is applied with
`SET GLOBAL` before the checks.

**Cost to reverse.** One workflow file and one `SET GLOBAL` step. Moving provider means translating the same ordered
commands; no application code knows about CI. The artifact names are the only contract with P3-15.

---

## 19. Email is generic SMTP through nodemailer

**Decision.** `MAIL_TRANSPORT` selects the delivery path. `log` (the development default) writes the reset link or a
masked notification summary to the API log; `smtp` sends through nodemailer using `SMTP_HOST`, `SMTP_PORT`,
`SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM`. Boot fails if `MAIL_TRANSPORT=smtp` is set without a host
and a from address. Password reset and outbox notifications share the same `MailTransport`, but keep separate message
builders.

**Why.** The SRS specifies an SMTP account, and a generic transport works with Resend, Mailgun, SendGrid, SES, Gmail or a
company relay without tying the code to one SDK. Keeping `log` as the default means local development needs no
credentials and the reset link stays visible. It is explicitly not allowed in staging or production because a logged
reset link is a token. The notification body renders the producer's payload as `Key: value` lines; named templates can
replace that without touching the queue.

**Cost to reverse.** A provider HTTP API is one alternative `MailTransport`; no caller changes. Adding named templates is
a pure function in the two message builders.

---

## 20. Staging runs the tested artifact on one Ubuntu host

**Decision.** `/var/www/aasbtech-app-v1` is a git checkout; a release overlays the CI-built `apps/api/dist`,
`apps/web/dist` and `packages/contracts/dist` onto it, installs from the lockfile, applies migrations, seeds reference
data, reloads PM2 and polls `/readyz`. PM2 runs one API instance and one worker (fork mode). Nginx serves the SPA, proxies
`/api`, `/healthz` and `/readyz`, and terminates TLS. The previous `dist` folders are copied to
`/var/backups/aasb/<timestamp>` before the overlay; a failed health check restores them. Migrations are forward-only.

**Why.** CI already builds and tests the exact JavaScript, so deploying those bytes removes the "works on my machine"
class of failure. The host is a ~4 GB droplet that also runs MySQL; one API instance is the honest starting point, and
the worker must stay at one because the boot requeue assumes it. Git still supplies `package.json`, the lockfile,
Prisma migrations and the workspace layout, so the artifact can stay small. PM2 and Nginx are the stack the SRS names;
there is no Docker to operate.

**Cost to reverse.** The release script and ecosystem file are the only coupling. A container or blue/green deploy is a
different script with the same artifact; adding API instances is an `instances` change once the host is measured.

---

## 21. Non-production jobs are off by default

**Decision.** Scheduled V4 work sits behind settings that default to false: `jobs.tat_alerts.enabled`,
`jobs.merimen.enabled` (plus the reserved `jobs.email` and `jobs.claims`). A super-admin screen
(Admin → System → Settings → Scheduled jobs) toggles them, every change is audited, and production enables each one
deliberately after the cutover smoke test. Email delivery remains an environment setting (`MAIL_TRANSPORT`) and UAT uses
a redirect/allowlist, not real recipients. The TAT digest is implemented; the Merimen switch gates the SFTP connector
when P5-09 lands.

**Why.** V3's TAT alert cron runs at 00:01 Malaysia time and emails real adjusters; its Merimen scheduler consumes an SFTP
inbox; the claim cron runs even in development (MGMT-04). A UAT copy that starts the same jobs either duplicates emails,
competes for SFTP files, or changes monthly groups while testers are comparing screens. Defaulting off makes a new
environment quiet until someone with the permission says otherwise. Environment-based guesses are fragile; an explicit
switch is not.

**Cost to reverse.** Remove the checks and the screen; the worker and producers simply run. The settings are ordinary
rows, so the switch state is inspectable and auditable.

---

## 22. The cutover is an Nginx switch over three schemas

**Decision.** V3 production (`aasbtech`), the restored cutover dump (`v3_raw`) and the V4 target (`v4`) live on the same
MySQL instance. V4 is pre-deployed on `v4.aasbtech.com`; at cutover Nginx points the apex at the V4 static root and API.
V3 is never written to and stays installed for rollback. Files remain in place on the volume; only metadata is migrated.
The stages, gates and go/no-go are in `docs/migration-plan.md`, extending `srs/to-be/03`.

**Why.** The database is minutes; the risk is verification and the 149 GB of files. Keeping V3 untouched means rollback
is a switch back, not a restore. Pre-deploying on a subdomain turns the midnight window into a rehearsed run rather than
a first deploy. Same-host switching avoids DNS propagation entirely.

**Cost to reverse.** A new droplet or DNS cutover would need a TTL plan and a data copy; the schemas and ETL do not
change. The Nginx blocks are the only environment-specific part.

---

## 23. V4 pins UTC per connection; the shared MySQL stays at +08

**Decision.** `apps/api/src/db/connection.ts` parses `DATABASE_URL` into a MariaDB pool config with
`timezone: 'Z'` and `initSql="SET time_zone = '+00:00'"`, so every V4 connection runs at UTC. The production MySQL
instance keeps its V3 configuration (`SYSTEM` / `+08`); its global time zone is not changed. The ETL sets the same session
time zone and converts V3 `DATETIME` from `+08` explicitly.

**Why.** V3's `DATETIME` columns are Malaysia wall time and its crons, reports and Sequelize code assume `+08`. Changing
the global time zone under a live V3 would shift `NOW()` and any date arithmetic. V4, however, stores UTC and has
`@default(now())` columns evaluated by the server; if V4 inherited `+08`, application-written UTC values and database
defaults would disagree, and `pnpm db:check` would fail. A per-connection session is the only safe split on one MySQL
instance.

**Cost to reverse.** One object in `db/connection.ts` (or a separate MySQL instance with a global `+00:00`) — no schema
change. The ETL's explicit `CONVERT_TZ` remains correct either way.

---

## 24. `document.storage_key` is indexed, not unique

**Decision.** Migration keeps every valid V3 document row and stores the existing flat filename as `storage_key`. Rows
that share a filename share the key, so the column has a non-unique index instead of `UNIQUE`.

**Why.** The old V3 uploader generated `file-<epoch>.<ext>` without a random suffix. Two uploads in one millisecond
produced the same name, and the upload form also re-registered the same file several times: 790 filename groups cover
1,739 rows, 788 of them written in the old format (peaking at 1,569 rows in 2024). The owner's instruction is lossless
migration, and a unique key would force either deleting metadata or inventing fake filenames that no longer match the
volume. The alternative — a separate alias table — keeps uniqueness but makes every read of the real file path a join
that the API has no reason to need. New uploads still compute a content-addressed key (`{casefile_id}/{sha256}`); the
service must keep that invariant, because the database no longer does.

**Cost to reverse.** Re-adding `UNIQUE` is a one-line migration that fails while any duplicate exists, so it first needs
a dedupe decision on the 610 same-case/same-section groups and owner sign-off for the 207 cross-case groups. The index is
also the lookup path for file serving, so removing it would cost query time.

---

## 25. Current holders migrate; history and the branch holder do not

**Decision.** Each casefile gets one active `casefile_assignment` per role that V3 actually stores: `ADJUSTER`, `EDITOR`
and `CLERK`, with `active_key='{id}:{ROLE}'`, `assigned_at` from the matching V3 date and `accepted_at` from the matching
start date. No `BRANCH` assignment row is created. Historical holders are not reconstructed.

**Why.** V3 overwrote the three holder columns on every transfer; the previous holder is not in the database anywhere, so
there is nothing to migrate. The branch is recorded on the casefile, but V3 never records which user holds the branch
role — only who assigned it (`assignBranchBy`). Choosing a user would invent access, and the workflow's first branch
action can create the real assignment. The active row is marked with `active_key` and left open (`ended_at` and
`end_reason` NULL); the `MIGRATED` end reason remains available for any future import that records an ended row.

**Cost to reverse.** The missing history cannot be recovered from V3; it would have to come from logs or email. If the
business needs a BRANCH holder immediately after cutover, the migration can add one from an agreed rule (for example the
branch clerk in `user_branches`) in a small follow-up step; the assignment service treats it like any other row.

---

## 26. Claim notes become monthly notes; group approvals are archived as JSON

**Decision.** V3 `monthly_notes` and `claim_notes` both load into `monthly_claim_note`. A claim note is attached to the
monthly group its claim belongs to, so its author, text and timestamp survive but its specific claim pointer does not.
The manager/payroll ids, approval timestamps and comments on `claim_monthly` are stored verbatim in
`monthly_claim_group.legacy_approval` (JSON) for the seven groups that have them.

**Why.** V4 has one note table, at group level. Dropping 238 claim comments because the target is coarser would lose
business text; attaching them to the group keeps the conversation in the right month. The group-level approval columns
have no V4 equivalent because the new workflow records its own audit, but only seven historical groups use them, so a
small JSON archive preserves the facts without adding nine mostly-null columns. The original `claim_notes` and
`claim_monthly` rows remain in the V3 archive for the retention period.

**Cost to reverse.** If claim-level notes return, add `claim_id` to `monthly_claim_note` and backfill from `v3_raw`
while the V3 archive exists; the text, author and time are already in place. If the approval fields become first-class,
promote them from `legacy_approval` with a normal migration and drop the JSON column.

---

## 27. SMTP credentials stay in V3; the Merimen backlog becomes one synthetic batch

**Decision.** The V3 `management` setting migrates without its `smtp` block; V4 takes mail configuration from `MAIL_*`
environment variables. The 202 unprocessed Merimen rows dedupe to 171 by `(merimen_case_id, insurance_claim_no)`, and
those load as one `integration_batch` with `status='PARSED'` and a SHA-256 over the kept payload set. The 31 refetches
are recorded as `DUPLICATE`/`DEDUPED`.

**Why.** The V3 setting carries a live SMTP password; copying it into a new schema would spread a secret that V4 does
not read. V4's batch table requires a file name, storage key and hash, but the original SFTP file is gone — the payload
set is the only artefact left, so its hash identifies exactly what was imported. Keeping duplicate refetches would let
the same Merimen claim be approved twice; V4 already enforces one pending row per case+claim.

**Cost to reverse.** SMTP must be configured in the environment before staging mail works; this was already required.
If the original SFTP file is needed for audit, it is not recoverable from V3 — the batch hash identifies the imported
payloads, and the raw refetches remain in `v3_raw` while the archive exists.

---

## 28. The 45 files missing from the V3 volume stay as flagged broken links

**Decision.** The 49 document rows behind the 45 manifest keys with no file are kept. Their `size_bytes` and `sha256`
stay NULL, and each key has a `MISSING_FILE` issue with decision `BROKEN_LINK` (owner-approved 2026-11-25). No row is
deleted, hidden or moved to another casefile.

**Why.** The metadata is the evidence that the file existed and which casefile and section it belonged to; deleting it
would be irreversible and would silently change the case history. The files are all 2024–early-2025 uploads, and a
backup may still hold them. Keeping the rows lets a later restore fill size/hash without a schema or id change. The UI
must render a clear "file unavailable" state for these rows rather than a generic download failure.

**Cost to reverse.** If the files are confirmed unrecoverable and the owner later wants the rows gone, they can be
deleted by the 45 keys in one statement, but that loses the historical record. If a backup is restored, rerun the
manifest step; no code change is needed.

---

## 33. One current claim per casefile; replaced amounts live in the event payload

**Decision.** `COMPLETE_INVESTIGATION` requires the eight V3 claim amounts and upserts the single `casefile_claim` row
for that casefile. The `INVESTIGATION_COMPLETED` event payload contains the submitted `claim`; when a claim already
existed (for example after re-investigation), it also contains `previous_claim` with the amounts that were replaced.
The action requires both `casefile.transition.investigate` and `claim.submit`.

**Why.** V3 created a new `claims` row on every completion, but the V4 model deliberately has one current claim per
casefile (`casefile_claim.casefile_id` is unique). Keeping the replaced snapshot in the append-only event preserves the
history the owner needs without adding a second claim table now. The claim is captured in the same transaction as the
stage change, so a failed amount cannot leave the file in `PEDI`/editing with no claim.

**Cost to reverse.** If reporting needs first-class claim history, add a `casefile_claim_history` table and backfill it
from the existing event payloads; the current claim remains the editable row. The event payloads are already written,
so no historical amounts are lost.

---

## 34. Document writes are content-addressed; delete is soft and admin/manager-only

**Decision.** An upload writes bytes to `{casefile_id}/{sha256}` through the storage provider, computes size and SHA-256,
then inserts the metadata row and a `DOCUMENT_UPLOADED` event in one transaction. The file limit is 25 MB and only the
V3 formats (PDF, Word, Excel, images, RTF, ZIP) are accepted. Delete sets `document.deleted_at` and writes
`DOCUMENT_DELETED`; the bytes stay on the volume. Only `admin`, `super_admin` and `manager` hold `document.delete`;
`branchmanager` no longer inherits it. Section upload rules match V3: management for initial/final, plus adjuster for
section 2 and editor for section 3.

**Why.** V3 wrote the file and the metadata in two uncoordinated calls, with no checksum, so orphans were routine. The
content-addressed key makes a retry idempotent and the hash verifies the bytes. Soft delete is necessary because
migrated V3 rows share `storage_key`; removing the file would break the other rows. Keeping the bytes also preserves the
audit trail. The owner’s requested delete-request workflow (notify admin/branch manager/branch clerk) is a later V4
feature; this slice matches V3’s direct admin/manager delete.

**Cost to reverse.** A retention job can purge bytes with no live metadata row, and a hard-delete endpoint can remove
the row. Restoring a soft-deleted row is clearing `deleted_at`. Removing the role restriction is a seed change.

---

## 29. Docker where it exists, portable MySQL 8 where it does not

**Decision.** A machine may run the development database either in Docker (`docker-compose.dev.yml`, port 3307,
password `aasb_dev`) or as a portable MySQL 8 server (`C:\mysql8`, port 3307, empty password). The schema, migrations,
seed and ETL are identical. `pnpm db:check` is the acceptance test for either.

**Why.** The requirement is the _server_, not the way it is started: MySQL 8.0.46, `utf8mb4_0900_ai_ci`, strict mode,
`+00:00`. Docker is the least-effort way to get that on a machine that already has it; the portable install covers
machines where Docker is not allowed or not installed. Making the runtime a per-machine choice keeps one codebase and one
migration history, which is what matters — a second database engine (XAMPP's MariaDB 10.4) would not.

**Cost to reverse.** None for the code. Switching a machine is editing one password in `DATABASE_URL`; the data is
rebuilt from the dump either way.

---

## 30. Orphans are classified by content hash; unattributed files are kept, not imported

**Decision.** The 2,015 files with no `documents` row are closed with three recorded decisions rather than a file-by-file
review: 1,704 are byte-identical (same SHA-256) to a document that is migrated and are recorded as
`DUPLICATE_OF_MIGRATED`; 1 is `IGNORED_JUNK`; 310 are `UNATTRIBUTED` and stay on the volume, unimported, for the client.
Files from 2025 onward (124, 211 MB) are flagged `REVIEW_RETAIN` and may be retained if the client asks.

**Why.** The orphans are artefacts of the V3 upload-naming bug, not rows lost in migration — the duplicate share proves
it. `document.casefile_id` is NOT NULL, the volume is flat, and the `-<n>` suffix in `file-<epoch>-<n>.ext` matches 0 of
874 casefile ids, so there is no honest way to attribute a file. Inventing a holding casefile would distort casefile
counts, stage distribution and every report, which is exactly what G5/G9 compare against V3. Keeping the bytes and
recording the decision loses nothing that can be recovered and keeps the quarantine auditable.

**Cost to reverse.** If a file is later identified, importing it needs a casefile id and a `document` row; the hash is
already recorded, so the ETL can be extended without re-hashing the volume. If the client wants only 2025+, pass
`data/orphan-2025-plus-<date>.txt` to `scripts/migrate-v3/zip-orphans.sh`; the remaining files stay on disk untouched.

---

## 31. Transfer is allowed to every casefile role; row scope decides where

**Decision.** `ADMIN`, `MANAGER`, `CLERK`, `BRANCHMANAGER` and `BRANCHCLERK` all hold `casefile.transfer`. Branch roles can
only see — and therefore only transfer — files in their own branches, because scope comes from the token. `ADJUSTER` and
`EDITOR` cannot transfer. This is already what the seed bundles do.

**Why.** V3 has **no central RBAC for casefiles**: `authJwt.isAdmin`/`isManager` guard exactly two user routes
(`user.routes.js#L25`, `#L31`), 203 of 280 endpoints have no auth middleware, and every casefile action is authorised in
the browser (`srs/05-rbac-matrix.md#L26`). The only V3 rule for this action is the component guard
`transferCase.vue#L115-L127` (ADMIN, MANAGER, BRANCHMANAGER, BRANCHCLERK — it omits CLERK), which contradicts the SRS
matrix at `05-rbac-matrix.md#L109` (all five roles). The owner's policy resolves the conflict in favour of the matrix:
clerks do transfer work, and a branch role is already limited by visibility.

**Recorded discrepancy.** The SRS matrix and the V3 component disagree for `CLERK`. The component is the shipped
behaviour, the matrix is the business rule; neither was enforced server-side, so V3 itself cannot be used to settle it.

**Cost to reverse.** One line in the seeded `clerk` bundle if clerks should lose the ability; the permission check and the
scope resolver are unaffected.

---

## 32. A district belongs to a state; the SRS's `branchId` claim is wrong

**Decision.** `district.state_id` is a foreign key to `state`. The ETL maps `regions.branchId` → `state_id`, and regions no
longer contribute to branch-placeholder detection. The edit dialog filters Area of loss by State.

**Why.** Every one of the 155 districts resolves to one of the 15 states — Johor's 15 districts (Batu Pahat, Kluang,
Mersing…) sit under `state.id = 1` — while casefiles use branches 2..14. V3's own dialog compares
`region.branchId === stateOfLoss` (`assignBranch.vue#L416-L420`), which is only coherent if `branchId` is a state id. The
SRS (`01-data-dictionary.md` "regions", `02-er-model.md`) asserts the opposite; that is a specification defect, and the
V4 ETL inherited it.

**What it fixes.** The previous mapping created two phantom branches (ids 1 and 15) from region values, so the branch
master had 15 rows for 13 real branches. After the correction: 13 branches, 155 districts, all with a state, and 15
districts in Johor.

**Cost to reverse.** One migration and an ETL re-run; nothing else reads the old column.

---

## 33. The V3 TAT email template is a separate per-case reminder

**Decision.** The current V4 TAT job stays an aggregate nightly digest behind `jobs.tat_alerts.enabled`. The client's V3
template is not copied into that digest. It is a **per-case** reminder at `tatAlert + 1` days, subject
**REPORT SUBMISSION REMINDER**, sent to the adjuster and `sys.admin`, with the vehicle, AASB reference, insurer, assigned
date, department, sub-category, branch and adjuster. Adopting it needs a dedicated reminder job and a per-case sent
marker.

**Why.** The V3 wording says the report is due "within the next three days"; that sentence only makes sense at the
`tatAlert + 1` trigger. Sending it from the overdue digest, or copying it without the per-case fields, would be a
half-faithful template. The source is
`aasbtech-v3/do-backend-v3/app/controllers/transporter.controller.js` (`sendTatAlerts`).

**Cost to reverse.** Add the reminder job, select the full case fields and add a per-case sent identity; the digest can
remain as an additional summary.

---

## 34. Fraud status is an explicit tri-state; every existing file is Genuine

**Decision.** `casefile.fraud_status` is `GENUINE`, `SUSPECTED_FRAUD` or `FRAUD`, defaulting to `GENUINE`. `is_flagged` is derived as `status !== 'GENUINE'`; `flag_reason` keeps the latest remark for the detail card. Every existing row, including the two migrated `flag_reason = 'FRAUD'` rows (casefiles 220194 and 220250), is backfilled to Genuine. The audited `PATCH /casefiles/:id/fraud-status` requires a remark and `expected_version`, writes one `CASEFILE_FRAUD_STATUS_CHANGED` event and is available to admin, super admin, manager, branch manager, clerk and branch clerk through `casefile.fraud.flag`.

**Why.** The owner confirmed on 2026-11-30 that the V3 flag was never used. Keeping a mix of migrated text and a new tri-state would make the list badge and detail disagree. Clerks are included because they run the file at HQ and in the branches; the permission, not the role name, is the boundary.

**Cost to reverse.** Drop the column and permission; the event history remains the audit record.

---

## 35. TAT login alerts are acknowledgement-only and per-user

**Decision.** The TAT attention dialog is a login acknowledgement: no Escape, backdrop or close X; it closes only on
**I acknowledge**. Its table follows the V3 alert/max split with reference, assignment date, outstanding days and stage.
`user.tat_alerts_on_login` (default true) lets one user stop the dialog without silencing the firm; the Welcome summary
stays visible, and the profile page warns before disabling it.

**Why.** Busy users should not be trapped by a modal, but they should also not lose the summary. The per-user switch is
the smallest model that keeps the acknowledgement useful without making it noise.

**Cost to reverse.** Drop the column and the profile toggle; the dialog remains available on Welcome.
