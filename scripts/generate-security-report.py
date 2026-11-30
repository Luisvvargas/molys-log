#!/usr/bin/env python3
"""Generate the Cloud Security Lab report (PDF) for Moly's Log.

Rebuilds security/Cloud-Security-Lab-Report-Molys-Log.pdf from the screenshots in
security/evidence/screenshots/ (gitignored). Values that change with every commit
(final Gitleaks commit count and CI run) are required arguments with no defaults:
take them from the `ci` run on main after the last commit, and only after confirming
that run reported "no leaks found".

Layout: plain document style. One font (Helvetica) at 11 pt for all body text, tables
and captions; larger bold sizes only for titles. Black only; no code boxes or shaded
areas. Evidence is summarised in prose, with the 12 screenshots as figures.

Requirements: Python 3.10+, reportlab, pillow  (pip install reportlab pillow)

Example:
  python3 scripts/generate-security-report.py \\
      --commit-count 16 \\
      --ci-run-url https://github.com/Luisvvargas/molys-log/actions/runs/<run-id> \\
      --final-commit <short-sha>

This file holds no secrets, credentials, subscription/tenant IDs or Key Vault values.
The facts below come from the evidence of 2026-11-20 and the regional policy captured
on 2026-11-29; raw evidence files stay in security/evidence/ (gitignored).
"""
from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parent.parent
REPO_URL = "https://github.com/Luisvvargas/molys-log"
RUN_URL_RE = re.compile(r"^https://github\.com/Luisvvargas/molys-log/actions/runs/(\d+)$")

# Figure 1 shows this run (latest when the first version of the report was written).
FIG1_RUN, FIG1_COMMIT, FIG1_COUNT = "44714292576", "85d816e", 13
OIDC_SUCCESS_RUN = "44682632588"
OIDC_NEGATIVE_RUN = "44693891488"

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

# ---------------------------------------------------------------- styles (black only, one body size)
SIZE, LEAD = 11, 15
FONT, BOLD = "Helvetica", "Helvetica-Bold"
BLACK = colors.black
MARGIN = 1 * inch
FRAME_W = letter[0] - 2 * MARGIN

BODY = ParagraphStyle("body", fontName=FONT, fontSize=SIZE, leading=LEAD, textColor=BLACK, spaceAfter=8)
TITLE = ParagraphStyle("title", parent=BODY, fontName=BOLD, fontSize=18, leading=23, spaceAfter=6)
H1 = ParagraphStyle("h1", parent=BODY, fontName=BOLD, fontSize=14, leading=18, spaceBefore=12, spaceAfter=6)
H2 = ParagraphStyle("h2", parent=BODY, fontName=BOLD, fontSize=12, leading=16, spaceBefore=6, spaceAfter=4)
CELL = ParagraphStyle("cell", parent=BODY, spaceAfter=0)
BULLET = ParagraphStyle("bullet", parent=BODY, leftIndent=16, bulletIndent=4, bulletFontName=FONT,
                        bulletFontSize=SIZE, spaceAfter=4)
EVIDENCE = ParagraphStyle("evidence", parent=BODY, leftIndent=18)
CAPTION = ParagraphStyle("caption", parent=BODY, spaceBefore=4, spaceAfter=14)


def p(markup: str, style: ParagraphStyle = BODY) -> Paragraph:
    return Paragraph(markup, style)


def bullets(items: list[str]) -> list[Paragraph]:
    return [Paragraph(f"<bullet>&bull;</bullet>{t}", BULLET) for t in items]


