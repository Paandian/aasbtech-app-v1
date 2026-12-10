# Working rules for this repository

- **Do not wait for CI at the end of a task.** Finish the work locally, run the relevant gates, commit and push, then
  report. Check the GitHub Actions result at the **start of the next task** (or when the owner asks). A failed run is
  fixed before new work begins; it is not a reason to hold the completed change.
- Check permissions, never role names, for access decisions. Never read scope, roles or a user id from the request query
  or body.
- **Read `docs/progress.md` first** — it is the short current-state summary. **`docs/progress-history.md`** is the
  era-organised history for durable decisions and outcomes; **`docs/archive/progress-history-archive.md`** is the raw log and
  should only be opened for exact historical detail. Keep the summary current with each slice and append new work to the
  current era rather than starting a new top-level section. `docs/archive/next-implementation.md` is the brief for a pass, not a
  progress log.
- Run the database commands from `docs/progress.md`; never run `db:reset`, `migrate-v3*` or authoring migrations on a
  shared/hosted database.
- The first UAT deployment is manual by the owner. **Do not SSH into or run commands on a shared/production host unless
  the owner explicitly asks for that in the turn.** The default is to provide copy-paste steps and wait for the owner's
  output. Never automate SSH, deployment, database changes or secret handling on the owner's host.
