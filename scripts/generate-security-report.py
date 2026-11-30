#!/usr/bin/env python3
"""Generate the Cloud Security Lab report (PDF) for Moly's Log.

Rebuilds security/Cloud-Security-Lab-Report-Molys-Log.pdf from the screenshots in
security/evidence/screenshots/ (gitignored). Values that change with every commit
(final Gitleaks commit count and CI run) are required arguments with no defaults:
take them from the `ci` run on main after the last commit, and only after confirming
that run reported "no leaks found".

Requirements: Python 3.10+, reportlab, pillow  (pip install reportlab pillow)

Example:
  python3 scripts/generate-security-report.py \\
      --commit-count 15 \\
      --ci-run-url https://github.com/Luisvvargas/molys-log/actions/runs/<run-id> \\
      --final-commit <short-sha>

This file holds no secrets, credentials, subscription/tenant IDs or Key Vault values.
The command output below is the curated, redacted evidence from the report's first
version (2026-11-20); raw evidence files stay in security/evidence/ (gitignored).
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import (Image, KeepTogether, Paragraph, Preformatted, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

ROOT = Path(__file__).resolve().parent.parent
REPO_URL = "https://github.com/Luisvvargas/molys-log"
RUN_URL_RE = re.compile(r"^https://github\.com/Luisvvargas/molys-log/actions/runs/(\d+)$")

# Figure 1 shows this run (latest when the first version of the report was written).
FIG1_RUN, FIG1_COMMIT, FIG1_COUNT = "44714292576", "85d816e", 13
OIDC_SUCCESS_RUN = f"{REPO_URL}/actions/runs/44682632588"
OIDC_NEGATIVE_RUN = f"{REPO_URL}/actions/runs/44693891488"
TF_KV_REF = ('DB_PASSWORD = "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.main.name};'
             'SecretName=db-admin-password)"')

FIGURES = {  # number -> original screenshot in --screenshots-dir (same files as the 2026-11-20 report)
    1: "crop-06-gitleaks-ci-main.png",
    2: "crop-03-keyvault-secrets.png",
    3: "03b-keyvault-rbac-roles.png",
    4: "04a-code-terraform-kv-reference.png",
    5: "crop-04b-code-health-reads-secret.png",
    6: "crop-05a-appinsights-old-password-rejected.png",
    7: "crop-05b-appinsights-new-password-ok.png",
    8: "01a-oidc-success-summary.png",
    9: "crop-01b-oidc-success-login.png",
    10: "crop-01c-oidc-success-verify.png",
    11: "crop-02-oidc-negative-test-oidc.png",
}

# ---------------------------------------------------------------- styles
NAVY = colors.HexColor("#1F3A5F")
GRID = colors.HexColor("#B7C3D3")
HEAD_BG = colors.HexColor("#DFE6F0")
GREY = colors.HexColor("#808080")

BODY = ParagraphStyle("body", fontName="Helvetica", fontSize=9.6, leading=12.6, spaceAfter=6, alignment=TA_LEFT)
TITLE = ParagraphStyle("title", parent=BODY, fontName="Helvetica-Bold", fontSize=19, leading=24, textColor=NAVY, spaceAfter=10)
H2 = ParagraphStyle("h2", parent=BODY, fontName="Helvetica-Bold", fontSize=15, leading=19, textColor=NAVY, spaceBefore=10, spaceAfter=7)
H3 = ParagraphStyle("h3", parent=BODY, fontName="Helvetica-Bold", fontSize=10, leading=13, spaceBefore=4, spaceAfter=5)
CELL = ParagraphStyle("cell", parent=BODY, fontSize=8.5, leading=10.8, spaceAfter=0)
CAPTION = ParagraphStyle("caption", parent=BODY, fontSize=8.6, leading=11, spaceBefore=3, spaceAfter=10)
CODE = ParagraphStyle("code", fontName="Courier", fontSize=6.6, leading=8.1, leftIndent=18, spaceBefore=2, spaceAfter=8)

FRAME_W = letter[0] - 2 * 0.8 * inch
CODE_COLS = 120


def c(text: str) -> str:
    """Inline code."""
    return f'<font face="Courier">{escape(text)}</font>'


def p(markup: str, style: ParagraphStyle = BODY) -> Paragraph:
    return Paragraph(markup, style)


def code(block: str) -> KeepTogether:
    """Monospaced evidence block. Long lines wrap (at a space or comma when possible) with a 4-space
    continuation indent; blocks that fit on one page are not split across pages."""
    out = []
    for line in block.strip("\n").splitlines():
        while len(line) > CODE_COLS:
            cut = max(line.rfind(" ", 0, CODE_COLS), line.rfind(",", 0, CODE_COLS) + 1)
            if cut < CODE_COLS * 0.6:
                cut = CODE_COLS
            out.append(line[:cut].rstrip())
            line = "    " + line[cut:].lstrip()
        out.append(line)
    block_ = KeepTogether([Preformatted("\n".join(out), CODE)])
    block_.is_code = True
    return block_


def glue_intros(story: list) -> list:
    """Pagination: keep each heading with what follows it, and each paragraph that introduces a code
    block on the same page as the block. Groups are flat (no nested KeepTogether)."""
    def parts(item):
        return list(item._content) if isinstance(item, KeepTogether) else [item]

    def is_heading(item):
        return isinstance(item, Paragraph) and item.style.name in ("h2", "h3")

    out: list = []
    pending: list = []  # heading(s) waiting for the next flowable
    for item in story:
        if is_heading(item):
            pending.append(item)
            continue
        if getattr(item, "is_code", False) and not pending and out and isinstance(parts(out[-1])[-1], Paragraph) \
                and not is_heading(parts(out[-1])[-1]):
            out[-1] = KeepTogether([*parts(out[-1]), *parts(item)])
        elif pending:
            out.append(KeepTogether([*pending, *parts(item)]))
            pending = []
        else:
            out.append(item)
    return out + pending


def table(rows: list[list[str]], widths: list[float]) -> Table:
    data = [[p(cell, CELL) for cell in row] for row in rows]
    t = Table(data, colWidths=[w * FRAME_W for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, GRID),
        ("BACKGROUND", (0, 0), (-1, 0), HEAD_BG),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    return t


def figure(path: Path, number: int, caption: str, max_h: float = 4.4 * inch) -> KeepTogether:
    if not path.is_file():
        sys.exit(f"Missing screenshot for Figure {number}: {path}")
    img = Image(str(path))
    scale = min(FRAME_W / img.imageWidth, max_h / img.imageHeight)
    img.drawWidth, img.drawHeight = img.imageWidth * scale, img.imageHeight * scale
    img.hAlign = "LEFT"
    return KeepTogether([img, p(f"<b>Figure {number}.</b> {caption}", CAPTION)])


# ---------------------------------------------------------------- content
def build_story(a: argparse.Namespace, shots: Path) -> list:
    run_id = RUN_URL_RE.match(a.ci_run_url).group(1)
    final_ref = f"commit {c(a.final_commit)}" if a.final_commit else c("main")
    fig = lambda n, cap, **kw: figure(shots / FIGURES[n], n, cap, **kw)  # noqa: E731
    s: list = []

    # ---- Header
    s += [
        p("Cloud Security Lab — Keep Secrets Out of Your Code", TITLE),
        p("<b>Project:</b> Moly's Log (pet medical history organizer) · <b>Team:</b> Luis Vargas, Jorge Octavio · "
          "CETYS Universidad, Cloud Computing"),
        p(f"<b>Repository:</b> {REPO_URL} (public) · <b>Date:</b> {escape(a.date)}"),
        p(f"<b>Azure:</b> Azure for Students subscription (Luis), resource group {c('rg-molyslog')}. Evidence below "
          "combines real screenshots (Figures 1–12) with verbatim command output, GitHub Actions logs and Application "
          "Insights results; identifiers such as subscription/tenant IDs are omitted. Secret values were never printed."),
        p(f"<b>Revision:</b> {escape(a.date)} update of the 2026-11-20 report: final Gitleaks scan of {c('main')}, "
          "corrected CORS description and evidence of the regional policy that blocks Azure Static Web Apps "
          "(Figure 12). The evidence in Parts B–E is the same as in the first version."),
    ]

    s += [p("Summary of requirements", H2), table([
        ["Requirement", "Status", "Evidence"],
        ["A. Full-history gitleaks scan + inventory, manual IaC review, .gitignore / .env.example", "Done",
         "§A, gitleaks-before.json, final CI scan of main"],
        ["B. Key Vault (RBAC), secrets in Key Vault, managed identity, least privilege, no hardcoded credentials",
         "Done", "§B"],
        ["C. Rotate exposed credentials, prove old one fails",
         "No real exposure found → controlled demonstration performed", "§C"],
        ["D. GitHub Actions OIDC (UAMI + federated credential on main), success run + negative test", "Done",
         "§D, run URLs"],
        ["Report questions 1 and 2", "Answered", "§E"],
        ["Screenshots (GitHub Actions, Key Vault, code, failed old credential, gitleaks, regional policy)",
         "Done — 12 real screenshots", "Figures 1–12"],
    ], [0.5, 0.25, 0.25])]

    # ---- A
    s += [
        p("A. Full history scan", H2),
        p(f"Gitleaks 8.30.1 was run against the complete Git history ({c('gitleaks git . --redact')}). The initial "
          "scan (<b>gitleaks-before.json</b>, local repository before publication) and a scan of a fresh full clone "
          f"of {c('main')} from GitHub (<b>gitleaks-after-main.json</b>) both returned an empty findings array. "
          f"CI ({c('ci.yml')}) repeats the same full-history scan on every push; the run after the last commit is "
          "the final evidence:"),
        code(f"""
