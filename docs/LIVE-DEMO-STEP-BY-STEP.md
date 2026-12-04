# Moly's Log: Live destroy and rebuild, step by step

Operator: **Octavio** (MacBook Air, macOS, Apple silicon, Terminal with zsh).
Every command is copy-and-paste. Run them **in order**, in **one** Terminal window, from the repository folder.
The scripts run with `bash`, so zsh is fine. Nothing here needs AI.

- **Total live time:** 25 to 40 minutes. PostgreSQL is slow both to delete and to create.
- **The plan:** destroy runs while you present the first slides, rebuild runs while you present the IaC and CI/CD slides, then you deploy, verify and demo.
- **Logs and backups:** saved to `~/molyslog-live-demo/`, outside the repository. They are never committed and never zipped.
- **Data loss:** destroy deletes the database and the uploaded files. The rebuilt app starts empty, and the demo creates fresh data.
- **New URL:** the frontend URL changes after the rebuild (new storage account name), so the URL in the slides and README stops working. Step 8 opens the new one.

---

## Part A: Before the presentation (days or hours before)

Do A1 to A7 once. When `1-preflight.sh --full` ends with `PREFLIGHT OK`, the laptop is ready.

### A1. Tools on Octavio's Mac (one time)

```bash
brew tap hashicorp/tap
brew install hashicorp/tap/terraform azure-cli gh node@22
terraform version; az version; node -v; gh --version
```
You need Terraform 1.11 or newer, Azure CLI, Node 22 or newer, gh, zip, curl and git. zip, curl and git come with macOS.

### A2. Repository (one time, then `git pull` the day before)

```bash
cd ~/Documents/SCHOOL/semestre9/cloud_computing/mollyslog/molys-log
git pull --ff-only
ls scripts/live-demo
```

### A3. Octavio's own Azure access to Luis's subscription (Luis does this; no passwords shared)

1. **Luis** opens the Azure Portal, goes to Microsoft Entra ID > Users > New user > **Invite external user**, enters Octavio's email and sends the invite. Octavio accepts it.
2. **Luis** opens Subscriptions > his Azure for Students subscription > Access control (IAM) > Add role assignment > **Owner** > Octavio. Owner is needed because Terraform creates role assignments.
3. **Octavio** logs in with his own account:
   ```bash
   az login --tenant <LUIS_TENANT_ID>
   az account set --subscription <LUIS_SUBSCRIPTION_ID>
   az account show --query "{name:name, user:user.name}" -o table
   az ad signed-in-user show --query id -o tsv     # send this object ID to Luis for A4
   ```
4. **Luis** gives Octavio's identity the same data-plane access Terraform gave Luis on the current resources. Destroy needs it, because the current Key Vault and storage roles belong to Luis:
   ```bash
   OCT=<OCTAVIO_OBJECT_ID>
   RGID=$(az group show -n rg-molyslog --query id -o tsv)
   az role assignment create --assignee-object-id "$OCT" --assignee-principal-type User --role "Key Vault Secrets Officer" --scope "$RGID"
   az role assignment create --assignee-object-id "$OCT" --assignee-principal-type User --role "Storage Blob Data Contributor" --scope "$RGID"
   ```
   These roles disappear with the resource group during the destroy, and the rebuild grants them to Octavio again automatically.

### A4. State handover (the most important rule)

Terraform's memory of what exists is `infra/terraform.tfstate`. Today it lives **only on Luis's Mac**.

1. **Luis** sends `infra/terraform.tfstate` and `infra/terraform.tfvars` to Octavio **privately**: AirDrop in person, or a password-protected zip with the password sent by a different channel. Never use Git, the course drive or the shareable ZIP.
2. **Octavio** puts both files in `infra/` and compares fingerprints with Luis:
   ```bash
   grep -m2 -E '"(serial|lineage)"' infra/terraform.tfstate
   ```
   Luis runs the same command. **Both outputs must be identical.**
3. **Luis** archives his copy so only one laptop can change Azure:
   ```bash
   mv infra/terraform.tfstate ~/molyslog-state-HANDED-TO-OCTAVIO-$(date +%F).tfstate
   ```
   From now on, **only Octavio runs Terraform**. Luis keeps the archive as an emergency backup only.
4. Nobody pushes to `main` until the presentation is over, because the deploy workflow would run against the infrastructure mid-demo.

If `terraform.tfvars` is lost, recreate it as shown below. It contains no secrets; only the subscription ID comes from Luis:
```hcl
subscription_id        = "<LUIS_SUBSCRIPTION_ID>"
github_repository      = "Luisvvargas/molys-log"
github_oidc_repo_claim = "Luisvvargas@130583049/molys-log@1464980155"
location               = "westus"
postgres_location      = "northcentralus"
frontend_hosting       = "blob"
swa_location           = "centralus"
```

### A5. GitHub (only for step 10)

Luis makes Octavio a repository **Admin** (Settings > Collaborators). Then Octavio runs `gh auth login` and chooses GitHub.com, HTTPS, browser.
If this is not possible, Luis does step 10 himself in the browser after the demo.

