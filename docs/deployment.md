# Deployment

The deployment procedure is now a pack. **Start here:** [`docs/deployment/README.md`](deployment/README.md).

| I need to…                             | Read                                                            |
| -------------------------------------- | --------------------------------------------------------------- |
| Set up a new development machine       | [01 - Development fresh](deployment/01-dev-fresh-deployment.md) |
| Update an existing development machine | [02 - Development update](deployment/02-dev-release-update.md)  |
| Build a new production/UAT server      | [03 - Production fresh](deployment/03-prod-fresh-deployment.md) |
| Release new code to the live V4 server | [04 - Production update](deployment/04-prod-release-update.md)  |
| Run the current UAT host tasks         | [`docs/uat-deployment.md`](uat-deployment.md)                   |
| Migrate/cut over from V3               | [`docs/migration-plan.md`](migration-plan.md)                   |

The previous combined guide is archived at
[`docs/archive/deployment-pre-pack.md`](archive/deployment-pre-pack.md) for history. Do not follow it directly.

**Do not SSH into or run commands on a shared/production host unless the owner explicitly asks in that turn.** The
default is to provide the copy-paste steps and wait for the owner's output.
