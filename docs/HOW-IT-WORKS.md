# How the Sunday readiness checker works

This is the guide for the VCBA tech team. It explains the automatic Planning Center check that emails volunteers and posts in Discord before Sunday. You do not need to be a programmer to follow it.

The full story is below. Start with the one-page sheet.

---

## Quick reference

**What it does.** It looks at the next Sunday plan on **Victory San Jose Service**. When **Victory San Francisco Service** has a plan for this week's service, it checks that plan too. It emails the service coordinator, the Technical team Proclaim people, and the Communications members on that plan, and it posts the same note in Discord `#service-updates`. Each note names San Jose or San Francisco.

**Send policy, per Sunday plan.**

| Message | When | How many times |
|---|---|---|
| Friday status (verses and songs) | Friday 8:00pm Pacific, through Saturday 6:00am if the first try is late | Once. Skipped if the all-clear for this plan already went out. |
| Saturday final sweep | Saturday 2:00pm Pacific, through Saturday 10:00pm if the first try is late | Once. Skipped if the all-clear for this plan already went out. |
| All-clear (required items are filled) | Any poll from Monday 12:00am through Sunday 8:59am Pacific, and also during the Friday and Saturday windows | Once. After it sends, Friday and Saturday reminders for that plan are skipped. |
| Nothing | Sunday 9:00am through midnight Pacific | The checker does not even call Planning Center. |
| Nothing | December 25 through December 31 Pacific, when San Jose has no upcoming plan | San Jose finishes quietly. A plan added in that window is still checked. |
| Nothing | San Francisco has no plan for this week's service | San Francisco is skipped quietly. The run does not fail and does not send a San Francisco alert. |

A poll that finds missing items sends nothing. It does not post a "still waiting" note.

The on-time pings come from cron-job.org (Friday 8:01pm, Saturday 2:01pm, and hourly at :05). GitHub's own timers are only a backup. Each reminder still goes out once. A late try does not turn Friday into Saturday.

**Two rooms.**

| Room | Used for | Who gets the message |
|---|---|---|
| Production | The real Friday and Saturday runs | The volunteers on the live plan, and Discord `#service-updates` |
| Test | A practice run you start by hand | Only the test email. Discord is written in the log, not posted. |

**Practice run (do this before you change anything live).**

1. Edit on the `dev` branch. Do not push straight to `main`.
2. Actions → **VCBA PCO Sunday Readiness Checker** → **Run workflow**.
3. Branch: **dev**. Turn **test mode** on (the checkbox). Pick `fri20`, `sat14`, or `poll` (all-clear only).
4. Read the test email and the Actions log. The subject and the note start with `[TEST]`.
5. Open a pull request from `dev` into `main`, then merge it.

**If you forget the test mode checkbox,** the run uses the live room. Inside the Friday or Saturday window it can email the real team.

**Secrets live in GitHub environments**, not in the code. Production: Planning Center token **GitHub Checker 2**, Discord webhook **VCBA Bot** in `#service-updates`, Gmail app password **GitHub Checker 2** on `victorywebteam@gmail.com`. Test adds service type `1846029` and `TEST_EMAIL`. The test Discord webhook is left empty on purpose.

**Main is protected.** Changes reach `main` through a pull request. Admins can bypass that rule. Use the bypass only in an emergency.

**Retire old keys only after a real Sunday message has gone out** with the new environment secrets. Then revoke the Planning Center token named **GitHub Checker**, revoke the Gmail app password named **VCBA CHECKER**, and delete the old repository-level copies.

---

## 1. What the checker does, and when

The checker looks at the next upcoming plan on **Victory San Jose Service** in Planning Center. It finds that service type by its exact name. A missing San Jose plan is still a failure, except during the December 25–31 year-end break. It does not change the plan. It only reports what is filled in.