gitleaks-before.json       : []
gitleaks-after-main.json   : []
ci run {FIG1_RUN}       : {FIG1_COUNT} commits scanned. no leaks found   (Figure 1, commit {FIG1_COMMIT})
final ci run {run_id} : {a.commit_count} commits scanned. no leaks found   (final scan of main)
"""),
        p(f"Final CI run ({final_ref}): {escape(a.ci_run_url)}"),
        p(f"Manual checks (things gitleaks does not always catch): full-history search for committed {c('.env')}, "
          f"{c('*.tfstate')}, {c('*.tfvars')}, {c('appsettings*.json')}, {c('local.settings.json')} (none); grep of "
          "IaC and scripts for hardcoded passwords/keys (none); full-history grep for GUIDs, account keys, SAS "
          "signatures, private keys and tokens (only a documentation placeholder GUID and the "
          f"{c('0.0.0.0')} firewall rule). The PostgreSQL password is generated by Terraform as an <i>ephemeral</i> "
          "value with <i>write-only</i> attributes, so it never appears in code, plan files or Terraform state."),
        KeepTogether([p("Secrets inventory", H3), table([
            ["Secret", "File", "Commit", "Still valid?", "Action"],
            ["None found by gitleaks or manual review in any commit", "—", "—", "—", "Nothing to rotate (see §C)"],
            [f"Storage account key inside a key-based {c('AzureWebJobsStorage')} connection string injected by the "
             "Terraform azurerm provider into the Function App <i>settings</i> (Azure configuration, never in Git)",
             "Azure app settings (not a repo file)", "n/a",
             "Not usable: shared-key auth is disabled on the account",
             "Setting overridden to empty in Terraform; host uses managed identity (commit 'force identity-based "
             "host storage')"],
        ], [0.31, 0.17, 0.08, 0.17, 0.27])]),
        Spacer(1, 6),
        p(f"{c('.gitignore')} excludes {c('.env*')} (except {c('.env.example')}), {c('*.tfstate*')}, {c('*.tfvars')} "
          f"(except the example), plan files, {c('local.settings.json')}, {c('security/')} and {c('gitleaks*.json')}. "
          f"{c('.env.example')} lists variable names only. CI ({c('ci.yml')}) re-runs gitleaks on the full history "
          "on every push."),
        fig(1, f"Screenshot — GitHub Actions <i>ci</i> workflow on {c('main')} (run {FIG1_RUN}, commit "
               f"{c(FIG1_COMMIT)}), step <i>Gitleaks (full history)</i>: {FIG1_COUNT} commits scanned, no leaks "
               "found. This was the latest run when the report was first written; the final scan is cited in §A."),
    ]

    # ---- B
    s += [
        p("B. Secrets in Azure Key Vault", H2),
        p("Key Vault uses Azure RBAC authorization. The only secret is the PostgreSQL administrator password (name "
          "shown, value never read):"),
        code("""
