# vcba-tools

Tools to help the VCBA (Victory Christian Baptist Academy) tech and worship team manage Sunday services through Planning Center Online (PCO) and ProPresenter 7.

---

## 📁 Project Structure

```
vcba-tools/
├── index.html              — Main landing page / service playbook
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
Automatically checks Planning Center Online so Sunday service content is submitted on time. Sends Discord and email to the Service Coordinator, Technical Proclaim, and Communications members scheduled on that plan.

**Check schedule (America/Los_Angeles, PST and PDT):**

| When | What it sends |
|---|---|
| Friday 8:00pm | Full status — verses + songs |
| Saturday 2:00pm | Final sweep — verses, songs, announcements, sermon notes/slides |
| Once, during those same windows | All-clear when every required item is filled |

GitHub schedules in UTC and often starts a job late. The workflow runs several times around each slot. The script uses Pacific time, sends each slot once, and still sends the Friday or Saturday message if a run starts later that evening (through 6:00am Saturday for Friday, and through 10:00pm Saturday for the final sweep).

**Required GitHub Secrets:**
- `PCO_APP_ID` — Planning Center API App ID
- `PCO_SECRET` — Planning Center API Secret
- `DISCORD_WEBHOOK` — Discord channel webhook URL
- `GMAIL_APP_PASSWORD` — Gmail app password for `victorywebteam@gmail.com`

### Safe test

Test mode reads a separate Planning Center service type, skips the clock and the "already sent" record, and never emails the people on the plan. Messages are prefixed with `[TEST]`. Discord goes only to `DISCORD_WEBHOOK_TEST`. Email goes only to `TEST_EMAIL`. If either of those is missing, that channel is printed in the Actions log and nothing is sent there.

Add these under **Settings → Secrets and variables → Actions** before running a test:

| Name | Kind | Value |
|---|---|---|
| `PCO_TEST_SERVICE_TYPE_ID` | Variable or secret | `1846029` (service type "ZZ Test - Chat") |
| `DISCORD_WEBHOOK_TEST` | Secret | Webhook for a test Discord channel |
| `TEST_EMAIL` | Variable or secret | Mailbox that should receive the test |

The test service needs an upcoming plan. The plan dated 2026-11-29 is the one this was set up against. A full plan also sends the all-clear message in the same run, prefixed with `[TEST]`, because test mode does not record that it already sent.

Run it: **Actions → VCBA PCO Sunday Readiness Checker → Run workflow**. Set **test mode** on, and set **test time** to `fri20` (Friday 8pm message) or `sat14` (Saturday 2pm message). Leave test mode off to run the normal Pacific-time check, which does nothing outside those windows.

---

### 🔍 PCO Plan Inspector (`pco-inspector.js`)
A manual tool to inspect any PCO plan and see all its items in detail. Useful for troubleshooting or reviewing a specific Sunday's plan.

**How to run:**
Go to **Actions** → **VCBA PCO Item Inspector** → **Run workflow** → enter a Plan ID. Leaving it blank inspects two old plans (April 26 and May 31, 2026) hardcoded in `pco-inspector.js`. The inspector does not send notifications.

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

1. Add the required secrets under **Settings → Secrets and variables → Actions**
2. The PCO checker will run automatically on schedule
3. The PCO inspector can be triggered manually under **Actions**
