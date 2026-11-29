# Testing the TAT digest in development

The TAT job is off by default. It is gated by **Admin → System → Settings → Scheduled jobs → TAT midnight
notification** (`jobs.tat_alerts.enabled`), and the global notification switch (`notifications.enabled`) must also be
on. In development, `MAIL_TRANSPORT=log` is the default, so **no external email is sent**.

## 1. Start the stack

```powershell
docker compose -f docker-compose.dev.yml up -d
pnpm --filter @aasb/api dev
pnpm --filter @aasb/api worker
pnpm --filter @aasb/web dev
```

The worker runs the outbox, the claim calendar and the TAT check. Keep its terminal visible.

## 2. Render the email without sending anything

This uses the real worker sender and a fake transport. It does not touch the database or SMTP.

```powershell
pnpm exec tsx scripts/preview-tat-digest.ts
```

Expected subject:

```text
AASB: 3 overdue files / fail lewat
```

The text and HTML preview are written to:

```text
%TEMP%\aasb-tat-digest\sample.txt
%TEMP%\aasb-tat-digest\sample.html
```

Open the HTML file to check the final rendering.

## 3. Run the unit tests

```powershell
pnpm --filter @aasb/api test -- tat-digest
pnpm --filter @aasb/api test -- sender
```

These cover the Kuala Lumpur day window, grouping and deduplication, the off switch, the global notification-off
switch, the adjuster and branch-manager recipients, and the TAT email rendering.

## 4. Confirm the job is currently off

1. Sign in as a super administrator.
2. Open **Admin → System → Settings → Scheduled jobs**.
3. Confirm both switches are off:
   - Merimen integration scheduler
   - TAT midnight notification

With the switch off, the worker reads one setting each minute and does nothing. No `job_run` or notification is
written.

## 5. Enable the TAT switch

Turn on **TAT midnight notification** and save. Leave **Merimen integration scheduler** off.

The worker checks once a minute. If it is already after **00:01 Malaysia** and no digest has been queued today, it
catches up on the next tick. Otherwise it waits for the next day.

## 6. Verify the job run

```sql
SELECT id, job_code, status, started_at, finished_at, stats
FROM job_run
WHERE job_code = 'notifications.tat_digest'
ORDER BY id DESC
LIMIT 5;
```

Expected `stats` shape:

```json
{ "tenants": 1, "overdue": 4, "recipients": 2 }
```

- `tenants` is the number of tenants with the switch on.
- `overdue` is the number of active, overdue files found.
- `recipients` is the number of people whose digest was queued.
- No row is written when `recipients` is zero.

## 7. Verify the notification rows

```sql
SELECT id, user_id, channel, template_code, status, read_at, created_at
FROM notification
WHERE template_code = 'TAT_OVERDUE_DIGEST'
ORDER BY id DESC
LIMIT 30;
```

Expected for each recipient:

- one `BELL` row, initially `QUEUED`/unread;
- one `EMAIL` row, moved to `SENT` by the log sender, or visible in the admin outbox while queued.

The bell panel shows **Overdue files digest** with the date and count. Clicking it opens the Casefiles queue.

## 8. Verify the email content

With the log transport, the worker log shows the masked recipient, notification id and template code — not the full
body. Use the preview command in step 2 for the exact body.

If you need a real inbox test:

1. Use an isolated UAT/test mailbox.
2. Set `MAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_FROM` and the credentials.
3. Restart the worker.
4. Run the job, then switch back to `log`.

Do not point the development worker at the production mailbox.

## 9. Verify idempotency

Wait at least one minute and check both queries again. The same recipient must not receive a second digest on the
same Malaysia business day. The job checks existing `TAT_OVERDUE_DIGEST` rows created inside the Kuala Lumpur day
window before queueing.

## 10. Verify the off switches

1. Turn **TAT midnight notification** off and wait one tick. No new rows.
2. Turn it back on but turn **Notifications enabled** off. No new digest rows.
3. Restore both to the intended development state; leave the TAT switch off.

## 11. Clean up test rows

Only delete rows created during the test window. On a disposable development database:

```sql
DELETE FROM notification
WHERE template_code = 'TAT_OVERDUE_DIGEST'
  AND created_at >= '2026-11-29 00:00:00';

DELETE FROM job_run
WHERE job_code = 'notifications.tat_digest'
  AND started_at >= '2026-11-29 00:00:00';
```

Do not run that against production.

## 12. What the current job does not do

The V3 client template is a **per-case** reminder at `tatAlert + 1` days, subject **REPORT SUBMISSION REMINDER**,
with the vehicle, AASB reference, insurer, assigned date, department, sub-category, branch and adjuster. The current
V4 job is an **aggregate nightly overdue digest** with its own bilingual copy. Adopting the V3 wording requires a
dedicated per-case reminder job and a per-case sent marker; see the follow-up in `docs/progress.md` and
`docs/decisions.md` before changing the schedule.

## Safety

- Use the log transport for development.
- Do not enable the Merimen switch for a TAT test.
- The BELL rows are real rows in the development database. If real staff share that database, use a copy or a test
  tenant.
- Keep the TAT switch off when the test finishes.