# Key Vault kv-molyslog-55kho
Name               RbacAuthorization    SoftDeleteDays    Sku
-----------------  -------------------  ----------------  --------
kv-molyslog-55kho  True                 7                 standard
# Secret names (values never read)
Name               ContentType                Enabled    Updated
-----------------  -------------------------  ---------  -------------------------
db-admin-password  PostgreSQL admin password  True       2026-11-20T07:45:24+00:00
# db-admin-password versions
Created                    Enabled
-------------------------  ---------
2026-11-20T04:20:38+00:00  True
2026-11-20T04:46:45+00:00  True
2026-11-20T07:45:24+00:00  True
"""),
        p("Role assignments (least privilege). The administrator manages secrets (Secrets Officer); the application "
          "only reads them (Secrets User) through its system-assigned managed identity; the GitHub identity has no "
          "Key Vault role:"),
        code("""
# Role assignments on rg-molyslog and its resources (principal labels resolved locally)
Contributor                    | id-github-actions (UAMI)    | resourceGroups/rg-molyslog
Key Vault Secrets Officer      | Administrator (Luis, user)  | vaults/kv-molyslog-55kho
Key Vault Secrets User         | Function App (system MI)    | vaults/kv-molyslog-55kho
Storage Blob Data Contributor  | Administrator (Luis, user)  | storageAccounts/stmolyslog55kho
Storage Blob Data Contributor  | id-github-actions (UAMI)    | storageAccounts/stmolyslog55kho
Storage Blob Data Owner        | Function App (system MI)    | storageAccounts/stmolyslog55kho
"""),
        p("The application reads the password through a Key Vault reference in the Function App settings (resolved "
          "by the platform with the app's managed identity), so no credential exists in code or in the repository:"),
        code("""
