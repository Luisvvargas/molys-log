#!/usr/bin/env bash
# STEP 1 - Read-only preflight. Changes nothing in Azure, GitHub or Terraform state.
# Usage: ./scripts/live-demo/1-preflight.sh          (quick, ~1 min, use in class)
#        ./scripts/live-demo/1-preflight.sh --full   (adds a Terraform refresh plan, use before class)
source "$(dirname "$0")/common.sh"
FULL=0; [[ "${1:-}" == "--full" ]] && FULL=1
LOG="$LOG_DIR/1-preflight-$TS.log"
exec > >(tee "$LOG") 2>&1

step "Computer and tools"
echo "  OS: $(uname -s) $(uname -r) $(uname -m)   shell: $SHELL   bash: $BASH_VERSION"
for c in terraform az node npm zip curl git; do
  command -v "$c" >/dev/null && ok "$c found" || bad "$c missing (macOS: brew install $c; for az: brew install azure-cli)"
done
command -v gh >/dev/null && ok "gh found" || warn "gh missing: step 10 will print manual GitHub instructions (brew install gh)"
if command -v terraform >/dev/null; then
  TFV=$(terraform version | head -1 | sed -E 's/[^0-9]*([0-9]+)\.([0-9]+).*/\1 \2/')
  set -- $TFV
  if [[ "$1" -gt 1 || ( "$1" -eq 1 && "$2" -ge 11 ) ]]; then ok "$(terraform version | head -1) (>= 1.11)"; else bad "Terraform >= 1.11 required: brew upgrade hashicorp/tap/terraform"; fi
fi
if command -v node >/dev/null; then
  NV=$(node -v | sed -E 's/v([0-9]+).*/\1/'); [[ "$NV" -ge 22 ]] && ok "node $(node -v)" || warn "node $(node -v): Node 22+ recommended"
fi
[[ "$FAILS" -eq 0 ]] || die "Install the missing tools, then run this again."

step "Repository and Terraform files"
git -C "$ROOT" fetch -q origin 2>/dev/null || true
echo "  repo: $ROOT  commit: $(git -C "$ROOT" rev-parse --short HEAD)"
[[ "$(git -C "$ROOT" rev-list --count HEAD..origin/main 2>/dev/null || echo 0)" -eq 0 ]] && ok "repo up to date with origin/main" || warn "repo is behind origin/main (run: git pull)"
[[ -f "$INFRA/terraform.tfvars" ]] && ok "infra/terraform.tfvars present" || bad "infra/terraform.tfvars missing"
[[ -f "$STATE" ]] && ok "infra/terraform.tfstate present (serial $(state_field serial), lineage $(state_field lineage))" || bad "infra/terraform.tfstate missing: get it from Luis (see guide, 'State handover')"
[[ "$FAILS" -eq 0 ]] || die "Fix the files above first."
tf init -input=false >/dev/null && ok "terraform init" || bad "terraform init failed"
tf validate -no-color >/dev/null && ok "terraform validate" || bad "terraform validate failed"
load_vars
echo "  subscription $SUB | RG $RG | location $LOC | postgres $PGLOC ($PG_SKU) | frontend $HOSTING"
[[ "$HOSTING" == "blob" ]] && ok "frontend_hosting = blob (fallback required by Azure for Students)" || bad "frontend_hosting must be \"blob\" on this subscription"
[[ -n "$OIDC_CLAIM" ]] && ok "github_oidc_repo_claim set" || warn "github_oidc_repo_claim empty: GitHub OIDC login may fail after rebuild"

step "Azure login and permissions"
check_account
ME_NAME=$(az account show --query user.name -o tsv)
ME_ID=$(az ad signed-in-user show --query id -o tsv 2>/dev/null || true)
ok "logged in as $ME_NAME on $(az account show --query name -o tsv) ($(az account show --query state -o tsv))"
if [[ -n "$ME_ID" ]]; then
  ROLES=$(az role assignment list --assignee "$ME_ID" --scope "/subscriptions/$SUB" --include-inherited --query "[].roleDefinitionName" -o tsv 2>/dev/null | sort -u | tr '\n' ',')
  if [[ "$ROLES" == *"Owner,"* || ( "$ROLES" == *"Contributor,"* && "$ROLES" == *"User Access Administrator,"* ) ]]; then
    ok "subscription roles: ${ROLES%,}"
  else bad "need Owner on the subscription (has: ${ROLES%,}). Luis: Portal > Subscription > Access control (IAM) > Add role assignment > Owner > $ME_NAME"; fi
fi

step "Regions, SKUs and quotas (Azure for Students)"
ALLOWED=$(az policy assignment list --disable-scope-strict-match --query "[].parameters.listOfAllowedLocations.value[]" -o tsv 2>/dev/null | sort -u | tr '\n' ' ')
if [[ -n "$ALLOWED" ]]; then
  for r in "$LOC" "$PGLOC"; do [[ " $ALLOWED " == *" $r "* ]] && ok "$r allowed by policy" || bad "$r NOT in allowed regions: $ALLOWED"; done
