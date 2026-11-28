# Spec pointer — AASB SRS

The specification is **not vendored** in this repository. It is a separate git repository and is treated as a frozen
input to the V4 build.

|                                                  |                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------ |
| Repository                                       | `https://github.com/Paandian/srs.git`                                          |
| Branch                                           | `main`                                                                         |
| **Baseline commit this code is written against** | `ae59511` — _docs(srs): handoff — progress, task backlog, start-here guidance_ |
| Baseline pinned                                  | 2026-11-23                                                                     |
| Local working copy                               | `D:\GitHub\aasbtech-v3\srs` (next to `do-backend-v3` and `do-client-v3`)       |

## Getting it on a new machine

```bash
mkdir D:\GitHub\aasbtech-v3
cd D:\GitHub\aasbtech-v3
git clone https://github.com/Paandian/srs.git
git -C srs checkout ae59511
```

The V3 source trees are **not** part of this repository and are not required to build or run V4. They are required only
to re-verify an SRS claim against `backend:path#Lx` / `client:path#Lx`:

```bash
git clone https://github.com/Paandian/do-backend-v3.git
git clone https://github.com/Paandian/do-client-v3.git
```

## Why a pointer and not a submodule or a copy

- The SRS is complete for the V4 build; it is not being edited alongside the code. A copy would be the same bytes with
  two places to update.
- A broken or missing pointer is loud (`docs/README.md` names the exact commit); a stale vendored copy is silent.
- The regeneration tools in `srs/evidence/tools/` read the live `auth_crud` database and both V3 repositories from the
  `D:\GitHub\aasbtech-v3\{do-backend-v3,do-client-v3}` layout. Keeping the spec at that path keeps those tools working.

## If the spec moves

Anything past `ae59511` is unreviewed for this codebase. Before adopting it:

1. `git -C srs log --oneline ae59511..origin/main` and read the diff.
2. Update the commit in this file in the same PR that adopts the change.
3. Re-check the generated documents (`01-data-dictionary.md`, `02-er-model.md`, `06-api-catalogue.md`) for a
   baseline drift diff.

## V4 claims supplement

The external SRS predates the owner's claims walkthrough. **`docs/claims-v4.md` is the authoritative monthly-claims
specification for V4** and supersedes `aasbtech-v3/srs/03-functional-spec/11-claims-v3.md` wherever they differ. The
V3 source and sample report/workbook are reference material only.

## Reading order

`AGENTS.md` → `progress.md` → `task.md` → `00-overview.md` → `04-workflow-state-machine.md` → `05-rbac-matrix.md` →
`to-be/00` … `to-be/03`.
