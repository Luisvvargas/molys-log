#!/usr/bin/env bash
# STEP 3 - Backs up the Terraform state locally and PREVIEWS the destruction. Deletes nothing.
# Usage: ./scripts/live-demo/3-preview-destroy.sh
source "$(dirname "$0")/common.sh"
LOG="$LOG_DIR/3-preview-destroy-$TS.log"; exec > >(tee "$LOG") 2>&1
load_vars; check_account; require_live_state

step "Backup (state, tfvars, outputs, resource list) - stays on this computer"
B="$WORK/backups/$TS"; mkdir -p "$B"; chmod 700 "$B"
cp "$STATE" "$B/"; cp "$INFRA/terraform.tfvars" "$B/"; cp "$INFRA/.terraform.lock.hcl" "$B/"
[[ -f "$STATE.backup" ]] && cp "$STATE.backup" "$B/" || true
tf output -no-color > "$B/outputs.txt" 2>/dev/null || true
tf state list > "$B/state-list.txt"
az resource list -g "$RG" --query "[].{name:name,type:type,location:location}" -o table > "$B/azure-resources.txt"
echo "$B" > "$WORK/last-backup"
ok "backup saved in $B ($(ls "$B" | wc -l | tr -d ' ') files)"

step "Resources that Terraform does not manage (would block deleting the resource group)"
EXTRA=$(unmanaged_resources)
[[ -z "$EXTRA" ]] && ok "none" || { echo "$EXTRA"; warn "step 4 deletes these first (Azure auto-created them for Application Insights)"; }

step "Destroy preview (terraform plan -destroy)"
tf plan -destroy -input=false -lock-timeout=60s -no-color -out=destroy.tfplan > "$LOG_DIR/destroy-plan-$TS.txt" 2>&1 \
  || { tail -n 30 "$LOG_DIR/destroy-plan-$TS.txt"; die "Destroy preview failed (nothing was deleted)."; }
grep -E '^  # ' "$LOG_DIR/destroy-plan-$TS.txt" | sed 's/^  # /  - /' || true
grep -E '^Plan:' "$LOG_DIR/destroy-plan-$TS.txt" || true
ok "saved plan: infra/destroy.tfplan (step 4 applies exactly this plan)"
echo "  Nothing was deleted. Current frontend: $(frontend_url)"
record_run preview-destroy
