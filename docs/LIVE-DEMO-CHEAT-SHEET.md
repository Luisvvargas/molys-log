# Moly's Log: Live destroy and rebuild cheat sheet

```bash
cd ~/Documents/SCHOOL/semestre9/cloud_computing/mollyslog/molys-log
```

| # | Command | You type | Success looks like | ~Time |
|---|---------|----------|--------------------|-------|
| 1 | `bash scripts/live-demo/1-preflight.sh` | – | `PREFLIGHT OK` | 1 min |
| 2 | `bash scripts/live-demo/check-app.sh` | – | `VERIFY OK` + current URL | 1–5 min |
| 3 | `bash scripts/live-demo/3-preview-destroy.sh` | – | backup saved + `24 to destroy` | 2 min |
| 4 | `bash scripts/live-demo/4-destroy.sh` | `rg-molyslog` | `DESTROY COMPLETE` | 8–15 min |
| 5 | `bash scripts/live-demo/5-rebuild.sh` | `REBUILD` | `24 to add` … `NEW FRONTEND URL:` | 10–20 min |
| 6 | `bash scripts/live-demo/6-deploy.sh` | – | `DEPLOY COMPLETE` | 3–6 min |
| 7 | `bash scripts/live-demo/check-app.sh` | – | `VERIFY OK` + **new** URL | 1–5 min |
| 8 | `bash scripts/live-demo/8-open-app.sh` | – | browser opens new site + /api/health | – |
| 9 | Demo: pet → vaccine → Next care → vet visit + PDF → refresh → open file → /api/health | | | 3–5 min |
| 10 | `bash scripts/live-demo/10-github-oidc.sh --run` | `yes` | `AZURE_CLIENT_ID updated` + run link | 1 min |

**Present slides while steps 4 and 5 run.** Every step can be retried: run the same command again.

**If something fails**

- Step 1: run the fix shown on the `FAIL` line. "state EMPTY" or "Wrong state file" means **STOP** and show the video.
- Not logged in: `az login --tenant <LUIS_TENANT_ID>`, then `az account set --subscription <LUIS_SUBSCRIPTION_ID>`.
- Step 4: run it again. Plan B: `az group delete -n rg-molyslog --yes`, then `mv infra/terraform.tfstate ~/molyslog-live-demo/backups/planB.tfstate`, then go to step 5.
- Step 5 `SkuNotAvailable`: set `postgres_location = "canadacentral"` in `infra/terraform.tfvars`, then run 5 again.
- Steps 5, 6 or 7 with `403`/`503` right after creation: wait 1–2 min and run again (permissions propagating, cold start).
- Step 10 without gh: Luis pastes the printed client ID into GitHub > Settings > Secrets > Actions > `AZURE_CLIENT_ID`.

**Rules:** only Octavio's laptop runs Terraform · no pushes to `main` during class · never run with an empty or unknown state.

**Lines to say:** read-only preflight → current app healthy → backup and destroy plan of 24 resources → destroy → everything comes back from code → code deploy over Entra ID → same checks pass on the new URL → live demo → OIDC client ID updated, no passwords stored.
