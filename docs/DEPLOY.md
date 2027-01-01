# Deploying

## Why we deploy over SSH instead of CapRover

CapRover's captain process crashes periodically and has crashed mid-deploy, silently dropping deploys while GitHub Actions still reported success. GitHub Actions now builds and pushes the image to GHCR only, and we deploy straight to Docker Swarm over SSH using `scripts/caprover-ssh-deploy.sh`.

CapRover still owns nginx, domains, TLS, and service environment variables.

## Normal deploy (3 commands)

Run from your Mac in this repo:

```bash
git push origin main                       # triggers GitHub Actions "Build image"
DRY_RUN=1 scripts/caprover-ssh-deploy.sh   # preview the deploy without changing anything
scripts/caprover-ssh-deploy.sh             # wait for build, update Swarm, verify
```

Pass a specific commit SHA (short or full) as the first argument to deploy a commit other than `HEAD`.

## Migrations

This app shares the folio's database and never migrates it: Kira-v2 owns the schema. The script skips migrations by default. When a change here needs a new column or table, deploy Kira-v2 first.

## Rollback

The deploy script prints the previous image and exact rollback command when it finishes. To roll back immediately:

```bash
ssh sdev-evan docker service rollback accounts
```

If the deploy script fails verification, it prints the failing task errors and last 30 log lines and runs `docker service rollback` automatically.

## CapRover dashboard trap

CapRover remembers the last image **it** deployed. Saving **anything** for the app in the CapRover dashboard (including env var edits) puts that older image back on the Swarm service.

After any change in the CapRover dashboard, immediately re-run `scripts/caprover-ssh-deploy.sh <sha>` to restore the current image.

## Rules

- **Never** deploy through CapRover or the CapRover dashboard.
- **Never** restart CapRover to fix a deploy.
- **Never** print env var values or secrets in logs, terminal output, or command lines.
- **Never** run two deploys at once.