# Function App func-molyslog-55kho identity and Key Vault reference
# App settings (names; DB_PASSWORD shows the reference string, not the secret)
DEPLOYMENT_STORAGE_CONNECTION_STRING = <key-based string, AccountKey EMPTY; shared-key auth disabled>
APPLICATIONINSIGHTS_CONNECTION_STRING = <redacted>
DOCUMENTS_CONTAINER = pet-documents
DB_HOST = psql-molyslog-55kho.postgres.database.azure.com
AzureWebJobsStorage__accountName = stmolyslog55kho
STORAGE_ACCOUNT_NAME = stmolyslog55kho
DB_USER = molysadmin
AzureWebJobsStorage = <empty>
DB_NAME = molyslog
AzureWebJobsStorage__credential = managedidentity
DB_PASSWORD = @Microsoft.KeyVault(VaultName=kv-molyslog-55kho;SecretName=db-admin-password)
# Key Vault reference resolution status
Name         Status    Details
-----------  --------  -----------------------------------------
DB_PASSWORD  Resolved  Reference has been successfully resolved.
"""),
        p("Code that consumes it: Terraform sets " + c(TF_KV_REF) +
          f" ({c('infra/main.tf')}), and {c('api/src/health.js')} uses {c('env.DB_PASSWORD')} to open a TLS "
          f"connection to PostgreSQL. Blob Storage is accessed with {c('ManagedIdentityCredential')}; storage account "
          "keys are disabled. The deployed health endpoint confirms everything works end to end:"),
        code('GET /api/health -> HTTP 200 {"status":"ok","checks":{"keyVaultSecretResolved":true,"database":true,'
             '"blobStorage":true}}'),
        fig(2, f"Screenshot — Azure Portal, Key Vault {c('kv-molyslog-55kho')} → Secrets. Only the secret "
               f"<b>name</b> {c('db-admin-password')} is shown; the value was never opened."),
        fig(3, "Screenshot — Key Vault → Access control (IAM) → Role assignments (cropped to the Key Vault roles): "
               "administrator = <b>Key Vault Secrets Officer</b>; Function App managed identity = <b>Key Vault "
               "Secrets User</b>, both scoped to this vault only."),
        fig(4, f"Screenshot — {c('infra/main.tf')} on GitHub: the Function App setting {c('DB_PASSWORD')} is a Key "
               "Vault reference (line 231) and the app identity gets Key Vault Secrets User (lines 244–249). Line "
               f"219 also shows the CORS origins: the deployed frontend and {c('http://localhost:5173')}."),
        fig(5, f"Screenshot — {c('api/src/health.js')} on GitHub: the code reads {c('env.DB_PASSWORD')} (resolved "
               f"from Key Vault by the platform) and uses {c('ManagedIdentityCredential')} for Blob Storage; no "
               "credential in code."),
    ]

    # ---- C
    s += [
        p("C. Credential rotation", H2),
        p("No credential was ever exposed in the repository or its history (§A), so Part C does not require a "
          "rotation. To demonstrate the procedure, the team performed a <b>controlled rotation demonstration</b> of "
          "the PostgreSQL admin password. This was not a response to a real leak."),
        p(f"Method ({c('scripts/rotate-db-password.sh')}): the deployed Function App acts as the database client, "
          "so no password leaves Azure. (1) health OK; (2) the server password is rotated while the app still holds "
          "the old value → every connection with the old password is rejected; (3) the new value is stored in Key "
          "Vault and the Key Vault reference is forced to re-resolve → health OK. The new password was generated in "
          "shell memory and never displayed or written to disk."),
        code("""
[2026-11-20T07:33:20Z] 1) Before rotation:
{"status":"ok","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":true,"blobStorage":true}} (HTTP 200)
[2026-11-20T07:33:31Z] 2) Rotating the server admin password (Key Vault still holds the old value)
[2026-11-20T07:44:51Z]    App now authenticates with the OLD password (expected: database=false):
{"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
{"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T07:45:21Z] 3) Storing the new value in Key Vault and restarting the app
[2026-11-20T07:51:06Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T07:56:50Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T08:02:31Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T08:03:05Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T08:06:05Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T08:11:50Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[2026-11-20T08:27:28Z]    {"status":"degraded","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":false,"blobStorage":true}} (HTTP 503)
[annotation] 3b) Restart alone kept the cached Key Vault value; forcing re-resolution with a config change (temporary marker setting added, then removed). (Original log line was partially overwritten when the polling loop was stopped; raw log kept separately.)
[2026-11-20T08:27:53Z]    marker added and removed
[2026-11-20T08:33:38Z]    {"status":"ok","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":true,"blobStorage":true}} (HTTP 200)
"""),
        p(f"Application Insights confirms the old credential was rejected by PostgreSQL with SQLSTATE {c('28P01')} "
          "(invalid_password) and that the new credential works:"),
        code("""
