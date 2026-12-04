#!/usr/bin/env bash
# STEP 10 - Points GitHub Actions at the NEW managed identity (its client ID changes on every rebuild).
# Usage: ./scripts/live-demo/10-github-oidc.sh          (update the secret)
#        ./scripts/live-demo/10-github-oidc.sh --run    (update the secret and run the deploy workflow)
source "$(dirname "$0")/common.sh"
load_vars; check_account; require_live_state
CLIENT_ID=$(tf output -raw github_oidc_client_id)
TENANT_ID=$(az account show --query tenantId -o tsv)
echo "  Repository:            $GH_REPO"
echo "  AZURE_CLIENT_ID     -> $CLIENT_ID   (new)"
echo "  AZURE_TENANT_ID        $TENANT_ID   (unchanged)"
echo "  AZURE_SUBSCRIPTION_ID  $SUB   (unchanged)"
echo "  (identifiers, not passwords)"
if ! command -v gh >/dev/null || ! gh auth status >/dev/null 2>&1; then
  warn "gh is not available/logged in. Manual: GitHub > $GH_REPO > Settings > Secrets and variables > Actions > AZURE_CLIENT_ID > Update > paste the new value above."
  exit 0
fi
confirm_typed "yes" "Update the AZURE_CLIENT_ID secret of $GH_REPO?"
gh secret set AZURE_CLIENT_ID -R "$GH_REPO" --body "$CLIENT_ID"
ok "AZURE_CLIENT_ID updated"
record_run github-oidc
if [[ "${1:-}" == "--run" ]]; then
  gh workflow run deploy.yml -R "$GH_REPO" --ref main
  sleep 8
  RUN=$(gh run list -R "$GH_REPO" --workflow deploy.yml -L 1 --json databaseId -q '.[0].databaseId')
  ok "deploy workflow started: https://github.com/$GH_REPO/actions/runs/$RUN"
  echo "  Follow it with: gh run watch $RUN -R $GH_REPO"
fi