else warn "could not read the allowed-regions policy (expected: westus northcentralus mexicocentral brazilsouth canadacentral)"; fi
for ns in Microsoft.Web Microsoft.Storage Microsoft.KeyVault Microsoft.DBforPostgreSQL Microsoft.Insights Microsoft.OperationalInsights Microsoft.ManagedIdentity; do
  st=$(az provider show -n "$ns" --query registrationState -o tsv 2>/dev/null || echo unknown)
  [[ "$st" == "Registered" ]] && ok "provider $ns" || bad "provider $ns is $st (fix: az provider register -n $ns)"
done
az functionapp list-flexconsumption-locations --query "[].name" -o tsv 2>/dev/null | tr 'A-Z' 'a-z' | tr -d ' ' | grep -qx "$LOC" \
  && ok "Flex Consumption available in $LOC" || warn "could not confirm Flex Consumption in $LOC"
az postgres flexible-server list-skus -l "$PGLOC" -o json 2>/dev/null | grep -q "\"${PG_SKU#B_}\"" \
  && ok "PostgreSQL ${PG_SKU#B_} listed in $PGLOC" || warn "PostgreSQL ${PG_SKU#B_} not listed in $PGLOC (fallback regions: mexicocentral, canadacentral)"
USAGE=$(az storage account show-usage -l "$LOC" --query "[currentValue, limit]" -o tsv 2>/dev/null | tr '\n\t' '  ')
[[ -n "$USAGE" ]] && ok "storage accounts in $LOC (used/limit): $USAGE" || warn "could not read storage quota"
echo "  Credit: check the remaining Azure for Students credit at https://www.microsoftazuresponsor.com/balance"

step "Current infrastructure"
N=$(managed_count)
if [[ "$N" -gt 0 ]]; then
  require_live_state
  ok "state manages $N resources"
  [[ "$(az group exists -n "$RG")" == "true" ]] && ok "resource group $RG exists" || warn "resource group $RG not found in Azure (state may be stale)"
  echo "  frontend: $(frontend_url)"
  KV=$(tf output -raw key_vault_name 2>/dev/null || true)
  ST=$(az storage account list -g "$RG" --query "[0].name" -o tsv 2>/dev/null || true)
  [[ -n "$KV" ]] && { az keyvault secret list --vault-name "$KV" --query "[].name" -o tsv >/dev/null 2>&1 \
    && ok "Key Vault data access ($KV)" || bad "no Key Vault data access. Fix (Luis or Owner): az role assignment create --role 'Key Vault Secrets Officer' --assignee $ME_NAME --scope \$(az group show -n $RG --query id -o tsv)"; }
  [[ -n "$ST" ]] && { az storage container list --account-name "$ST" --auth-mode login --query "[].name" -o tsv >/dev/null 2>&1 \
    && ok "Blob data access ($ST)" || bad "no Blob data access. Fix (Luis or Owner): az role assignment create --role 'Storage Blob Data Contributor' --assignee $ME_NAME --scope \$(az group show -n $RG --query id -o tsv)"; }
  EXTRA=$(unmanaged_resources)
  [[ -z "$EXTRA" ]] && ok "no unmanaged resources in $RG" || warn "unmanaged resources in $RG (step 4 deletes them first):"$'\n'"$EXTRA"
else
  [[ "$(az group exists -n "$RG")" == "true" ]] && bad "state is EMPTY but $RG exists in Azure: wrong/missing state file. Do NOT run destroy or rebuild." \
    || ok "state empty and $RG absent: ready for step 5 (rebuild)"
fi
echo "  soft-deleted Key Vaults (harmless, new names are used): $(az keyvault list-deleted --query 'length(@)' -o tsv 2>/dev/null || echo '?')"

step "GitHub (only needed for step 10)"
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh secret list -R "$GH_REPO" 2>/dev/null | grep -q AZURE_CLIENT_ID && ok "gh can see $GH_REPO secrets" || warn "gh cannot manage $GH_REPO secrets (Luis does step 10, or makes you a repo admin)"
else warn "gh not logged in (gh auth login) - step 10 can be done by Luis in the browser"; fi

if [[ "$FULL" -eq 1 && "$N" -gt 0 ]]; then
  step "Terraform refresh plan (read-only, ~2 min)"
  set +e; tf plan -input=false -lock-timeout=60s -detailed-exitcode -no-color > "$LOG_DIR/plan-$TS.txt" 2>&1; rc=$?; set -e
  case $rc in
    0) ok "infrastructure matches the code (no changes)";;
    2) warn "plan shows changes (expected if someone other than the last applier runs it: admin role assignments). Summary: $(grep -E '^Plan:' "$LOG_DIR/plan-$TS.txt")";;
    *) bad "plan failed - see $LOG_DIR/plan-$TS.txt";;
  esac
fi

record_run preflight
step "Result"
[[ "$FAILS" -eq 0 ]] && { ok "PREFLIGHT OK"; echo "  log: $LOG"; } || die "PREFLIGHT FOUND $FAILS PROBLEM(S) - see FAIL lines above. Log: $LOG"