### A6. Full non-destructive check (the feasibility proof)

```bash
cd ~/Documents/SCHOOL/semestre9/cloud_computing/mollyslog/molys-log
bash scripts/live-demo/1-preflight.sh --full
bash scripts/live-demo/check-app.sh
bash scripts/live-demo/3-preview-destroy.sh
```
- `--full` runs a read-only Terraform plan with Octavio's identity. A few `role_assignment` changes are normal because Octavio is not the last person who applied. **Errors are not normal**: fix them before class.
- `3-preview-destroy.sh` must list 24 resources: `Plan: 0 to add, 0 to change, 24 to destroy.` It deletes nothing.
- Check that the backup exists: `ls ~/molyslog-live-demo/backups/`. Also copy `infra/terraform.tfstate` to a USB drive or another private place.

The original deployment, with the same regions, SKU and `blob` fallback, has already been built once on this subscription. The preflight re-checks the allowed regions, the PostgreSQL B1ms SKU, the providers, the storage quota and the credit link.

### A7. One hour before

```bash
cd ~/Documents/SCHOOL/semestre9/cloud_computing/mollyslog/molys-log
git pull --ff-only
az account show --query name -o tsv          # if this fails: az login --tenant <LUIS_TENANT_ID>
bash scripts/live-demo/check-app.sh          # also warms up the API
```
- If PostgreSQL was stopped, start it with `az postgres flexible-server start -g rg-molyslog -n <psql name from check-app>`.
- Plug in the charger, disable sleep, and close VS Code or any other Terminal running Terraform.
- Increase the Terminal font size (Cmd +).
- Keep the 38-second demo video ready as a fallback.

---

## Part B: During the presentation

Open Terminal and run this once:
```bash
cd ~/Documents/SCHOOL/semestre9/cloud_computing/mollyslog/molys-log
```

### Step 1. Preflight checks (about 1 min)
```bash
bash scripts/live-demo/1-preflight.sh
```
- **Expected:** green `OK` lines and, at the end, `PREFLIGHT OK`. `WARN` lines are informational.
- **Say:** "First, a read-only preflight: tools, Azure login, permissions, allowed regions, quotas and our Terraform state with 24 resources."
- **If it fails:** read the `FAIL` line, which shows the fix.
  - Not logged in: `az login --tenant <LUIS_TENANT_ID>`.
  - Wrong subscription: `az account set --subscription <LUIS_SUBSCRIPTION_ID>`.
  - "state EMPTY" or "Wrong state file": **stop**. Do not destroy. Show the demo video instead.
- **Retry:** safe. It changes nothing.

### Step 2. Verify the existing application (1 to 5 min)
```bash
bash scripts/live-demo/check-app.sh
```
- **Expected:** `Frontend ... HTTP 200`, `API health: HTTP 200 {"status":"ok",...}`, `Pets API: HTTP 200 []`, a CORS header, then `VERIFY OK`, and the current frontend URL.
- **Say:** "This is the application running right now on Azure. Health shows Key Vault, PostgreSQL and Blob Storage connected."
- **If it fails:** a cold start makes the script retry for up to 5 minutes. If it still fails, continue anyway, because this infrastructure is about to be destroyed.
- **Retry:** safe. It is read-only.

### Step 3. Preview the destruction (about 2 min)
```bash
bash scripts/live-demo/3-preview-destroy.sh
```
- **Expected:**
  - `backup saved in ~/molyslog-live-demo/backups/<time>`.
  - A list of resources, then `Plan: 0 to add, 0 to change, 24 to destroy.`
  - Possibly up to two resources that Azure created automatically for Application Insights.
- **Say:** "Before deleting anything we back up the state and ask Terraform for a destroy plan: exactly 24 resources, nothing outside our code."
- **If it fails:**
  - `403` or `AuthorizationFailed`: the A3/A4 roles are missing.
  - `state lock`: another Terraform is running, so close it and retry.
- **Retry:** safe. It deletes nothing.

### Step 4. Destroy, with explicit confirmation (8 to 15 min)
```bash
bash scripts/live-demo/4-destroy.sh
```
When asked, type `rg-molyslog` and press Enter.
- **Expected:** many `Destroying...` and `Destruction complete` lines, then `Terraform state is empty`, `rg-molyslog no longer exists in Azure` and `DESTROY COMPLETE in XmYYs`.
- **Say:** "Now the real destruction. Terraform deletes the resources in dependency order. PostgreSQL takes the longest, so I'll continue with the slides while it runs."
- **If it fails:**
  1. Run the same command again. It is safe and continues where it stopped.
  2. If an error names `azurerm_key_vault_secret.db_admin_password`, run `terraform -chdir=infra state rm azurerm_key_vault_secret.db_admin_password`. If it names the static website, run `terraform -chdir=infra state rm 'azurerm_storage_account_static_website.frontend[0]'`. Then run the command again. Deleting the parent resource removes these anyway.
  3. **Plan B** (Azure deletes everything directly):
     ```bash
     az group delete -n rg-molyslog --yes
     mv infra/terraform.tfstate ~/molyslog-live-demo/backups/state-before-planB.tfstate
     ```
     Then go to Step 5. The state is now empty and the resource group is gone.
