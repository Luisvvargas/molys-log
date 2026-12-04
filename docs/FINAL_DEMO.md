# Moly's Log — Final demo

## Implemented MVP

- Multiple pet profiles stored in PostgreSQL.
- Medical records for vaccines, vet visits, medications, weight and notes.
- Per-pet medical timeline.
- Upcoming and overdue vaccine reminders.
- PDF, JPEG and PNG attachments (maximum 5 MB) stored in the private `pet-documents` Blob container.
- Files are uploaded and downloaded through Azure Functions using Managed Identity; storage account keys remain disabled.
- Responsive React dashboard deployed by the existing GitHub Actions OIDC pipeline.

Each browser gets an anonymous guest profile (a UUID kept in `localStorage` and sent as `?profileId=`). The API scopes pets, records, alerts and attachments to it through `pets.owner_id`; another profile's data returns 404. This separates profiles but is **not authentication**: end-user sign-in is future work and must not be claimed in the presentation. Rows created before profiles existed have `owner_id = 'legacy'` and are hidden from new profiles.

## Live demo sequence

1. Open the frontend in a fresh browser profile and show the `Synced` status and the first-visit screen.
2. Add a pet (onboarding step 1 of 2).
3. Add a vaccine with a next-dose date inside the next 30 days (step 2 of 2), then follow the three-step tour.
4. Show the Next care card and the new timeline item.
5. Add a vet visit and attach one small PDF or image.
6. Refresh the page to prove PostgreSQL persistence.
7. Open the attachment to prove the private Blob path works through the API.
8. Open `/api/health` and show Key Vault, PostgreSQL and Blob checks as `true`.
9. Show the successful `ci` and `deploy` GitHub Actions runs.

## Presentation facts

- Frontend: React + Vite. Static Web Apps remains the intended Terraform option; the live deployment uses Blob Static Website because the Azure for Students allowed-region policy excludes every SWA region.
- API: Azure Functions Flex Consumption, Node 22.
- Data: PostgreSQL Flexible Server.
- Files: private Azure Blob Storage.
- Data separation: guest profile per browser (`owner_id`), not authentication.
- Secrets: Azure Key Vault with RBAC and Function Managed Identity.
- Deployment: GitHub Actions OIDC restricted to `main`; no stored Azure password.
- IaC: Terraform manages the existing 24-resource architecture.

## Live destroy and rebuild (required by the professor)

Run by Octavio from his laptop, which holds the only live Terraform state. Follow `docs/LIVE-DEMO-STEP-BY-STEP.md` (full guide: preparation, commands, expected output, what to say, recovery) or the one-page `docs/LIVE-DEMO-CHEAT-SHEET.md`. Scripts: `scripts/live-demo/` (1-preflight, check-app, 3-preview-destroy, 4-destroy, 5-rebuild, 6-deploy, 8-open-app, 10-github-oidc). The rebuild produces a new frontend URL and a new GitHub OIDC client ID.

## Before presenting

- Start PostgreSQL if it was stopped.
- Open the site several minutes early to absorb the Functions cold start.
- Keep a screenshot of the completed dashboard and the latest green GitHub Actions runs as a network fallback.
- Do not claim that Blob Static Website is SWA compliance or that end-user authentication is implemented.
