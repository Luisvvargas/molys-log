#!/usr/bin/env bash
# Shared helpers for the live destroy/rebuild demo. Sourced by the numbered scripts; not run directly.
# Compatible with the macOS default bash 3.2.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INFRA="$ROOT/infra"
GH_REPO="${GH_REPO:-Luisvvargas/molys-log}"
EXPECTED_RESOURCES=24
TS="$(date +%Y%m%d-%H%M%S)"
# Logs, backups and outputs live OUTSIDE the repository so nothing sensitive can be committed.
WORK="${LIVE_DEMO_DIR:-$HOME/molyslog-live-demo}"
LOG_DIR="$WORK/logs"
mkdir -p "$LOG_DIR"
chmod 700 "$WORK"

if [ -t 1 ]; then C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_B=$'\033[1m'; C_0=$'\033[0m'
else C_OK=""; C_WARN=""; C_ERR=""; C_B=""; C_0=""; fi
FAILS=0
step() { printf '\n%s==> %s%s\n' "$C_B" "$*" "$C_0"; }
ok()   { printf '  %sOK%s    %s\n' "$C_OK" "$C_0" "$*"; }
warn() { printf '  %sWARN%s  %s\n' "$C_WARN" "$C_0" "$*"; }
bad()  { printf '  %sFAIL%s  %s\n' "$C_ERR" "$C_0" "$*"; FAILS=$((FAILS + 1)); }
die()  { printf '%sERROR:%s %s\n' "$C_ERR" "$C_0" "$*" >&2; exit 1; }

tf() { terraform -chdir="$INFRA" "$@"; }

# Asks the operator to type an exact word; anything else aborts the script.
confirm_typed() {
  local word="$1" answer
  printf '\n%s%s%s\n' "$C_WARN" "$2" "$C_0"
  read -r -p "Type '$word' to continue (anything else aborts): " answer
  [[ "$answer" == "$word" ]] || die "Aborted by operator."
}

# Reads the effective Terraform variables (terraform.tfvars + defaults) in one console call.
load_vars() {
  [[ -f "$INFRA/terraform.tfvars" ]] || die "infra/terraform.tfvars not found (copy it from your backup)."
  [[ -d "$INFRA/.terraform" ]] || tf init -input=false >/dev/null
  local line
  line=$(echo 'join("|", [var.subscription_id, var.project, var.location, coalesce(var.postgres_location, var.location), var.frontend_hosting, var.github_repository, var.github_oidc_repo_claim, var.postgres_sku])' \
    | tf console 2>/dev/null | tail -n 1 | sed -e 's/^"//' -e 's/"$//')
  IFS='|' read -r SUB PROJECT LOC PGLOC HOSTING GH_REPO_VAR OIDC_CLAIM PG_SKU <<< "$line"
  [[ -n "${SUB:-}" && -n "${PROJECT:-}" ]] || die "Could not read Terraform variables (run 'terraform -chdir=infra init')."
  RG="${RESOURCE_GROUP:-rg-$PROJECT}"
}

# Fails unless the Azure CLI is logged in to the subscription named in terraform.tfvars.
check_account() {
  local current
  current=$(az account show --query id -o tsv 2>/dev/null) || die "Azure CLI not logged in. Run: az login"
  [[ "$current" == "$SUB" ]] || die "az is on subscription $current, tfvars expects $SUB. Run: az account set --subscription $SUB"
}

# Number of managed resources in local state (data sources excluded).
managed_count() { tf state list 2>/dev/null | grep -vc '^data\.' || true; }

# Resources in the resource group that Terraform does not manage (e.g. the "Failure Anomalies"
# smart detector rule and action group that Azure creates next to Application Insights).
# They block deletion of the resource group, so 2-destroy.sh removes them first.
unmanaged_resources() {
  az resource list -g "$RG" --query "[].[type,id]" -o tsv 2>/dev/null \
    | grep -viE '^(microsoft\.operationalinsights/workspaces|microsoft\.insights/components|microsoft\.storage/storageaccounts|microsoft\.keyvault/vaults|microsoft\.dbforpostgresql/flexibleservers|microsoft\.web/serverfarms|microsoft\.web/sites|microsoft\.web/staticsites|microsoft\.managedidentity/userassignedidentities)[[:space:]]' \
    || true
}

elapsed() { printf '%dm%02ds' $((SECONDS / 60)) $((SECONDS % 60)); }

STATE="$INFRA/terraform.tfstate"
state_field() { grep -m1 "\"$1\":" "$STATE" 2>/dev/null | sed -E 's/.*: *"?([^",]*)"?,?/\1/'; }

# Guards against running against an empty or unrelated state.
require_live_state() {
  local n; n=$(managed_count)
  [[ "$n" -gt 0 ]] || die "Terraform state is EMPTY ($STATE). Do not continue: restore the correct state first."
  grep -q "/subscriptions/$SUB/resourceGroups/$RG\"" "$STATE" \
    || die "State does not describe /subscriptions/$SUB/resourceGroups/$RG. Wrong state file?"
  [[ "$n" -eq "$EXPECTED_RESOURCES" ]] || warn "State has $n resources (expected $EXPECTED_RESOURCES)."
}

frontend_url() { tf output -raw frontend_url 2>/dev/null || true; }

# Records who ran which step, so the two laptops never work from diverging states.
record_run() { echo "$(date '+%F %T') $(whoami)@$(hostname -s) $1 serial=$(state_field serial) lineage=$(state_field lineage)" >> "$WORK/run-history.txt"; }
