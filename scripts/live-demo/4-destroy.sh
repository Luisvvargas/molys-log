#!/usr/bin/env bash
# STEP 4 - DESTROYS all Azure infrastructure managed by Terraform, after a typed confirmation.
# Usage: ./scripts/live-demo/4-destroy.sh        (run 3-preview-destroy.sh first)
source "$(dirname "$0")/common.sh"
LOG="$LOG_DIR/4-destroy-$TS.log"; exec > >(tee "$LOG") 2>&1
load_vars; check_account; require_live_state
[[ -f "$WORK/last-backup" && -f "$(cat "$WORK/last-backup")/terraform.tfstate" ]] || die "No backup found. Run 3-preview-destroy.sh first."
[[ -f "$INFRA/destroy.tfplan" ]] || die "No saved destroy plan. Run 3-preview-destroy.sh first."

echo "  Subscription: $(az account show --query name -o tsv) ($SUB)"
echo "  Resource group: $RG  |  resources in state: $(managed_count)  |  backup: $(cat "$WORK/last-backup")"
confirm_typed "$RG" "This permanently deletes $RG, its PostgreSQL database and all uploaded files."

SECONDS=0
EXTRA=$(unmanaged_resources)
if [[ -n "$EXTRA" ]]; then
  step "Removing resources Terraform does not manage"
  echo "$EXTRA" | awk '{print $2}' | while read -r id; do az resource delete --ids "$id" -o none && echo "  deleted $id"; done
fi

step "terraform apply destroy.tfplan (typically 8-15 min; PostgreSQL is the slowest)"
set +e; tf apply -input=false -lock-timeout=60s -no-color destroy.tfplan; rc=$?; set -e
if [[ $rc -ne 0 ]]; then
  warn "Saved plan rejected or apply failed; retrying once with a fresh destroy (same confirmation still applies)."
  tf destroy -input=false -lock-timeout=60s -no-color -auto-approve || die "Destroy failed after $(elapsed). See the guide: 'Step 4 fails'. Log: $LOG"
fi
rm -f "$INFRA/destroy.tfplan"

step "Checking"
[[ "$(managed_count)" -eq 0 ]] && ok "Terraform state is empty" || bad "state still has $(managed_count) resources"
[[ "$(az group exists -n "$RG")" == "false" ]] && ok "$RG no longer exists in Azure" || bad "$RG still exists"
record_run destroy
[[ "$FAILS" -eq 0 ]] && ok "DESTROY COMPLETE in $(elapsed)" || die "Destroy incomplete after $(elapsed). Re-run this script (safe)."