# App Insights during rotation demo (UTC): itemType | detail | count | firstSeen | lastSeen
request | GET /api/health -> 200 | 2 | 2026-11-20T07:33:32.6285793Z | 2026-11-20T08:33:38.1379673Z
request | GET /api/health -> 503 | 9 | 2026-11-20T07:44:57.2550041Z | 2026-11-20T08:27:26.0715151Z
trace | health check 'database' failed: 28P01 | 9 | 2026-11-20T07:44:59.9548185Z | 2026-11-20T08:27:28.7244058Z
"""),
        p("Notes: (a) a temporary single-IP (/32) firewall rule was opened for a direct psql test, but the local "
          "network reset TLS on port 5432, so the app-as-client method was used; the rule was deleted (only "
          "AllowAzureServices remains). (b) Restarting the app alone kept serving the cached Key Vault value; a "
          "configuration change forces re-resolution, so the script adds and removes a marker setting. (c) Terraform "
          "shows no drift after rotation."),
        code("""
# PostgreSQL
Name                 Location          Sku            Version    State    PublicAccess
-------------------  ----------------  -------------  ---------  -------  --------------
psql-molyslog-55kho  North Central US  Standard_B1ms  16         Ready    Enabled
# Firewall rules
Name                Start    End
------------------  -------  -------
AllowAzureServices  0.0.0.0  0.0.0.0
"""),
        fig(6, "Screenshot — Azure Portal, Application Insights → Logs (KQL, rotation window). After the server "
               "password was rotated, every request with the old credential failed: GET /api/health → HTTP 503 and "
               + c("health check 'database' failed: 28P01") + " (PostgreSQL invalid_password)."),
        fig(7, "Screenshot — same query scrolled to the end (rows 3–20 of 20): the last row, 08:33:38 UTC, is HTTP "
               "200 after Key Vault was updated and the reference re-resolved (new credential works)."),
    ]

    # ---- D
    s += [
        p("D. Passwordless GitHub Actions (OIDC)", H2),
        p(f"A user-assigned managed identity {c('id-github-actions')} has Contributor only on {c('rg-molyslog')} "
          "(plus Storage Blob Data Contributor on the project storage account to upload the frontend). Its federated "
          f"credential trusts only the {c('main')} branch of this repository. GitHub stores only "
          f"{c('AZURE_CLIENT_ID')}, {c('AZURE_TENANT_ID')}, {c('AZURE_SUBSCRIPTION_ID')} — no password. The "
          f"repository never had an {c('AZURE_CREDENTIALS')} secret or service-principal secret, so there was "
          "nothing to delete."),
        code("""
# GitHub OIDC identity
Name
-----------------
id-github-actions
# Federated credentials
Name         Issuer                                       Audiences
-----------  -------------------------------------------  --------------------------
github-main  https://token.actions.githubusercontent.com  api://AzureADTokenExchange
Subject: repo:Luisvvargas@130583049/molys-log@1464980155:ref:refs/heads/main
# GitHub repository secrets (names only)
AZURE_CLIENT_ID  2026-11-20T04:33:12Z
AZURE_SUBSCRIPTION_ID  2026-11-20T04:33:14Z
AZURE_TENANT_ID  2026-11-20T04:33:13Z
# Recent workflow runs (createdAt workflow branch event conclusion url)
2026-11-20T07:17:36Z deploy test-oidc workflow_dispatch failure https://github.com/Luisvvargas/molys-log/actions/runs/44693891488
2026-11-20T05:40:55Z deploy main push success https://github.com/Luisvvargas/molys-log/actions/runs/44682632588
2026-11-20T05:40:55Z ci main push success https://github.com/Luisvvargas/molys-log/actions/runs/44682632578
2026-11-20T05:11:20Z deploy main push failure https://github.com/Luisvvargas/molys-log/actions/runs/44679341140
2026-11-20T05:11:20Z ci main push success https://github.com/Luisvvargas/molys-log/actions/runs/44679341085
2026-11-20T04:57:35Z ci main push success https://github.com/Luisvvargas/molys-log/actions/runs/44677818183
2026-11-20T04:57:35Z deploy main push failure https://github.com/Luisvvargas/molys-log/actions/runs/44677818168
2026-11-20T04:42:07Z deploy main push failure https://github.com/Luisvvargas/molys-log/actions/runs/44676155929
2026-11-20T04:42:07Z ci main push success https://github.com/Luisvvargas/molys-log/actions/runs/44676155901
2026-11-20T04:39:13Z deploy main push failure https://github.com/Luisvvargas/molys-log/actions/runs/44675845643
2026-11-20T04:39:13Z ci main push success https://github.com/Luisvvargas/molys-log/actions/runs/44675845630
"""),
        p("Note: this repository's tokens use GitHub's newer subject format with immutable owner/repo IDs "
          f"({c('repo:Luisvvargas@130583049/molys-log@1464980155:ref:refs/heads/main')}). The first run failed with "
          "AADSTS700213 until the federated subject was set to that exact value (still restricted to "
          f"{c('main')})."),
        p(f"<b>Successful run on main</b> (OIDC login, deploy, end-to-end verification):"),
        code("""