**San Francisco** is not weekly yet. Preview services are January 17, February 21, and March 14, 2027. Weekly services start April 18, 2027. The checker finds **Victory San Francisco Service** by that exact name. If that name is missing, the log warns and San Francisco is skipped; San Jose is still checked. If San Francisco has no plan for this coming Sunday, the log says so and San Francisco is skipped. If it does have a plan for this week's service, the same Friday, Saturday, and all-clear checks run, and the notes are labeled San Francisco. A problem on one campus does not hide a problem on the other.

**Friday 8:00pm Pacific** is the status check. It reports the Call to Worship verse, the Tithes and Offerings verse, the Benediction verse, and whether four songs are in. The note is titled like "VCBA Friday Status". If the all-clear for this same plan was already sent earlier in the week, this run stays quiet.

**Saturday 2:00pm Pacific** is the final sweep. It reports those same items, plus the announcement and the sermon notes or slides (the Word). A special announcement is optional and does not block the all-clear. The note is titled like "VCBA Saturday Final Check" and the body says **FINAL SWEEP**. It also stays quiet when the all-clear for this plan was already sent.

**All-clear** goes out once, as soon as the required items are filled, from Monday morning through Sunday 8:59am Pacific. It tells the service coordinator that the order of service is ready for the tech team to build. After that one note, the Friday and Saturday reminders for that plan are not sent. A plan that is not ready produces no message at all. The log says the items are not filled yet.

**Polls** are the checks between the two reminders: Monday through Friday before 8:00pm, Saturday morning until 2:00pm, and Saturday 10:00pm through Sunday 8:59am. A poll only looks for the all-clear. **Sunday 9:00am through midnight** the checker does not run a real check. That keeps it from treating the following Sunday as if it were this week, and it keeps the job short.

**Year-end break.** The last service of the year is always December 24, even when that date is not a Sunday. From December 25 through December 31 Pacific, if Planning Center has no upcoming plan, the run finishes quietly and sends nothing. December 24 still expects a plan. January 1 onward expects the next year's plans again. If someone adds a plan during that break, the checker treats it like any other upcoming plan.

### What starts the checker

cron-job.org is the clock that is supposed to hit on time. It calls GitHub with no extra options, which is the same as a normal production run: Pacific time decides Friday, Saturday, or poll, and the "already sent" memory stops repeats.

GitHub's own timers are the backup if cron-job.org is down. They are fewer than before: a handful of tries across each reminder window, plus a poll about every three hours. The first try that lands inside the window sends. Later tries see "already sent" and do not repeat the note.

Daylight saving does not change the Pacific clock. 8:00pm and 2:00pm mean Pacific time in both summer and winter.

The Friday window stays open until **Saturday 6:00am Pacific**. The Saturday window stays open until **Saturday 10:00pm Pacific**. After that, a late backup try will not send that reminder. It can still send the all-clear if the plan is full and that note has not gone out yet.

---

## 2. Production and test

GitHub calls these **environments**. An environment is a labeled set of passwords. The checker picks one when it starts.

**Production** is the live church. The automatic Friday and Saturday runs always use it. A hand run with test mode left off also uses it. The checker reads **Victory San Jose Service** and, when there is a plan for this week, **Victory San Francisco Service**. The plan inspector still reads **Victory San Jose Service**. Messages go to the real volunteers on that plan and to Discord `#service-updates`.

**Test** is the practice room. It is used only when you run the checker by hand and turn **test mode** on. It reads a separate Planning Center service type, not the live Sunday service. Email goes only to `TEST_EMAIL`. The note starts with `[TEST]`. Test mode also ignores the clock and the "already sent" memory, so you can run it on a Wednesday and run it again.

### Where each value comes from

Add these under the repository **Settings → Environments**. Open **production** or **test**, then **Environment secrets**. GitHub will not show a value after you save it. Paste from the source below.

Names are case-sensitive. `PCO_APP_ID` is not the same as `pco_app_id`.

**Production**

