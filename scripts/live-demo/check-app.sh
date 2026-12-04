#!/usr/bin/env bash
# STEPS 2 and 7 - Checks the running app end to end (frontend, /api/health, pets API, CORS). Read-only.
# Usage: ./scripts/live-demo/check-app.sh
source "$(dirname "$0")/common.sh"
LOG="$LOG_DIR/check-app-$TS.log"; exec > >(tee "$LOG") 2>&1
load_vars; check_account
[[ "$(az group exists -n "$RG")" == "true" ]] || die "Resource group $RG does not exist (nothing to check)."
step "Checking the live application in $RG"
RESOURCE_GROUP="$RG" "$ROOT/scripts/verify.sh"
step "Terraform view"
echo "  managed resources in state: $(managed_count) (expected $EXPECTED_RESOURCES)"
echo "  frontend URL: $(frontend_url)"
echo "  API health:   $(tf output -raw api_base_url 2>/dev/null)/api/health"
record_run check-app