def table(rows: list[list[str]], widths: list[float]) -> Table:
    data = [[p(f"<b>{c}</b>" if i == 0 else c, CELL) for c in row] for i, row in enumerate(rows)]
    t = Table(data, colWidths=[w * FRAME_W for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, BLACK),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    return t


def figure(path: Path, number: int, caption: str, max_h: float = 3.6 * inch) -> KeepTogether:
    if not path.is_file():
        sys.exit(f"Missing screenshot for Figure {number}: {path}")
    img = Image(str(path))
    scale = min(FRAME_W / img.imageWidth, max_h / img.imageHeight)
    img.drawWidth, img.drawHeight = img.imageWidth * scale, img.imageHeight * scale
    img.hAlign = "LEFT"
    return KeepTogether([img, p(f"<b>Figure {number}.</b> {caption}", CAPTION)])


def glue_headings(story: list) -> list:
    """Keep every heading on the same page as the flowable that follows it (flat groups)."""
    out: list = []
    pending: list = []
    for item in story:
        if isinstance(item, Paragraph) and item.style.name in ("h1", "h2"):
            pending.append(item)
            continue
        if pending:
            parts = list(item._content) if isinstance(item, KeepTogether) else [item]
            out.append(KeepTogether([*pending, *parts]))
            pending = []
        else:
            out.append(item)
    return out + pending


# ---------------------------------------------------------------- content
def build_story(a: argparse.Namespace, shots: Path) -> list:
    run_id = RUN_URL_RE.match(a.ci_run_url).group(1)
    final_ref = f", commit {escape(a.final_commit)}" if a.final_commit else ""
    fig = lambda n, cap, **kw: figure(shots / FIGURES[n], n, cap, **kw)  # noqa: E731
    s: list = []

    # ---- Title and introduction
    s += [
        p("Cloud Security Lab: Keeping Secrets Out of Our Code", TITLE),
        p("Moly's Log · Luis Vargas and Jorge Octavio", ParagraphStyle("meta", parent=BODY, spaceAfter=0)),
        p(f"CETYS Universidad, Cloud Computing · {escape(a.date)}", ParagraphStyle("meta2", parent=BODY, spaceAfter=0)),
        p(f"Repository: {REPO_URL}"),
        Spacer(1, 4),
        p("Moly's Log is a small web app for keeping a pet's medical history. For this lab we checked whether any "
          "secret had ever reached our repository, moved the one real secret we have (the database password) into "
          "Azure Key Vault, practised rotating it, and replaced stored deployment credentials with GitHub OIDC. "
          "Everything runs on Luis's Azure for Students subscription, in the resource group rg-molyslog."),
        p("We never printed or copied a secret value while doing this, and we left subscription and tenant IDs out "
          "of the report. Figures 1–11 are unedited screenshots we took on 20 November 2026 (some cropped to the "
          "relevant area); Figure 12 was captured on 29 November 2026."),
        table([
            ["Part", "What we did", "Result"],
            ["A", "Scanned the whole Git history with Gitleaks and reviewed it by hand", "No secrets found"],
            ["B", "Password in Key Vault (RBAC), read by the app's managed identity", "Working, least privilege"],
            ["C", "Rotated the database password in a controlled test", "Old password rejected, new one works"],
            ["D", "GitHub Actions signs in to Azure with OIDC, only from main", "Success on main, refused elsewhere"],
        ], [0.08, 0.6, 0.32]),
    ]

    # ---- A
    s += [
        p("Part A. Scanning the whole history", H1),
        p("We ran Gitleaks 8.30.1 against every commit, not just the latest files. The first scan was on our local "
          "copy before we published anything, and the second on a fresh clone of main from GitHub. Both came back "
          "empty. Our CI pipeline repeats the same full-history scan on every push. Figure 1 shows the run from "
          f"20 November (run {FIG1_RUN}), when the repository had {FIG1_COUNT} commits. The final scan, after "
          "the last commit of this assignment, reported:"),
        p(f"<b>{a.commit_count} commits scanned. No leaks found.</b> (CI run {run_id}{final_ref})", EVIDENCE),
        p(f"Link: {escape(a.ci_run_url)}", EVIDENCE),
        p("Because Gitleaks can miss things, we also searched the history by hand for files that should never be "
          "committed (.env, Terraform state and variable files, local settings) and grepped the infrastructure code "
          "and scripts for hard-coded passwords and keys. We found nothing. The database password is generated by "
          "Terraform as an ephemeral, write-only value, so it never appears in code, plan files or Terraform state."),
        p("Our inventory therefore has only one entry, and it was never in Git:"),
        table([
            ["Secret", "Where", "Still valid?", "What we did"],
            ["A storage account key inside a connection string that the Terraform provider added to the "
             "Function App settings", "Azure app settings, not the repository",
             "No: key-based access is disabled on the storage account",
             "Overrode the setting with an empty value; the app now uses its managed identity"],
        ], [0.32, 0.2, 0.2, 0.28]),
        Spacer(1, 8),
        p("The .gitignore file excludes .env files, Terraform state, variable and plan files, local settings, the "
          "security folder and scan reports. The .env.example file lists variable names only."),
        fig(1, f"GitHub Actions, ci workflow on main (run {FIG1_RUN}, commit {FIG1_COMMIT}), step Gitleaks "
               f"(full history): {FIG1_COUNT} commits scanned, no leaks found. This was the latest run when we "
               "first wrote the report; the final result is given above."),
    ]

    # ---- B
    s += [
        p("Part B. Secrets in Azure Key Vault", H1),
        p("Our Key Vault (kv-molyslog-55kho) uses Azure RBAC. It holds a single secret, db-admin-password, which "
          "is the PostgreSQL administrator password. It has three versions, all from 20 November: the first "
          "deployment, a re-sync after a failed apply, and the rotation test in Part C. Figure 2 shows that only "
          "the name is visible; we never opened the value."),
        p("Each identity has only the access it needs:"),
        table([
            ["Identity", "Role", "Scope"],
            ["Function App (system-assigned managed identity)", "Key Vault Secrets User", "The Key Vault"],
            ["Function App (system-assigned managed identity)", "Storage Blob Data Owner", "The storage account"],
            ["Administrator (Luis)", "Key Vault Secrets Officer", "The Key Vault"],
            ["Administrator (Luis)", "Storage Blob Data Contributor", "The storage account"],
            ["GitHub Actions identity (id-github-actions)", "Contributor", "The resource group"],
            ["GitHub Actions identity (id-github-actions)", "Storage Blob Data Contributor", "The storage account"],
        ], [0.45, 0.33, 0.22]),
        Spacer(1, 8),
        p("The app never sees the password in code or configuration. Its DB_PASSWORD setting is a Key Vault "
          "reference, which Azure resolves using the app's managed identity:"),
        p("DB_PASSWORD = @Microsoft.KeyVault(VaultName=kv-molyslog-55kho;SecretName=db-admin-password)", EVIDENCE),
        p("Azure reports the reference as Resolved. Terraform writes this setting (Figure 4), and api/src/health.js "
          "simply reads it from the environment to open a TLS connection to PostgreSQL (Figure 5). Blob Storage is "
          "reached with the same managed identity, because storage account keys are turned off. Our health "
          "endpoint confirms the whole chain works:"),
        p("GET /api/health returned HTTP 200 with keyVaultSecretResolved, database and blobStorage all true.", EVIDENCE),
        fig(2, "Azure Portal, Key Vault kv-molyslog-55kho, Secrets. Only the secret name db-admin-password is "
               "shown; the value was never opened."),
        fig(3, "Key Vault, Access control (IAM), cropped to the Key Vault roles: the administrator has Key Vault "
               "Secrets Officer and the Function App's managed identity has Key Vault Secrets User, both scoped to "
               "this vault only."),
        fig(4, "infra/main.tf on GitHub: DB_PASSWORD is a Key Vault reference (line 231) and the app identity gets "
               "Key Vault Secrets User (lines 244–249). Line 219 also shows the CORS origins: the deployed frontend "
               "and http://localhost:5173."),
        fig(5, "api/src/health.js on GitHub: the code reads env.DB_PASSWORD, which Azure fills in from Key Vault, "
               "and uses ManagedIdentityCredential for Blob Storage. There is no credential in the code."),
    ]

    # ---- C
    s += [
        p("Part C. Rotating the password", H1),
        p("Since nothing had leaked (Part A), Part C did not strictly require a rotation. We still wanted to prove "
          "that we could do one and that the old password stops working, so we ran a controlled test on the "
          "PostgreSQL admin password using scripts/rotate-db-password.sh. The deployed app acted as the database "
          "client, so no password ever left Azure. The new password only existed in shell memory; it was never "
          "displayed or saved."),
        *bullets([
            "07:33 UTC. Before rotating, the health check returned HTTP 200.",
            "07:33–07:44. We changed the password on the server while Key Vault still held the old one. From 07:44 "
            "every request failed with HTTP 503, because PostgreSQL rejected the old password with error 28P01 "
            "(invalid password). Application Insights logged nine of these failures (Figure 6).",
            "07:45. We stored the new password in Key Vault and restarted the app. The failures continued, because "
            "Azure keeps the resolved Key Vault value cached across restarts.",
            "08:27. We forced Azure to read the reference again by adding and then removing a temporary app "
            "setting.",
            "08:33. The health check returned HTTP 200 with the new password (Figure 7).",
        ]),
        p("Two more notes. We briefly opened a single-IP firewall rule to test with psql from our own machine, but the "
          "local network reset the connection, so we used the app instead and deleted the rule afterwards. After the test, "
          "Terraform showed no drift."),
        fig(6, "Application Insights, Logs (rotation window). After the server password changed, every request "
               "with the old credential failed: GET /api/health returned HTTP 503 and the trace shows health check "
               "'database' failed: 28P01."),
        fig(7, "The same query scrolled to the end. The last row, at 08:33:38 UTC, is HTTP 200: the new password "
               "works once Key Vault is updated and the reference is read again."),
    ]

    # ---- D
    s += [
        p("Part D. GitHub Actions without stored passwords (OIDC)", H1),
        p("Our pipeline signs in to Azure as a user-assigned managed identity, id-github-actions. It can only manage "
          "the rg-molyslog resource group and upload to the project's storage account. Its federated credential "
          "trusts tokens from the main branch of our repository only. GitHub stores three values for it, "
          "AZURE_CLIENT_ID, AZURE_TENANT_ID and AZURE_SUBSCRIPTION_ID, and none of them is a password. The repository "
          "never had an AZURE_CREDENTIALS secret, so there was nothing to delete."),
        p("One detail cost us a failed run: newer GitHub repositories send the token subject with fixed numeric IDs, "
          "repo:Luisvvargas@130583049/molys-log@1464980155:ref:refs/heads/main. Our first deployment failed at login "
          "with AADSTS700213 until we set the federated credential to exactly that value, still limited to main."),
        p(f"<b>Success from main</b> (run {OIDC_SUCCESS_RUN}, Figures 8–10). The workflow signed in with OIDC, "
          "deployed the API and the frontend, and verify.sh checked the result: the frontend returned HTTP 200, "
          "the health endpoint returned HTTP 200 with every check true, and the browser preflight from the deployed "
          "frontend was allowed. Note that CORS also allows http://localhost:5173, the local development server, so "
          "it is not limited to the deployed frontend alone."),
        p(f"<b>Refused from another branch</b> (run {OIDC_NEGATIVE_RUN}, Figure 11). We ran the same workflow from a "
          "test-oidc branch. Azure refused the login with AADSTS700213 (no matching federated identity), which is "
          "exactly what we wanted."),
        fig(8, f"GitHub Actions, deploy run on main (run {OIDC_SUCCESS_RUN}): all steps succeeded.",
            max_h=2.9 * inch),
        fig(9, "Step Azure login (OIDC, no stored password): the federated token is for ref refs/heads/main and "
               "the log ends with “Azure CLI login succeeds by using OIDC.”"),
        fig(10, "Step verify.sh of the same run: frontend HTTP 200, API health with every check true, CORS preflight "
                "from the deployed frontend accepted, VERIFY OK."),
        fig(11, f"Negative test: deploy run from branch test-oidc (run {OIDC_NEGATIVE_RUN}). Login fails with "
                "AADSTS700213, no matching federated identity record for subject ref refs/heads/test-oidc."),
    ]

    # ---- Questions
    s += [
        p("Report questions", H1),
        p("1. Why does the app use Key Vault Secrets User while the administrator uses Key Vault Secrets Officer?", H2),
        p("Because of least privilege. At runtime the app only needs to <i>read</i> the database password, so its "
          "identity can get and list secret values and nothing more: it cannot create, change, delete or purge "
          "secrets. The administrator has to <i>manage</i> secrets, for example during a rotation like the one in "
          "Part C, so the admin account gets Secrets Officer. Neither role controls the vault itself or its "
          "permissions. If someone took over the app, they could read the secret the app already uses, but they "
          "could not overwrite it, plant a fake value or destroy it. Both roles are scoped to this one vault, not "
          "to the subscription."),
        p("2. What could an attacker do after stealing AZURE_CLIENT_ID, AZURE_TENANT_ID and AZURE_SUBSCRIPTION_ID, "
          "compared with the old AZURE_CREDENTIALS?", H2),
        p("Almost nothing. The three values are identifiers, not secrets: they say <i>which</i> identity, directory "
          "and subscription to use, but they prove nothing. To get an Azure token with OIDC, the caller must present "
          "a token signed by GitHub whose issuer, audience and subject match our federated credential, which means "
          "a workflow running in Luisvvargas/molys-log on main. Our negative test shows that even our own repository "
          "is refused from another branch. GitHub's tokens also expire within minutes, so there is nothing "
          "long-lived to steal. At most, an attacker learns some names."),
        p("AZURE_CREDENTIALS is very different. It holds a service principal's client secret, a long-lived "
          "password that works from any computer until it expires or is revoked. Whoever steals it gets all of that "
          "principal's permissions, often Contributor on a whole subscription, with no link to a repository or "
          "branch: they can read connection strings, create expensive resources, delete data and add credentials "
          "to stay in. OIDC removes that stored secret completely."),
    ]

    # ---- Why Blob
    s += [
        p("Why the frontend runs on Blob Storage instead of Static Web Apps", H1),
        p("The course asks for Azure Static Web Apps, and our Terraform still includes that option. We could not "
          "deploy it, for two reasons that come down to our student subscriptions:"),
        *bullets([
            "Octavio's subscription has run out of credit, so everything is deployed on Luis's subscription.",
            "Luis's subscription has an Azure Policy, Allowed resource deployment regions, that only permits "
            "northcentralus, mexicocentral, brazilsouth, westus and canadacentral (Figure 12). Static Web Apps is "
            "only offered in westus2, centralus, eastus2, westeurope and eastasia, so none of the allowed regions "
            "can host it.",
        ]),
        p("We did not ask for a policy exemption. Instead, we serve the same React build from the static website "
          "feature of the storage account we already had. It costs practically nothing extra and keeps the same "
          "security: account keys stay disabled, only the website container is public, and uploads use Entra ID. "
          "We only lose Static Web Apps extras we did not use, such as its routing rules and preview environments. "
          "Switching back is one Terraform variable."),
        p("This is a documented workaround, <b>not</b> compliance with the Static Web Apps requirement. Since we "
          "never applied that option on this subscription, there is no RequestDisallowedByPolicy error of our own; "
          "the policy itself is the evidence."),
        figure(a.policy_evidence, 12,
               "Azure CLI on Luis's subscription (29 November 2026): the policy Allowed resource deployment "
               "regions allows northcentralus, mexicocentral, brazilsouth, westus and canadacentral. None of them "
               "is a Static Web Apps region. The image is cropped to the command and its output, so the "
               "subscription and tenant IDs are not shown.", max_h=2.0 * inch),
    ]

    # ---- Limitations
    s += [
        p("Limitations and honest notes", H1),
        *bullets([
            "The rotation in Part C was a controlled test; no real credential was ever leaked.",
            "The database accepts connections from any Azure service (firewall rule 0.0.0.0) because Flex Consumption "
            "functions have no fixed outbound IPs, so any Azure-hosted client with the password could connect. "
            "Private networking was beyond this lab's budget. The server runs in northcentralus because the B1ms size "
            "was not available in westus.",
        ]),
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
    ap.add_argument("--draft", action="store_true", help="mark every page 'DRAFT, not for submission'")
    a = ap.parse_args()

    if a.commit_count < 1:
        ap.error("--commit-count must be a positive integer")
    if not RUN_URL_RE.match(a.ci_run_url):
        ap.error(f"--ci-run-url must look like {REPO_URL}/actions/runs/<id>")
    if a.final_commit and not re.fullmatch(r"[0-9a-f]{7,40}", a.final_commit):
        ap.error("--final-commit must be a hex commit SHA")
    try:
        a.date = dt.date.fromisoformat(a.date).strftime("%-d %B %Y")
    except ValueError:
        ap.error("--date must be YYYY-MM-DD")

    a.output.parent.mkdir(parents=True, exist_ok=True)

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont(FONT, SIZE)
        canvas.setFillColor(BLACK)
        label = f"Page {doc.page}" + ("   ·   DRAFT, not for submission" if a.draft else "")
        canvas.drawCentredString(letter[0] / 2, 0.55 * inch, label)
        canvas.restoreState()

    doc = SimpleDocTemplate(
        str(a.output), pagesize=letter,
        leftMargin=MARGIN, rightMargin=MARGIN, topMargin=0.9 * inch, bottomMargin=0.95 * inch,
        title="Cloud Security Lab — Moly's Log", author="Luis Vargas, Jorge Octavio",
        subject="CETYS Cloud Computing — Cloud Security Lab",
    )
    doc.build(glue_headings(build_story(a, a.screenshots_dir)), onFirstPage=footer, onLaterPages=footer)
    print(f"Wrote {a.output}")


if __name__ == "__main__":
    main()
