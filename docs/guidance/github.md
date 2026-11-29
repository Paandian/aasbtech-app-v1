# GitHub CLI and CI

The pipeline is `.github/workflows/ci.yml`: one job, `Verify`, on a fresh Ubuntu VM with a MySQL 8 service container.
Every push to `main` and every pull request runs it. The first failing step ends the job, so "all jobs failed" usually
means one early step.

## Install and sign in (once per machine)

```powershell
winget install --id GitHub.cli
gh auth login        # GitHub.com → HTTPS → authenticate with a browser
gh auth status       # confirm
```

`gh` must be on `PATH` for a new terminal; if not, use `C:\Program Files\GitHub CLI\gh.exe`.

## Read a run

```bash
gh run list --limit 5            # recent runs: status, commit, duration
gh run watch                     # follow the run for the current commit
gh run view                      # this run, step by step
gh run view --log-failed         # only the failing step's log
gh run view <run-id>             # a specific run
gh run view <run-id> --log-failed
gh run rerun --failed            # retry without a new commit
```

Filter a long log for the actual error:

```bash
gh run view <run-id> --log-failed | grep -E '##\[error\]|error TS|ELIFECYCLE'
```

A TypeScript failure looks like `error TS2448: …`; a package failure ends in `[ELIFECYCLE] Command failed`.

## Artifacts

The build job uploads the three `dist` folders, kept 7 days.

```bash
gh run download <run-id> -n build      # into ./build
```

## What the pipeline checks, in order

`checkout → node 22 → pnpm → install --frozen-lockfile → prisma generate → typecheck → lint → format → migrate →
seed → db:check → test → build → upload artifact`

Anything that passes locally should pass there, with three exceptions worth remembering: no `.env` (the workflow injects
its own variables), no local MySQL (it starts a container), and no cached files.

## Working rhythm

Run the local gates before a push: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` and `pnpm build`.
Do **not** wait for CI after every push. At the start of the next task, check the previous run:

```bash
gh run list --limit 1
```

If the last push is green, start the new task. If it is red, fix that before adding more work. Wait for a green run
before merging, deploying or asking someone else to review. CI is the backstop, not a per-command waiter.

## Branch protection (optional)

Settings → Branches → **Add branch protection rule** (or Settings → Rules → new ruleset), pattern `main`, tick
**Require status checks to pass before merging**, select **CI / Verify**.

Consequence: a red run blocks pushing to `main`. With one developer, either push a short-lived branch and merge, or
temporarily disable the rule for a hotfix. Currently **not enabled** — direct pushes are allowed.

## Repo facts

- Remote: `https://github.com/Paandian/aasbtech-app-v1.git`
- Workflow: `.github/workflows/ci.yml`
- Workflows are only read from the default branch for `workflow_dispatch`, and from the pushed commit otherwise.
