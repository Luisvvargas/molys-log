#!/usr/bin/env bash
# STEP 5 - Recreates the full infrastructure from code with Terraform, after a typed confirmation.
# Usage: ./scripts/live-demo/5-rebuild.sh
source "$(dirname "$0")/common.sh"
LOG="$LOG_DIR/5-rebuild-$TS.log"; exec > >(tee "$LOG") 2>&1
load_vars; check_account
N=$(managed_count)
if [[ "$N" -eq 0 ]]; then
  [[ "$(az group exists -n "$RG")" == "false" ]] || die "$RG still exists in Azure but the state is empty. Wait for step 4 to finish (az group exists -n $RG must say false)."
else
  require_live_state
  warn "State already has $N resources: this run RESUMES an interrupted rebuild (safe)."
fi

step "Rebuild plan (terraform plan)"
tf plan -input=false -lock-timeout=60s -no-color -out=rebuild.tfplan > "$LOG_DIR/rebuild-plan-$TS.txt" 2>&1 \
  || { tail -n 30 "$LOG_DIR/rebuild-plan-$TS.txt"; die "Rebuild plan failed (nothing was created)."; }
grep -E '^Plan:|No changes' "$LOG_DIR/rebuild-plan-$TS.txt" || true
confirm_typed "REBUILD" "Terraform will create the resources listed above in subscription $SUB."

SECONDS=0
step "terraform apply (typically 10-20 min; PostgreSQL is the slowest)"
set +e; tf apply -input=false -lock-timeout=60s -no-color rebuild.tfplan; rc=$?; set -e
rm -f "$INFRA/rebuild.tfplan"
[[ $rc -eq 0 ]] || die "Apply failed after $(elapsed). Re-run this script: Terraform keeps what was created and continues. Log: $LOG"

step "New infrastructure"
tf output -no-color | grep -E 'frontend_url|api_base_url|function_app_name|key_vault_name|postgres_server_name|github_oidc_client_id'
tf output -no-color > "$WORK/outputs-latest.txt"
cp "$STATE" "$WORK/backups/state-after-rebuild-$TS.tfstate"
echo "  managed resources: $(managed_count) (expected $EXPECTED_RESOURCES)"
record_run rebuild
ok "REBUILD COMPLETE in $(elapsed)"
printf '\n  %sNEW FRONTEND URL: %s%s\n' "$C_B" "$(frontend_url)" "$C_0"
