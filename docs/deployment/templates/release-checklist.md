# Release checklist

Use one copy per release. Do not skip a line because "it worked last time".

## Identity

- [ ] Release commit: `________________`
- [ ] CI run ID / URL: `________________`
- [ ] Artifact downloaded from that exact run
- [ ] Operator and date: `________________`

## Before touching the host

- [ ] V3 `https://aasbtech.com/` returns 200
- [ ] V4 `https://v4.aasbtech.com/readyz` is healthy
- [ ] `df -h` has room for a backup and build
- [ ] Database backup taken and verified (`-- Dump completed`)
- [ ] Document volume/overlay mounted and readable
- [ ] Release window agreed (required for migrations)
- [ ] No uncommitted work on the host checkout

## Deploy

- [ ] Artifact copied to `/tmp/aasb-build` and owned by `aasb`
- [ ] `ARTIFACT_DIR=/tmp/aasb-build REF=<same-commit> bash scripts/deploy/release.sh`
- [ ] `db:deploy` reported no failure
- [ ] `db:seed` completed (41 / 181)
- [ ] `db:check` reported `parity check passed`
- [ ] PM2 reload succeeded

## Verify

- [ ] `v4pm2 ls` shows `aasb-api` and `aasb-worker` online
- [ ] `/healthz` returns ok
- [ ] `/readyz` returns ready with `db:ok`
- [ ] Sign-in works; reload keeps the session
- [ ] Changed screen/feature checked
- [ ] `v4pm2 logs` has no new errors
- [ ] V3 still returns 200
- [ ] Backup path recorded: `________________`

## If it fails

- [ ] Stop; do not keep retrying blindly
- [ ] Restore the previous `dist` from the release backup
- [ ] If data changed, restore the verified `v4` dump
- [ ] Reload PM2 and verify `/readyz`
- [ ] Record the failure and the recovery path
