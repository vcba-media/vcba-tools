# vcba-tools

Tools to help the VCBA (Victory Christian Baptist Academy) tech and worship team manage Sunday services through Planning Center Online (PCO) and ProPresenter 7.

The Sunday readiness checker is explained for volunteers in [How it works](docs/HOW-IT-WORKS.md).

---

## 📁 Project Structure

```
vcba-tools/
├── index.html              — Main landing page / service playbook
├── docs/
│   └── HOW-IT-WORKS.md     — Volunteer guide to the Sunday checker
├── pco-tools/
│   ├── pco-checker.js      — Automated Sunday readiness checker
│   ├── pco-inspector.js    — Manual PCO plan inspector
│   └── workflow.html       — Visual workflow reference guide
├── pp7-guide/
│   └── index.html          — ProPresenter 7 how-to guide
├── pp7-looks/
│   └── index.html          — PP7 looks and styling reference
└── .github/workflows/
    ├── pco-checker.yml     — Scheduled automation for readiness checks
    └── pco-inspector.yml   — Manual trigger for plan inspection
```

---

## 🔧 Tools

### 📋 PCO Sunday Readiness Checker (`pco-checker.js`)
Automatically checks Planning Center Online so Sunday service content is submitted on time. Production runs read **Victory San Jose Service** every week, and also **Victory San Francisco Service** when that campus has a plan for this week's service. Sends Discord and email to the Service Coordinator, Technical Proclaim, and Communications members scheduled on that plan. Each note names the location. When it runs, who receives a test, and how to change it safely are in [How it works](docs/HOW-IT-WORKS.md).

**Check schedule (America/Los_Angeles, PST and PDT):**

| When | What it sends |
|---|---|
| Friday 8:00pm | Full status — verses + songs, once. Skipped if the all-clear for that plan already went out. |
| Saturday 2:00pm | Final sweep — verses, songs, announcements, sermon notes/slides, once. Skipped after the all-clear. |
| Monday 12:00am through Sunday 8:59am, outside those two windows | Poll. Sends the all-clear once if everything required is already filled. Otherwise sends nothing. |
| Sunday 9:00am through midnight | No check |
| December 25 through December 31, and San Jose has no upcoming plan | Quiet skip for San Jose. A plan added in that window is still checked. |
| San Francisco has no plan for this week's service | Quiet skip for San Francisco. No failure and no alert. |

cron-job.org fires the on-time runs (Friday 8:01pm, Saturday 2:01pm, and hourly at :05). GitHub's own timers are a backup. The script uses Pacific time, sends each reminder once, and still sends the Friday or Saturday message if a backup run starts later that evening (through 6:00am Saturday for Friday, and through 10:00pm Saturday for the final sweep). Setup for the outside timer is in [How it works](docs/HOW-IT-WORKS.md).

Scheduled runs use the **production** environment. A manual run with test mode on uses the **test** environment. If a name is not set on that environment yet, GitHub uses the repository secret or variable with the same name.

**Production environment**

- `PCO_APP_ID` — Planning Center API App ID
- `PCO_SECRET` — Planning Center API Secret
- `DISCORD_WEBHOOK` — live Discord channel webhook URL
- `GMAIL_APP_PASSWORD` — Gmail app password for `victorywebteam@gmail.com`

**Test environment**

- `PCO_APP_ID` and `PCO_SECRET` — same Planning Center app as production
- `GMAIL_APP_PASSWORD` — same mailbox; without it the test email is not sent
- `PCO_TEST_SERVICE_TYPE_ID` — `1846029` (service type "ZZ Test - Chat"). Secret or variable.
- `TEST_EMAIL` — mailbox that should receive the test. Secret or variable.
- `DISCORD_WEBHOOK_TEST` — leave this unset. Test mode prints the Discord note in the Actions log and does not post it.

Do not put the live `DISCORD_WEBHOOK` on the test environment. Test mode does not send to it.

### Safe test

Test mode reads the test service type **ZZ Test - Chat**, skips the clock and the "already sent" record, and never emails the people on the plan. Messages are prefixed with `[TEST]`. Email goes only to `TEST_EMAIL`. Discord is printed in the Actions log because `DISCORD_WEBHOOK_TEST` is left unset. If `TEST_EMAIL` is missing, the email is printed in the log and not sent.

The test service needs an upcoming plan. The plan dated 2026-11-29 is the one this was set up against. A full plan also sends the all-clear message in the same run, prefixed with `[TEST]`, because test mode does not record that it already sent.

How volunteers run it is under **Making changes** below. Leave test mode off only for a real check from `main`. Outside the Friday and Saturday windows that run sends nothing.

---

### 🔍 PCO Plan Inspector (`pco-inspector.js`)
A manual tool to inspect any PCO plan and see all its items in detail. Useful for troubleshooting or reviewing a specific Sunday's plan. It reads the same live service type as the checker, **Victory San Jose Service**.

**How to run:**
Go to **Actions** → **VCBA PCO Item Inspector** → **Run workflow** → enter a Plan ID. It uses the production environment and does not send notifications. Leaving the plan id blank inspects two old plans (April 26 and May 31, 2026) hardcoded in `pco-inspector.js`.

---

### 🖥️ ProPresenter 7 Guide (`pp7-guide/`)
Step-by-step video guides for common PP7 tasks including:
- Setting up remote access
- Syncing with Google Drive
- Creating sermon series themes
- Building the Sunday playlist
- Adding Bible verses and song lyrics
- Setting up macros and actions

---

### 🎨 PP7 Looks (`pp7-looks/`)
Visual reference for PP7 looks and slide styling used in services.

---

### 📖 Workflow Guide (`pco-tools/workflow.html`)
A visual reference guide for the full Sunday service workflow from content submission to ProPresenter build.

---

## 🚀 GitHub Pages

This repo is hosted via GitHub Pages. Visit the live site to access all tools from any device.

---

## 🔑 Setup

1. Create Actions environments named `test` and `production`. Which values go where, and where to copy them from, is in [How it works](docs/HOW-IT-WORKS.md).
2. Add the secrets listed above to each environment. Repository secrets with the same names keep working until the environment copies exist.
3. The PCO checker runs on its own on `main`. The PCO inspector is manual under **Actions** and uses the production environment.

---

## Making changes

`main` is what sends the Friday and Saturday notifications. Edit on `dev`, prove it in test mode, then open a pull request into `main`. Do not push commits straight to `main`. The step-by-step, including the test-mode checkbox and how to line `dev` up with `main` afterward, is in [How it works](docs/HOW-IT-WORKS.md).

1. Check out `dev`, update it, and make the change. Push to `dev`.
2. On GitHub, open **Actions → VCBA PCO Sunday Readiness Checker → Run workflow**.
3. Choose the branch **dev**. Turn **test mode** on. Set **test time** to `fri20` (Friday message), `sat14` (Saturday message), or `poll` (all-clear only). Start the run.
4. Check the `TEST_EMAIL` inbox and the Actions log. The message starts with `[TEST]`. Test Discord is not posted; the log prints that note because `DISCORD_WEBHOOK_TEST` is left unset.
5. Open a pull request from **dev** into **main**.
6. Merge the pull request. That merge is how the change gets onto `main`.

Run the checker from `dev` with test mode on. Test mode off uses the production environment and can email the live team when the clock is inside a send window.
