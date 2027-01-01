#!/usr/bin/env bash
# Deploy a built image directly to Docker Swarm over SSH, bypassing CapRover.
#
# Usage:
#   scripts/caprover-ssh-deploy.sh [sha]
#
# Environment variables (with defaults):
#   SERVICE=accounts
#   IMAGE_REPO=ghcr.io/bsit-evanism/kira-accounts
#   SSH_HOST=sdev-evan
#   HEALTH_URL=https://accounts.kira.pics/healthz
#   WORKFLOW=deploy.yml      (by file name: GitHub lists workflows under the name on the default branch)
#   SKIP_MIGRATE=1          (Kira-v2 owns this database and its migrations)
#   DRY_RUN=0

set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/caprover-ssh-deploy.sh [sha]

Deploy a commit's container image directly to Docker Swarm over SSH.
Defaults to the current HEAD commit if [sha] is omitted.

Environment variables:
  SERVICE       Swarm service name (default: accounts)
  IMAGE_REPO    Container image repository (default: ghcr.io/bsit-evanism/kira-accounts)
  SSH_HOST      SSH host alias or user@host (default: sdev-evan)
  HEALTH_URL    URL that must return HTTP 200 three times in a row
                (default: https://accounts.kira.pics/healthz)
  WORKFLOW      GitHub workflow file that builds the image (default: deploy.yml)
  SKIP_MIGRATE  Set to 1 to skip Drizzle migrations (default: 1, as Kira-v2 owns the schema)
  DRY_RUN       Set to 1 to print planned actions without making changes (default: 0)
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

if [[ $# -gt 1 ]]; then
  echo "Error: expected at most one argument ([sha])." >&2
  usage >&2
  exit 1
fi

SERVICE="${SERVICE:-accounts}"
IMAGE_REPO="${IMAGE_REPO:-ghcr.io/bsit-evanism/kira-accounts}"
SSH_HOST="${SSH_HOST:-sdev-evan}"
HEALTH_URL="${HEALTH_URL:-https://accounts.kira.pics/healthz}"
WORKFLOW="${WORKFLOW:-deploy.yml}"
SKIP_MIGRATE="${SKIP_MIGRATE:-1}"
DRY_RUN="${DRY_RUN:-0}"

# Validate all parameters so nothing can be injected into local or remote commands.
re_service='^[a-zA-Z0-9][a-zA-Z0-9_.-]*$'
re_repo='^[a-z0-9][a-z0-9._/-]*$'
re_host='^[a-zA-Z0-9][a-zA-Z0-9@._-]*$'
re_url='^https?://[a-zA-Z0-9._:/?&=+%~-]+$'
re_flag='^[01]$'
re_sha40='^[0-9a-fA-F]{40}$'
re_sha40_lower='^[0-9a-f]{40}$'

if [[ ! "$SERVICE" =~ $re_service ]]; then
  echo "Error: invalid SERVICE '$SERVICE'." >&2
  exit 1
fi
if [[ ! "$IMAGE_REPO" =~ $re_repo ]]; then
  echo "Error: invalid IMAGE_REPO '$IMAGE_REPO'." >&2
  exit 1
fi
if [[ ! "$SSH_HOST" =~ $re_host ]]; then
  echo "Error: invalid SSH_HOST '$SSH_HOST'." >&2
  exit 1
fi
if [[ ! "$HEALTH_URL" =~ $re_url ]]; then
  echo "Error: invalid HEALTH_URL '$HEALTH_URL'." >&2
  exit 1
fi
if [[ ! "$SKIP_MIGRATE" =~ $re_flag ]]; then
  echo "Error: SKIP_MIGRATE must be 0 or 1." >&2
  exit 1
fi
if [[ ! "$DRY_RUN" =~ $re_flag ]]; then
  echo "Error: DRY_RUN must be 0 or 1." >&2
  exit 1
fi

# Step a: resolve a full 40-char commit SHA and wait for the "Build image" workflow if gh is available.
if [[ $# -eq 1 ]]; then
  RAW_SHA="$1"
else
  RAW_SHA="$(git rev-parse HEAD)"
fi

if [[ "$RAW_SHA" =~ $re_sha40 ]]; then
  SHA="$(printf '%s' "$RAW_SHA" | tr 'A-F' 'a-f')"
else
  if ! SHA="$(git rev-parse --verify "${RAW_SHA}^{commit}" 2>/dev/null)"; then
    echo "Error: could not resolve '$RAW_SHA' to a commit SHA." >&2
    exit 1
  fi
fi

if [[ ! "$SHA" =~ $re_sha40_lower ]]; then
  echo "Error: resolved SHA '$SHA' is not a valid 40-char hex commit SHA." >&2
  exit 1
fi

IMAGE="${IMAGE_REPO}:${SHA}"

if [[ "$DRY_RUN" == "1" ]]; then
  echo "[1/6] [dry-run] Commit ${SHA} -> ${IMAGE} (would wait for GitHub Actions \"Build image\" run if gh is available)."
  echo "[2/6] [dry-run] Would run on ${SSH_HOST}: docker pull ${IMAGE}"
  if [[ "$SKIP_MIGRATE" == "1" ]]; then
    echo "[3/6] [dry-run] Would skip migrations (SKIP_MIGRATE=1)."
  else
    echo "[3/6] [dry-run] Would read DATABASE_URL from ${SERVICE} on ${SSH_HOST} and run: docker run --rm --network <service-net> -w /app/packages/db -e DATABASE_URL ${IMAGE} node ./node_modules/.bin/drizzle-kit migrate"
  fi
  echo "[4/6] [dry-run] Would run on ${SSH_HOST}: docker service update --with-registry-auth --image ${IMAGE} --update-order start-first --update-failure-action rollback --update-monitor 30s --detach=false ${SERVICE}"
  echo "[5/6] [dry-run] Would verify for up to 120s: spec image, running task image, UpdateStatus=completed, and 3 consecutive HTTP 200 responses from ${HEALTH_URL} (rolling back on failure)."
  echo "[6/6] [dry-run] Would print previous image and rollback command: ssh ${SSH_HOST} docker service rollback ${SERVICE}"
  exit 0
fi

if command -v gh >/dev/null 2>&1; then
  RUN_INFO=""
  attempt=0
  while [[ $attempt -lt 3 ]]; do
    RUN_INFO="$(gh run list \
      --workflow "$WORKFLOW" \
      --commit "$SHA" \
      --limit 1 \
      --json databaseId,status,conclusion \
      --jq 'if length > 0 then "\(.[0].databaseId // "")|\(.[0].status // "")|\(.[0].conclusion // "")" else "" end' \
      2>/dev/null || true)"
    if [[ -n "$RUN_INFO" ]]; then
      break
    fi
    attempt=$((attempt + 1))
    if [[ $attempt -lt 3 ]]; then
      sleep 5
    fi
  done

  if [[ -n "$RUN_INFO" ]]; then
    IFS='|' read -r RUN_ID RUN_STATUS RUN_CONCLUSION <<< "$RUN_INFO"
    if [[ "$RUN_STATUS" != "completed" ]]; then
      echo "[1/6] Waiting for GitHub Actions \"Build image\" run ${RUN_ID} for ${SHA}..."
      if ! gh run watch "$RUN_ID" --exit-status >/dev/null; then
        echo "Error: \"Build image\" run ${RUN_ID} failed for commit ${SHA}." >&2
        exit 1
      fi
    elif [[ "$RUN_CONCLUSION" != "success" ]]; then
      echo "Error: \"Build image\" run ${RUN_ID} finished with conclusion '${RUN_CONCLUSION}' for commit ${SHA}." >&2
      exit 1
    else
      echo "[1/6] Commit ${SHA} verified (\"Build image\" run ${RUN_ID} succeeded)."
    fi
  else
    echo "[1/6] Commit ${SHA} resolved (no \"Build image\" run found via gh; proceeding to pull)."
  fi
else
  echo "[1/6] Commit ${SHA} resolved (gh not installed; skipping workflow check)."
fi

# Steps b-f: execute on the Swarm manager over SSH via a quoted heredoc.
ssh "$SSH_HOST" bash -s -- "$SERVICE" "$IMAGE" "$HEALTH_URL" "$SKIP_MIGRATE" "$SSH_HOST" <<'REMOTE_EOF'
set -euo pipefail

SERVICE="$1"
IMAGE="$2"
HEALTH_URL="$3"
SKIP_MIGRATE="$4"
SSH_HOST="$5"

# Step b: pull the new image (no sudo; user is in docker group).
echo "[2/6] Pulling ${IMAGE} on ${SSH_HOST}..."
docker pull -q "$IMAGE" >/dev/null

PREV_IMAGE="$(docker service inspect "$SERVICE" --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}')"

# Swarm reports no update when the image is live already, so there is nothing to roll back either.
CHANGED=1
if [[ "${PREV_IMAGE%%@*}" == "$IMAGE" ]]; then
  CHANGED=0
fi

# Step c: run migrations in a one-off container of the NEW image before switching.
if [[ "$SKIP_MIGRATE" == "1" ]]; then
  echo "[3/6] Skipping migrations (SKIP_MIGRATE=1)."
else
  DATABASE_URL="$(docker service inspect "$SERVICE" \
    --format '{{range .Spec.TaskTemplate.ContainerSpec.Env}}{{println .}}{{end}}' \
    | awk -F= '$1 == "DATABASE_URL" { sub(/^DATABASE_URL=/, ""); print; exit }')"

  if [[ -z "$DATABASE_URL" ]]; then
    echo "Error: DATABASE_URL not found in service spec for ${SERVICE}." >&2
    exit 1
  fi

  NET="$(docker service inspect "$SERVICE" \
    --format '{{if .Spec.TaskTemplate.Networks}}{{(index .Spec.TaskTemplate.Networks 0).Target}}{{else if .Spec.Networks}}{{(index .Spec.Networks 0).Target}}{{end}}')"

  if [[ -z "$NET" ]]; then
    echo "Error: could not determine Docker network for service ${SERVICE}." >&2
    exit 1
  fi

  echo "[3/6] Running Drizzle migrations on network ${NET}..."
  export DATABASE_URL
  docker run --rm \
    --network "$NET" \
    -w /app/packages/db \
    -e DATABASE_URL \
    "$IMAGE" \
    node ./node_modules/.bin/drizzle-kit migrate
  unset DATABASE_URL
fi

print_diagnostics_and_rollback() {
  local reason="$1"
  echo "Error: ${reason}" >&2
  echo "--- Task status & errors (${SERVICE}) ---" >&2
  docker service ps "$SERVICE" --no-trunc --format '{{.ID}} | {{.Name}} | {{.Image}} | {{.CurrentState}} | {{.Error}}' | head -n 10 >&2 || true
  echo "--- Last 30 log lines (${SERVICE}) ---" >&2
  docker service logs --tail 30 "$SERVICE" 2>&1 | tail -n 30 >&2 || true
  if [[ "$CHANGED" == "0" ]]; then
    echo "This version was live already, so nothing was rolled back." >&2
    exit 1
  fi
  # Swarm may have rolled back by itself already; a second rollback would undo that.
  local now
  now="$(docker service inspect "$SERVICE" --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}')"
  if [[ "${now%%@*}" == "$IMAGE" ]]; then
    echo "Rolling back ${SERVICE}..." >&2
    docker service rollback "$SERVICE" >&2 || true
  else
    echo "Swarm already rolled back to ${now}." >&2
  fi
  exit 1
}

# Step d: update the Swarm service.
update_rc=0
if [[ "$CHANGED" == "0" ]]; then
  echo "[4/6] ${SERVICE} runs this version already; nothing to update."
else
  echo "[4/6] Updating Swarm service ${SERVICE} -> ${IMAGE}..."
  docker service update \
    --with-registry-auth \
    --image "$IMAGE" \
    --update-order start-first \
    --update-failure-action rollback \
    --update-monitor 30s \
    --detach=false \
    "$SERVICE" >/dev/null || update_rc=$?
fi

if [[ "$update_rc" -ne 0 ]]; then
  print_diagnostics_and_rollback "docker service update failed (exit ${update_rc})."
fi

# Step e: verify for up to 2 minutes.
echo "[5/6] Verifying ${SERVICE} and ${HEALTH_URL} (up to 120s)..."
deadline=$(( $(date +%s) + 120 ))
health_ok=0
last_reason="verification timed out"

while [[ "$(date +%s)" -lt "$deadline" ]]; do
  spec_image="$(docker service inspect "$SERVICE" --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}')"
  spec_image_base="${spec_image%%@*}"
  update_state="$(docker service inspect "$SERVICE" --format '{{if .UpdateStatus}}{{.UpdateStatus.State}}{{end}}')"

  # Without an update, the state left by an earlier one means nothing.
  if [[ "$CHANGED" == "0" ]]; then
    update_state="completed"
  fi

  case "$update_state" in
    rollback_*)
      print_diagnostics_and_rollback "Swarm reported UpdateStatus=${update_state}."
      ;;
  esac

  if [[ "$spec_image" != "$IMAGE" && "$spec_image_base" != "$IMAGE" ]]; then
    health_ok=0
    last_reason="service spec image is '${spec_image}', expected '${IMAGE}'"
    sleep 3
    continue
  fi

  if [[ "$update_state" != "completed" ]]; then
    health_ok=0
    last_reason="UpdateStatus is '${update_state:-none}', expected 'completed'"
    sleep 3
    continue
  fi

  running_ok=0
  while IFS='|' read -r task_state task_image; do
    task_image_base="${task_image%%@*}"
    case "$task_state" in
      Running*)
        if [[ "$task_image" == "$IMAGE" || "$task_image_base" == "$IMAGE" ]]; then
          running_ok=1
          break
        fi
        ;;
    esac
  done <<TASKS_EOF
$(docker service ps "$SERVICE" --filter desired-state=running --no-trunc --format '{{.CurrentState}}|{{.Image}}')
TASKS_EOF

  if [[ "$running_ok" -ne 1 ]]; then
    health_ok=0
    last_reason="no running task found with image '${IMAGE}'"
    sleep 3
    continue
  fi

  http_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$HEALTH_URL" 2>/dev/null || echo "000")"
  if [[ "$http_code" == "200" ]]; then
    health_ok=$((health_ok + 1))
    if [[ "$health_ok" -ge 3 ]]; then
      break
    fi
    sleep 2
  else
    health_ok=0
    last_reason="${HEALTH_URL} returned HTTP ${http_code} (waiting for 3 consecutive 200s)"
    sleep 3
  fi
done

if [[ "$health_ok" -lt 3 ]]; then
  print_diagnostics_and_rollback "${last_reason}."
fi

# Step f: print previous image and exact rollback command.
if [[ "$CHANGED" == "0" ]]; then
  echo "[6/6] Verified ${SERVICE} on ${IMAGE}. It was live before, so nothing changed."
else
  echo "[6/6] Verified ${SERVICE} on ${IMAGE}. Previous image: ${PREV_IMAGE} | Rollback: ssh ${SSH_HOST} docker service rollback ${SERVICE}"
fi
REMOTE_EOF