| Name in GitHub | Where you copy it from |
|---|---|
| `PCO_APP_ID` | Planning Center personal access token named **GitHub Checker 2**. Open [api.planningcenteronline.com/oauth/applications](https://api.planningcenteronline.com/oauth/applications), open that token, and copy the Application ID. |
| `PCO_SECRET` | The secret on that same **GitHub Checker 2** token. |
| `DISCORD_WEBHOOK` | Discord, channel `#service-updates`, webhook named **VCBA Bot**. Copy the webhook URL. |
| `GMAIL_APP_PASSWORD` | Google account `victorywebteam@gmail.com`, app password named **GitHub Checker 2**. The checker sends mail as that address. |

On **GitHub Checker 2**, the API versions should match the older token named **GitHub Checker**. That includes **Services 2018-11-01**. The checker also looks up volunteer email addresses, so leave on any People access the old token had. If Planning Center later retires a version date, update the version on this token (see Troubleshooting). Do not revoke **GitHub Checker** until a real production message has succeeded with **GitHub Checker 2**.

**Test**

| Name in GitHub | Where you copy it from |
|---|---|
| `PCO_APP_ID` | Same **GitHub Checker 2** application id as production. |
| `PCO_SECRET` | Same **GitHub Checker 2** secret as production. |
| `GMAIL_APP_PASSWORD` | Same **GitHub Checker 2** Gmail app password. Without it, the test email is not sent. |
| `PCO_TEST_SERVICE_TYPE_ID` | `1846029`. That is the Planning Center service type **ZZ Test - Chat**. This can be a secret or a variable. |
| `TEST_EMAIL` | The mailbox that should receive practice mail. This can be a secret or a variable. |
| `DISCORD_WEBHOOK_TEST` | Leave this **unset** on purpose. Test mode then prints the Discord note in the Actions log and does not post it anywhere. |

Do not put the live `DISCORD_WEBHOOK` on the test environment. Test mode does not send it.

Until an environment has its own copy of a name, GitHub still uses the older repository-level secret with that same name. That is a safety net. Delete those repository copies only after a real production send has worked on the environment secrets (section 5).

The test service needs an upcoming plan. The plan dated 2026-11-29 was set up for this. After that date, put a new future plan on **ZZ Test - Chat** or the practice run will not find one.

---

## 3. How to make a change

`main` is the copy that sends the real Friday and Saturday messages. `dev` is the copy you edit. They should stay even with each other. Right now they match.

Do not push commits straight to `main`.

1. Get the latest `dev` and make your edit there. Push to `dev`.
2. On GitHub, open **Actions → VCBA PCO Sunday Readiness Checker → Run workflow**.
3. Choose the branch **dev**.
4. Turn **test mode** on. This is a checkbox. If it is off, you are in the live room.
5. Set **test time** to `fri20` for the Friday note, or `sat14` for the Saturday final sweep.
6. Start the run. Open the run, then the job, then **Run PCO Checker**.
7. Check `TEST_EMAIL`. The subject starts with `[TEST]`. Also read the log. Discord is not posted in test; the log prints the note that would have been posted.
8. When the practice run looks right, open a pull request **from `dev` into `main`**.
9. Merge that pull request. Merging is how the change reaches the live checker. You do not copy files by hand.

After that merge, nothing else is required for the live checker. The next Friday and Saturday runs use `main` on their own.

### Keeping `dev` even with `main`

If the pull request merged cleanly and both branches show the same latest commit, stop. They already match.

GitHub sometimes adds a merge commit on `main` only. Then `main` is one step ahead of `dev`. To line them up again:

1. Open a pull request **from `main` into `dev`** (the opposite direction).
2. Merge it.

Do that any time `main` has commits that `dev` does not, including after an emergency fix (section 4).

A practice run from `dev` uses the workflow file that is on `dev`. If `dev` is behind `main`, update `dev` first so you are testing the same checker the church will use.

---

## 4. The lock on `main`

`main` is covered by a GitHub ruleset named **Protect Main**.

- A change to `main` has to come in through a pull request.
- Force-pushes are blocked. You cannot rewrite history on `main`.
- Deleting `main` is blocked.
- People with the **Repository admin** role can bypass the ruleset.

The bypass is for emergencies only. An emergency is a broken checker on Friday night or Saturday afternoon, when waiting on the normal pull request would miss the Sunday message. It is not for ordinary edits, typos, or "it is faster."

If you do use the bypass:

1. Make the smallest change that fixes the live problem.
2. As soon as Sunday is covered, put that same change onto `dev` and line the branches up again (section 3). Otherwise the next normal merge can wipe the emergency fix or leave `dev` telling a different story than `main`.

The ruleset does not stop the automatic Friday and Saturday runs. Those are not pushes.

---

## 5. Replacing passwords and old tokens

The live values to keep are:

- Planning Center token **GitHub Checker 2**
- Gmail app password **GitHub Checker 2** on `victorywebteam@gmail.com`
- Discord webhook **VCBA Bot** in `#service-updates`

The old ones to retire, and only after the new ones have proven themselves, are:

- Planning Center token **GitHub Checker**
- Gmail app password **VCBA CHECKER**
- The copies still stored as repository secrets (Settings → Secrets and variables → Actions, the repository list, not the environment list)

**Order.** Environment secrets win over repository secrets. Once you save a new value on the production environment, the live checker uses that value even if the old repository secret is still there.

1. Create or confirm **GitHub Checker 2** in Planning Center and in Gmail. Leave the old token and the old app password in place.
2. Paste the new values into the **production** environment secrets. Paste the shared ones into **test** as well.
3. Run the checker in **test mode** and confirm the test email arrives. Read the log for a Planning Center error.
4. Wait until a **real** Friday or Saturday message arrives in `#service-updates` and in a volunteer's inbox. A hand run outside those windows sends nothing, so it does not prove the live Discord webhook.
5. Only then, in Planning Center, revoke the token named **GitHub Checker**.
6. On `victorywebteam@gmail.com`, revoke the app password named **VCBA CHECKER**.
7. Delete the repository-level copies of `PCO_APP_ID`, `PCO_SECRET`, `DISCORD_WEBHOOK`, and `GMAIL_APP_PASSWORD`. Delete repository copies of `PCO_TEST_SERVICE_TYPE_ID` or `TEST_EMAIL` only if a test-mode run already succeeded with those names set on the test environment.

If a run fails after you delete a repository secret, put that secret back. The safety net works again. Do not revoke **GitHub Checker 2** or **VCBA Bot** while you are cleaning up the old names.

When you rotate again later, repeat the same order: new value first, prove it with a real production send, then revoke the one it replaced.

---

## The outside timer (cron-job.org)

Create three jobs on [cron-job.org](https://cron-job.org). Each one asks GitHub to start the checker. The time zone on every job is **America/Los_Angeles**. A success is HTTP **204** with an empty body. GitHub starts the run a moment later. 204 does not mean the email already went out. It means GitHub accepted the request.

### The token, once

1. Sign in to GitHub as someone with admin on `vcba-media/vcba-tools`.
2. Open [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new) (fine-grained token, not the classic kind).
3. Name it something you will recognize, such as `cron-job.org checker`.
4. Resource owner: **vcba-media**.
5. Repository access: **Only select repositories**, and choose **vcba-tools** only.
6. Permissions: **Actions** → **Read and write**. Leave everything else at No access.
7. Expiration: **1 year** (the longest custom date GitHub offers around a year). Put a reminder on the church calendar for two weeks before that date.
8. Generate the token and copy it once. GitHub will not show it again. Store it in the cron-job.org jobs, not in this repository and not in a chat.

### The three jobs

For each job: URL method **POST**, URL

`https://api.github.com/repos/vcba-media/vcba-tools/actions/workflows/pco-checker.yml/dispatches`

Request body, exactly:

```json
{"ref":"main"}
```

Headers:

| Header | Value |
|---|---|
| `Authorization` | `Bearer ` then the token, one space after Bearer |
| `Accept` | `application/vnd.github+json` |
| `X-GitHub-Api-Version` | `2022-11-28` |
| `Content-Type` | `application/json` |

Do not turn on test mode. Do not add a `test_time`. An empty inputs list is a real production run.

| Job | Schedule | Why |
|---|---|---|
| Friday reminder | Friday at **20:01** | One minute after 8:00pm, so the checker is inside the Friday window |
| Saturday reminder | Saturday at **14:01** | One minute after 2:00pm |
| Hourly poll | Every hour at **minute 05** | Looks for an early all-clear. Sunday after 9:00am the run stops immediately and sends nothing |

Save each job and use cron-job.org's "Run now" once. You want **204**. Then open GitHub → Actions and confirm a run appeared.

### When the call fails

| Code | What it usually means |
|---|---|
| 401 | The token is missing, mistyped, revoked, or expired. The header must be `Bearer` plus a space plus the token. |
| 403 | The token cannot start Actions. Check that Actions is Read and write, the owner is vcba-media, and the only repo is vcba-tools. |
| 404 | The URL is wrong, or the token cannot see the repo. A fine-grained token often returns 404 instead of 403 when the repo was not included. |
| 422 | The body is not exactly `{"ref":"main"}`, the word `main` is wrong, or a header is missing so GitHub did not read the JSON. |

### When the token expires

The three jobs start returning **401** and cron-job.org will show failures. The checker does not stop completely: GitHub's backup timers still run. Renew the token (same settings, new expiration), paste it into all three jobs, and set the next calendar reminder. Do not put the new token in the repository.

---

## 6. Troubleshooting

### No message arrived

Work down this list.

1. **Was a reminder even due?** Friday notes go out from Friday 8:00pm through Saturday 6:00am Pacific. Saturday notes go out from Saturday 2:00pm through Saturday 10:00pm Pacific. A poll at another hour sends nothing unless the plan is already complete. Sunday 9:00am through midnight the log says "Quiet hours" and Planning Center is not called. That is normal. From December 25 through December 31, a log line "Year-end break after December 24" means there was no upcoming plan, so the run sent nothing.
2. **Did GitHub start too late?** Open the run time. If the Friday try started after Saturday 6:00am Pacific, or the Saturday try started after Saturday 10:00pm Pacific, that slot is closed until next week. The message is not saved up.
3. **Did this slot already go out?** The log says "Already sent friday" or "Already sent saturday". One status note per slot is the design.
4. **Did the run fail?** A failed run is marked in red on the Actions page. Open the log. A Planning Center line with `401` means the token id or secret is wrong or was revoked. `403` often means the token cannot see that service type. A line `No Planning Center service type named "Victory San Jose Service"` means that exact name is missing. `Multiple Planning Center service types named "Victory San Jose Service"` means two live types share that name. A missing **Victory San Francisco Service** name is only a warning; that campus is skipped.
5. **Was test mode left off by mistake?** See below. A practice run with the checkbox off does not write `[TEST]`, and outside the window it sends nothing.
6. **The all-clear already went out.** The log says "reminders not needed". Friday and Saturday stay quiet on purpose for that plan.
7. **Test email only.** If you meant to practice, look at `TEST_EMAIL`, not the volunteers' inboxes. Discord practice notes are in the log, not in `#service-updates`.

### The wrong message arrived

The Friday note talks about verses and songs and does not say FINAL SWEEP. The Saturday note says **FINAL SWEEP** and includes announcements and the sermon.

If a Friday-night message says FINAL SWEEP, say so. That was the old bug (the clock was read in Universal time). The current checker chooses the note from Pacific time. A test run sends the note you picked: `fri20` or `sat14`, not the note for "whatever day it is in London."

### How to read an Actions log

1. Open the repository on GitHub.
2. Tap **Actions**.
3. On the left, choose **VCBA PCO Sunday Readiness Checker**.
4. Tap the run. The title line shows the time it actually started. Compare that with Pacific time.
5. Tap the **check-pco** job.
6. Open the step **Run PCO Checker**. If that step is missing, open **Decide whether this run should check Planning Center**. "run=false" means it was outside the window and stopped on purpose.

Lines that matter:

| Log line | Meaning |
|---|---|
| `TEST MODE — simulating fri20` or `sat14` | Practice run. The checkbox was on. |
| `Quiet hours` | Sunday 9:00am through midnight. Nothing was checked. |
| `Year-end break after December 24` | December 25–31 Pacific, and San Jose has no upcoming plan. San Jose sent nothing. |
| `San Francisco: no plan for this week's service — skipping` | San Francisco has no plan for this coming Sunday. That campus was skipped. |
| `San Francisco: No Planning Center service type named` | The San Francisco service type was not found. Warning only. |
| `Poll — no Friday or Saturday reminder` | A poll. Mail goes out only if the all-clear is sent on this run. |
| `reminders not needed` | The all-clear for this plan was already sent. |
| `San Jose: FRIDAY CHECK` or `San Francisco: FRIDAY CHECK` | The Friday note for that location was sent. |
| `San Jose: SATURDAY CHECK` or `San Francisco: SATURDAY CHECK` | The Saturday note for that location was sent. |
| `Already sent friday` or `Already sent saturday` | That status note already went out this week for that location. |
| `TEST DRY RUN — Discord not sent` | Expected. The test Discord webhook is unset, so the note is printed below this line. |
| `TEST DRY RUN — email not sent` | `TEST_EMAIL` is missing. |
| `No Gmail password set` | `GMAIL_APP_PASSWORD` is missing in the room this run used. |
| `Email sent to` | Mail left `victorywebteam@gmail.com`. |
| `Discord message sent` | A Discord post was made. In production that is `#service-updates`. |
| `San Jose: Production service type: Victory San Jose Service` | The live run found the San Jose service type and is reading its plans. |
| `San Francisco: Production service type: Victory San Francisco Service` | The live run found the San Francisco service type. |
| `No Planning Center service type named` | No live type has that exact name. For San Jose this fails the run. For San Francisco it is a warning. |
| `Multiple Planning Center service types named` | More than one live type has that exact name. |
| `PCO GET ... failed: 401` | Token id or secret rejected. |
| `Not all filled yet` | All-clear was skipped because the plan is still missing something. |

### GitHub started late

A start time later than 8:00pm or 2:00pm is common. The checker keeps trying, and the first successful try inside the window sends the right note. You do not re-run it by hand to "make it on time" during that window. A second production run in the same window will see "Already sent" and will not repeat the status note. It can still send the all-clear if the plan was finished in between.

### The test mode checkbox was left off

The run used **production**.

- If the plan was not complete, a poll sends nothing. Turn the checkbox on and run it again.
- If the plan was complete, the live team may have received the all-clear. Inside the Friday or Saturday window they may have received that reminder too. Do not run it again with the checkbox off. Turn **test mode** on. Test mail goes to `TEST_EMAIL` and starts with `[TEST]`.

### Planning Center says the API version is out of date

The checker calls Planning Center with the token **GitHub Checker 2**. That token is pinned to dated API versions. **Services 2018-11-01** is the Services version copied from the old token.

When Planning Center retires a version, calls start failing even though the id and secret are unchanged. The log may mention a deprecated version, or Planning Center may reject the request.

1. Open [api.planningcenteronline.com/oauth/applications](https://api.planningcenteronline.com/oauth/applications).
2. Open **GitHub Checker 2**.
3. Set the versions to the current dates Planning Center offers, keeping the same areas the old token allowed (Services, and People if email lookup is on).
4. Save, then run **test mode** before you trust Friday.

Do this on **GitHub Checker 2**. Revoke **GitHub Checker** only after a real production send has succeeded (section 5).