# Run 44682632588  https://github.com/Luisvvargas/molys-log/actions/runs/44682632588
branch=main event=push conclusion=success created=2026-11-20T05:40:55Z
Azure login (OIDC, no stored password)  2026-11-20T05:41:06.6977364Z  issuer - https://token.actions.githubusercontent.com
Azure login (OIDC, no stored password)  2026-11-20T05:41:06.6977906Z  subject claim - repo:Luisvvargas@130583049/molys-log@1464980155:ref:refs/heads/main
Azure login (OIDC, no stored password)  2026-11-20T05:41:06.6978410Z  audience - api://AzureADTokenExchange
Run ./scripts/deploy.sh  2026-11-20T05:41:18.8257460Z ==> Packaging API
Run ./scripts/deploy.sh  2026-11-20T05:41:23.0675561Z ==> Deploying API to func-molyslog-55kho
Run ./scripts/deploy.sh  2026-11-20T05:42:48.5028299Z ==> Building frontend
Run ./scripts/deploy.sh  2026-11-20T05:42:50.4301421Z ==> Deploying frontend to Storage static website (stmolyslog55kho/$web) via Entra ID
Run ./scripts/deploy.sh  2026-11-20T05:42:51.4366443Z ==> Done. Run scripts/verify.sh to check connectivity.
Run ./scripts/verify.sh  2026-11-20T05:42:55.7838086Z Frontend host: Storage static website (fallback; SWA blocked by subscription policy)
Run ./scripts/verify.sh  2026-11-20T05:42:55.9037642Z Frontend: https://stmolyslog55kho.z22.web.core.windows.net -> HTTP 200
Run ./scripts/verify.sh  2026-11-20T05:42:56.5346846Z API health: HTTP 200 {"status":"ok","service":"molys-log-api","checks":{"keyVaultSecretResolved":true,"database":true,"blobStorage":true}}
Run ./scripts/verify.sh  2026-11-20T05:42:56.6430676Z Access-Control-Allow-Origin: https://stmolyslog55kho.z22.web.core.windows.net
Run ./scripts/verify.sh  2026-11-20T05:42:56.6431639Z VERIFY OK
Azure login (OIDC, no stored password)  2026-11-20T05:41:08.6697265Z Azure CLI login succeeds by using OIDC.
"""),
        p(f"<b>CORS:</b> the preflight above is sent from the deployed frontend origin, which is allowed. The Function "
          f"App CORS list ({c('infra/main.tf')}) also allows {c('http://localhost:5173')}, the local Vite development "
          "server, so CORS is not restricted to the deployed frontend alone."),
        p(f"<b>Negative test</b> from branch {c('test-oidc')} (must fail at login):"),
        code("""
# Run 44693891488  https://github.com/Luisvvargas/molys-log/actions/runs/44693891488
branch=test-oidc event=workflow_dispatch conclusion=failure created=2026-11-20T07:17:36Z
Azure login (OIDC, no stored password)  2026-11-20T07:17:46.7941373Z  issuer - https://token.actions.githubusercontent.com
Azure login (OIDC, no stored password)  2026-11-20T07:17:46.7942479Z  subject claim - repo:Luisvvargas@130583049/molys-log@1464980155:ref:refs/heads/test-oidc
Azure login (OIDC, no stored password)  2026-11-20T07:17:46.7943503Z  audience - api://AzureADTokenExchange
Azure login (OIDC, no stored password)  2026-11-20T07:17:48.0218748Z ##[error]AADSTS700213: No matching federated identity record found for presented assertion subject 'repo:Luisvvargas@130583049/molys-log@1464980155:ref:refs/heads/test-oidc'. Check your federated identity credential Subject, Audience and Issuer against the prese
Azure login (OIDC, no stored password)  2026-11-20T07:17:48.1075968Z ##[error]Login failed with Error: The process '/usr/bin/az' failed with exit code 1. Double check if the 'auth-type' is correct. Refer to https://github.com/Azure/login#readme for more information.
"""),
        p(f"Workflow excerpt ({c('.github/workflows/deploy.yml')}):"),
        code("""
permissions:
  id-token: write   # required to request the OIDC token
  contents: read
...
      - uses: azure/login@v2
        with:
          client-id: ${{ secrets.AZURE_CLIENT_ID }}
          tenant-id: ${{ secrets.AZURE_TENANT_ID }}
          subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}
      - run: ./scripts/deploy.sh
      - run: ./scripts/verify.sh
