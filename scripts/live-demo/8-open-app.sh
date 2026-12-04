#!/usr/bin/env bash
# STEP 8 - Prints and opens the NEW frontend URL and the API health page.
# Usage: ./scripts/live-demo/8-open-app.sh
source "$(dirname "$0")/common.sh"
load_vars
URL=$(frontend_url); API=$(tf output -raw api_base_url 2>/dev/null || true)
[[ -n "$URL" ]] || die "No frontend_url in Terraform outputs (did step 5 finish?)."
printf '\n  %sFrontend:%s %s\n  %sHealth:%s   %s/api/health\n\n' "$C_B" "$C_0" "$URL" "$C_B" "$C_0" "$API"
command -v open >/dev/null && { open "$URL/"; open "$API/api/health"; } || true