- **Retry:** safe. You confirm again each time.

### Step 5. Rebuild the infrastructure with Terraform (10 to 20 min)
```bash
bash scripts/live-demo/5-rebuild.sh
```
Check that the plan line says `Plan: 24 to add, 0 to change, 0 to destroy.`, then type `REBUILD` and press Enter.
- **Expected:** `Creation complete` lines, the outputs (`frontend_url`, `api_base_url`, `github_oidc_client_id`, and others), `managed resources: 24`, `REBUILD COMPLETE` and **`NEW FRONTEND URL: https://stmolyslog<new>.z22.web.core.windows.net`**.
- **Say:** "Everything comes back from code: same 24 resources, same regions allowed by Azure for Students, Blob static website hosting, Key Vault, managed identities and the GitHub OIDC identity. Names get a new random suffix, so the URL changes."
- **If it fails:** run the same command again. Terraform keeps what was created and continues.
  - `SkuNotAvailable` for PostgreSQL: edit `infra/terraform.tfvars`, set `postgres_location = "canadacentral"` (or `"mexicocentral"`) and run again.
  - "still exists in Azure": the delete is still finishing. Wait 1 minute and run again.
  - `403` on a container or Key Vault secret right after the role creation: wait 1 minute and run again.
- **Retry:** safe.

### Step 6. Deploy the API and the frontend (3 to 6 min)
```bash
bash scripts/live-demo/6-deploy.sh
```
- **Expected:** `Packaging API`, `Deploying API`, `Building frontend`, `Deploying frontend to Storage static website`, then `DEPLOY COMPLETE`.
- **Say:** "Infrastructure and code are separate: this deploys the Functions API and the React build. Upload uses Entra ID; storage keys are disabled."
- **If it fails:** the script already retries 3 times, waiting for new permissions to propagate. Check the internet connection and `az account show`, then run it again.
- **Retry:** safe. The deploy overwrites itself.

### Step 7. Verify the new deployment (1 to 5 min)
```bash
bash scripts/live-demo/check-app.sh
```
- **Expected:** the same lines as Step 2 with the **new** URL, ending with `VERIFY OK`.
- **Say:** "Same end-to-end checks on the rebuilt environment: frontend, health with Key Vault, PostgreSQL and Blob, data API and CORS."
- **If it fails:** health `503` right after a deploy usually means the Key Vault reference is still resolving or the app is cold. Wait 2 minutes and run it again.
- **Retry:** safe.

### Step 8. Open the new frontend URL
```bash
bash scripts/live-demo/8-open-app.sh
```
- **Expected:** the browser opens the new frontend and `/api/health`.
- **Say:** "This is the brand-new URL created by Terraform a few minutes ago."
- **If it fails:** a 404 right after deploy means the static site is still propagating. Wait 30 seconds and refresh. The URL is also printed in the Terminal.
- **Retry:** safe.

### Step 9. Demonstrate working functionality (3 to 5 min)
1. The first-visit screen appears, because this is a new site with an empty database.
2. Add a pet, then add a vaccine with a next dose within 30 days.
3. Show the Next care card and the timeline.
4. Add a vet visit with a small PDF or image attachment.
5. Refresh the page: the data persists in PostgreSQL.
6. Open the attachment (private Blob through the API).
7. Show `/api/health` with every check `true`.

- **Say:** "The rebuilt environment is fully functional, and the database schema was recreated automatically on first use."
- **If it fails:** refresh once. If the API is still slow, explain the cold start and show the demo video.

### Step 10. Reconfigure GitHub OIDC (if time allows, or right after class)
```bash
bash scripts/live-demo/10-github-oidc.sh --run
```
Type `yes` when asked.
- **Expected:** the new `AZURE_CLIENT_ID`, then `AZURE_CLIENT_ID updated` and a link to the started `deploy` workflow run.
- **Say:** "The GitHub Actions identity was recreated too, so its client ID changed. We update one non-secret value and the pipeline signs in with OIDC again, with no passwords stored."
- **If it fails:** if gh is not logged in or not an admin, the script prints the new value. Luis then pastes it into GitHub > Settings > Secrets and variables > Actions > `AZURE_CLIENT_ID`. If the workflow fails at login right away, wait 2 minutes for role propagation and re-run it from the Actions tab.
- **Retry:** safe. Setting the same value again changes nothing.

---

## After the presentation
- Keep using Octavio's laptop for any Terraform change. If Luis takes over again, hand the state back the same way as A4.
- The soft-deleted old Key Vault purges itself after 7 days and costs nothing.
- Update the frontend URL in the README or slides if needed: `terraform -chdir=infra output -raw frontend_url`.