"""),
        fig(8, f"Screenshot — GitHub Actions <i>deploy</i> run on {c('main')} (run 44682632588): all steps "
               "succeeded."),
        fig(9, "Screenshot — step <i>Azure login (OIDC, no stored password)</i>: federated token for "
               f"…{c(':ref:refs/heads/main')}, “Azure CLI login succeeds by using OIDC.”"),
        fig(10, "Screenshot — step <i>verify.sh</i> of the same run: frontend HTTP 200, API health "
                "{keyVaultSecretResolved:true, database:true, blobStorage:true}, CORS preflight from the deployed "
                f"frontend origin accepted, VERIFY OK. (Configured CORS origins: the deployed frontend and "
                f"{c('http://localhost:5173')} for local development.)"),
        fig(11, f"Screenshot — negative test: <i>deploy</i> run from branch {c('test-oidc')} (run 44693891488). "
                "Login fails with AADSTS700213: No matching federated identity record for subject "
                f"…{c(':ref:refs/heads/test-oidc')}."),
    ]

    # ---- E
    s += [
        p("E. Report questions", H2),
        p("1. Why does the app use Key Vault Secrets User while the administrator uses Key Vault Secrets Officer?", H3),
        p("Least privilege means each identity gets only the permissions its job requires. The application only "
          "needs to <i>read</i> the database password at runtime, so its managed identity has <b>Key Vault Secrets "
          "User</b> (get/list secret values) — it cannot create, change, delete or purge secrets. The administrator "
          "must <i>manage</i> secrets (create, rotate, delete, as in §C), so the admin account has <b>Key Vault "
          "Secrets Officer</b>. Neither role grants control of the vault itself or of RBAC. If the app were "
          "compromised, the attacker could read the secret it already uses but could not overwrite it, plant a new "
          "value, or destroy it, which limits the blast radius and keeps rotation under administrator control. Scope "
          "is also minimal: both roles are assigned on this single vault, not on the subscription."),
        p("2. What could an attacker do after stealing AZURE_CLIENT_ID, AZURE_TENANT_ID and AZURE_SUBSCRIPTION_ID, "
          "compared with the old AZURE_CREDENTIALS?", H3),
        p("Practically nothing. The three values are identifiers, not secrets: they say <i>which</i> identity, "
          "directory and subscription to use, but prove nothing. To obtain an Azure token with OIDC, the caller must "
          "present a token signed by GitHub whose issuer, audience and subject match the federated credential — i.e. "
          f"a workflow running in {c('Luisvvargas/molys-log')} on {c('main')}. Our negative test shows that even our "
          "own repository is refused from another branch (AADSTS700213). GitHub's tokens are short-lived (minutes) "
          "and issued per job, so there is nothing long-lived to steal. At most, an attacker learns names useful for "
          "reconnaissance or phishing."),
        p(f"<b>AZURE_CREDENTIALS</b> contains a service principal's {c('clientSecret')}, a long-lived bearer "
          "credential that works from any machine on the internet until it expires (often 1–2 years) or is revoked. "
          "Whoever steals it gets every permission of that principal (frequently Contributor on a subscription): "
          "reading app settings and connection strings, creating expensive resources, deleting data or "
          "infrastructure, and persisting by creating new credentials, without any link to the repository or "
          "branch. Detecting misuse is harder and the fix requires an urgent secret reset. OIDC removes that stored "
          "secret entirely, and the remaining permissions are scoped to one resource group."),
    ]

    # ---- F
    s += [
        p("F. Deviations, limitations and honest notes", H2),
        table([
            ["Item", "Detail"],
            ["Screenshots",
             "Figures 1–11 are real screenshots taken on 2026-11-20 from the live GitHub repository and Azure Portal "
             "in an interactive session signed in as the team (no edited or recreated images), reproduced unchanged "
             "from the first version of this report. Several are cropped to the relevant area (log pane, table, "
             "results grid, code); the portal header (account menu) is excluded and the IAM figure omits unrelated "
             "subscription-level roles. Figure 12 is an Azure CLI capture taken by Luis on 2026-11-29, cropped to "
             "the command and its output so the subscription and tenant IDs are not shown. Public run URLs: "
             f"{OIDC_SUCCESS_RUN} (success), {OIDC_NEGATIVE_RUN} (negative)."],
            ["Rotation", "Controlled demonstration; no real credential was leaked."],
            ["Frontend hosting (Second Draft)",
             "The course requires Azure Static Web Apps (SWA). The Terraform keeps the SWA option "
             "(" + c('frontend_hosting = "swa"') + "), but it was never applied for Moly's Log. The deployment "
             "subscription enforces the Azure Policy <b>Allowed resource deployment regions</b> with northcentralus, "
             "mexicocentral, brazilsouth, westus and canadacentral (Figure 12). SWA is offered only in westus2, "
             "centralus, eastus2, westeurope and eastasia, so none of the allowed regions can host it. The team's "
             "other subscription allows centralus but has no credit left, so it is not used. The same React "
             "build is deployed to a Storage static website instead: a <b>workaround</b>, documented as a deviation, "
             "<b>not SWA compliance</b>. No policy exemption was requested or created. Because the SWA option was "
             "never applied, this project has no RequestDisallowedByPolicy error of its own; the evidence is the "
             "policy assignment itself."],
            ["CORS",
             f"The Function App allows two origins: the deployed frontend (Storage static website) and "
             f"{c('http://localhost:5173')} for local development with Vite. {c('verify.sh')} tests the preflight "
             "from the deployed frontend only."],
            ["PostgreSQL region",
             "B1ms returned SkuNotAvailable in westus for this subscription; the server runs in northcentralus."],
            ["Database network",
             "Public access with the 'Allow Azure services' rule (0.0.0.0) because Flex Consumption outbound IPs are "
             "dynamic; this admits any Azure-hosted client that knows a valid password. Private networking was out of "
             "scope/cost for this lab."],
            ["History scope",
             f"The repository was created during this assignment. The final CI scan covered its entire history: "
             f"{a.commit_count} commits, no leaks (run {run_id})."],
        ], [0.22, 0.78]),
        Spacer(1, 10),
        p("Regional policy evidence (Azure CLI output, also shown in Figure 12):"),
        code("""
