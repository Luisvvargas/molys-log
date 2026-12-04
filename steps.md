show azure resources:
az resource list -g rg-molyslog -o table

managed by terraform:
cd ~/dev/molys_log/infra
terraform state list

0. Open project
cd ~/dev/molys_log

1. Preflight
bash scripts/live-demo/1-preflight.sh
Check that our environment is ready.

2. Open application
bash scripts/live-demo/8-open-app.sh
Show our application running on Azure.

3. Preview destruction
bash scripts/live-demo/3-preview-destroy.sh
Preview which resources Terraform will destroy.

------------------------------------------------
4. Destroy
bash scripts/live-demo/4-destroy.sh
Confirmation: rg-molyslog
Destroy our infrastructure.

5. Rebuild
bash scripts/live-demo/5-rebuild.sh
Confirmation: REBUILD
Recreate our infrastructure using Terraform.

6. Deploy
bash scripts/live-demo/6-deploy.sh
Deploy our application to Azure.

7. Verify
bash scripts/live-demo/check-app.sh
Verify that our application works.

8. Open application
bash scripts/live-demo/8-open-app.sh
Show our application running again.






Project
cd ~/dev/molys_log
code .

Verify azure account
az account show --query name -o tsv

Iinitiate terraform and providers
cd ~/dev/molys_log/infra
terraform init

Validate code 
terraform validate

Show manager resources
terraform state list

Show plan
terraform plan
> this confirms that infraestructure matches code

Verify app
cd ..
bash scripts/verify.sh 
> Terraform configuration matches the deployed infrastructure
> verification script confirms that the frontend, API, database, Key Vault and Blob Storage are working correctly.

Get terraform page url
cd ~/dev/molys_log/infra
terraform output

Open
open "$(terraform output -raw frontend_url)"



LIVE DEMO
cd ~/dev/molys_log/infra
terraform init
terraform validate
terraform state list
terraform plan
cd ..
bash scripts/verify.sh


TEST STATIC WEB APP
cd ~/dev/molys_log/infra
terraform state list | grep -E 'static_web_app|static_website'

- azurerm_storage_account_static_website.frontend[0] = blob
- azurerm_static_web_app.main[0] = static web app


SHUT DOWN BACKEND
Identify resources
cd ~/dev/molys_log/infra

RG="rg-molyslog"
FUNC=$(terraform output -raw function_app_name)
DB=$(terraform output -raw postgres_server_name)

Stop backend and DB
az functionapp stop -g "$RG" -n "$FUNC"
az postgres flexible-server stop -g "$RG" -n "$DB"

TURN ON BACKEND
az postgres flexible-server start -g "$RG" -n "$DB"
az functionapp start -g "$RG" -n "$FUNC"

Verify
cd ~/dev/molys_log
bash scripts/verify.sh