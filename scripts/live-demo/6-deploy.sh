#!/usr/bin/env bash
# STEP 6 - Builds and deploys the API and the frontend to the rebuilt infrastructure (scripts/deploy.sh).
# Usage: ./scripts/live-demo/6-deploy.sh
source "$(dirname "$0")/common.sh"
LOG="$LOG_DIR/6-deploy-$TS.log"; exec > >(tee "$LOG") 2>&1
load_vars; check_account; require_live_state
SECONDS=0
# New role assignments can take a few minutes to propagate; deploy.sh is idempotent, so retry.
for attempt in 1 2 3; do
  step "Deploy attempt $attempt/3"
  if RESOURCE_GROUP="$RG" "$ROOT/scripts/deploy.sh"; then
    record_run deploy; ok "DEPLOY COMPLETE in $(elapsed)"; echo "  frontend: $(frontend_url)"; exit 0
  fi
  [[ $attempt -lt 3 ]] && { warn "deploy failed (often Azure permissions still propagating); waiting 60 s"; sleep 60; }
done
die "Deploy failed 3 times after $(elapsed). See the guide: 'Step 6 fails'. Log: $LOG"