Name                                 Regions
-----------------------------------  ---------------------------------------------------------
Allowed resource deployment regions  northcentralus, mexicocentral, brazilsouth, westus, canadacentral
"""),
        figure(a.policy_evidence, 12,
               "Screenshot — Azure CLI on the deployment subscription (Luis, 2026-11-29): the policy assignment "
               "<b>Allowed resource deployment regions</b> allows northcentralus, mexicocentral, brazilsouth, westus "
               "and canadacentral; none is an Azure Static Web Apps region. Cropped to the command and its output; "
               "subscription and tenant IDs are not shown."),
    ]
    return s


# ---------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--commit-count", type=int, required=True,
                    help="commits scanned by the final ci run on main (read it from that run's Gitleaks step)")
    ap.add_argument("--ci-run-url", required=True, help=f"final ci run URL, {REPO_URL}/actions/runs/<id>")
    ap.add_argument("--final-commit", help="short SHA of main at the final ci run (optional)")
    ap.add_argument("--policy-evidence", type=Path,
                    default=ROOT / "security/evidence/screenshots/policy-allowed-regions.png",
                    help="cropped screenshot of the 'Allowed resource deployment regions' policy (no IDs)")
    ap.add_argument("--screenshots-dir", type=Path, default=ROOT / "security/evidence/screenshots")
    ap.add_argument("--output", type=Path, default=ROOT / "security/Cloud-Security-Lab-Report-Molys-Log.pdf")
    ap.add_argument("--date", default=dt.date.today().isoformat(), help="report date (default: today)")
    ap.add_argument("--draft", action="store_true", help="mark every page 'DRAFT — not for submission'")
    a = ap.parse_args()

    if a.commit_count < 1:
        ap.error("--commit-count must be a positive integer")
    if not RUN_URL_RE.match(a.ci_run_url):
        ap.error(f"--ci-run-url must look like {REPO_URL}/actions/runs/<id>")
    if a.final_commit and not re.fullmatch(r"[0-9a-f]{7,40}", a.final_commit):
        ap.error("--final-commit must be a hex commit SHA")

    a.output.parent.mkdir(parents=True, exist_ok=True)

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(GREY)
        canvas.drawString(0.8 * inch, 0.5 * inch, "Moly's Log — Cloud Security Lab report")
        canvas.drawRightString(letter[0] - 0.8 * inch, 0.5 * inch, f"Page {doc.page}")
        if a.draft:
            canvas.setFont("Helvetica-Bold", 8)
            canvas.setFillColor(colors.HexColor("#B00020"))
            canvas.drawCentredString(letter[0] / 2, 0.5 * inch, "DRAFT — not for submission")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        str(a.output), pagesize=letter,
        leftMargin=0.8 * inch, rightMargin=0.8 * inch, topMargin=0.75 * inch, bottomMargin=0.85 * inch,
        title="Cloud Security Lab — Moly's Log", author="Luis Vargas, Jorge Octavio",
        subject="CETYS Cloud Computing — Cloud Security Lab",
    )
    doc.build(glue_intros(build_story(a, a.screenshots_dir)), onFirstPage=footer, onLaterPages=footer)
    print(f"Wrote {a.output}")


if __name__ == "__main__":
    main()
