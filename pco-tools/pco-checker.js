// VCBA PCO Sunday Readiness Checker
// Fri 8PM Pacific — full status summary (verses + songs)
// Sat 2PM Pacific — final sweep (verses + songs + announcement + word)
// + completion check fires as soon as everything is green
//
// The clock is America/Los_Angeles, not the runner's UTC clock.
// Scheduled runs may start late; each slot sends once.

const fs = require("fs");
const path = require("path");
const {
  discordWebhookFor,
  emptyState,
  isTestMode,
  markAllClearSent,
  markSlotSent,
  notificationRecipients,
  planAction,
  prefixTest,
  LOCATIONS,
  lookupServiceTypeByName,
  nextServiceTypesPath,
  resolveSchedule,
  resolveTestSlot,
  selectThisWeeksPlan,
  selectUpcomingPlan,
  serviceTypeFor,
  wasAllClearSent,
  withLocationLabel,
} = require("./pco-schedule");

const PCO_APP_ID = process.env.PCO_APP_ID;
const PCO_SECRET = process.env.PCO_SECRET;
const DISCORD_WEBHOOK = process.env.DISCORD_WEBHOOK;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD;
const GMAIL_FROM = "victorywebteam@gmail.com";
const STATE_PATH = process.env.PCO_STATE_PATH || path.join(process.cwd(), ".pco-notify-state", "sent.json");

let serviceTypeId = "";
let testMode = false;
let locationLabel = "";

const authHeader = "Basic " + Buffer.from(`${PCO_APP_ID}:${PCO_SECRET}`).toString("base64");

// ── Email ────────────────────────────────────────────────
async function sendEmail(toEmail, subject, body) {
  if (!GMAIL_APP_PASSWORD) { console.warn("No Gmail password set"); return false; }
  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.default.createTransport({
    service: "gmail",
    auth: { user: GMAIL_FROM, pass: GMAIL_APP_PASSWORD },
  });
  try {
    await transporter.sendMail({
      from: `"VCBA Tech" <${GMAIL_FROM}>`,
      to: toEmail,
      subject,
      text: body,
    });
    console.log("✅ Email sent to " + toEmail);
    return true;
  } catch (err) {
    console.warn("⚠️ Email failed: " + err.message);
    return false;
  }
}

// ── Discord ──────────────────────────────────────────────
async function sendDiscord(message, webhook) {
  if (!webhook) {
    console.warn(testMode ? "No test Discord webhook set" : "No Discord webhook set");
    return false;
  }
  const res = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: message }),
  });
  if (!res.ok) console.warn("Discord failed: " + res.status);
  else console.log("✅ Discord message sent");
  return res.ok;
}

// emails = array of email strings (nulls filtered out)
function logLine(message) {
  console.log(locationLabel ? locationLabel + ": " + message : message);
}

async function notify(emails, subject, body) {
  const labeled = withLocationLabel(locationLabel, subject, body);
  subject = labeled.subject;
  body = labeled.body;
  if (testMode) {
    const prefixed = prefixTest(subject, body);
    subject = prefixed.subject;
    body = prefixed.body;
  }
  const webhook = discordWebhookFor({
    testMode,
    productionWebhook: DISCORD_WEBHOOK,
    testWebhook: process.env.DISCORD_WEBHOOK_TEST,
  });
  const recipients = notificationRecipients({
    testMode,
    testEmail: (process.env.TEST_EMAIL || "").trim(),
    emails,
  });
  const discordDry = testMode && !webhook;
  const emailDry = testMode && recipients.length === 0;
  let delivered = false;
  if (discordDry) {
    console.log("TEST DRY RUN — Discord not sent (DISCORD_WEBHOOK_TEST unset)");
  } else if (await sendDiscord(body, webhook)) {
    delivered = true;
  }
  if (emailDry) {
    console.log("TEST DRY RUN — email not sent (TEST_EMAIL unset)");
  } else {
    for (const email of recipients) {
      if (await sendEmail(email, subject, body)) delivered = true;
    }
  }
  if (discordDry || emailDry) {
    console.log("Subject: " + subject);
    console.log(body);
  }
  return delivered;
}

// ── PCO Helpers ──────────────────────────────────────────
async function pcoGet(path) {
  const res = await fetch(`https://api.planningcenteronline.com/services/v2${path}`, {
    headers: { Authorization: authHeader, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`PCO GET ${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function pcoGetPeople(path) {
  const res = await fetch(`https://api.planningcenteronline.com/people/v2${path}`, {
    headers: { Authorization: authHeader, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`PCO People GET ${path} failed: ${res.status}`);
  return res.json();
}

async function listServiceTypes() {
  const all = [];
  let path = "/service_types?per_page=100";
  while (path) {
    const data = await pcoGet(path);
    all.push(...(data.data || []));
    path = nextServiceTypesPath(data.links);
  }
  return all;
}

async function getFuturePlans() {
  const data = await pcoGet(`/service_types/${serviceTypeId}/plans?filter=future&order=sort_date&per_page=5`);
  return data.data || [];
}

async function getUpcomingSundayPlan(now) {
  return selectUpcomingPlan(await getFuturePlans(), now, { testMode });
}

// Include item_notes so we can check note content for announcements
async function getPlanItems(planId) {
  const data = await pcoGet(
    `/service_types/${serviceTypeId}/plans/${planId}/items?include=item_notes&per_page=100`
  );
  // Build notes map: itemId → array of note content strings
  const notesMap = {};
  if (data.included) {
    for (const inc of data.included) {
      if (inc.type === "ItemNote") {
        const itemId = inc.relationships?.item?.data?.id;
        if (itemId) {
          if (!notesMap[itemId]) notesMap[itemId] = [];
          const content = (inc.attributes.content || "").trim();
          if (content) notesMap[itemId].push(content);
        }
      }
    }
  }
  for (const item of data.data) {
    item._notes = notesMap[item.id] || [];
  }
  return data.data;
}

// Include team so we can filter by team name
async function getPlanTeamMembers(planId) {
  const data = await pcoGet(
    `/service_types/${serviceTypeId}/plans/${planId}/team_members?include=team&per_page=100`
  );
  const teamMap = {};
  if (data.included) {
    for (const inc of data.included) {
      if (inc.type === "Team") {
        teamMap[inc.id] = (inc.attributes.name || "").toLowerCase();
      }
    }
  }
  for (const member of data.data) {
    const teamId = member.relationships?.team?.data?.id;
    member._teamName = teamId ? (teamMap[teamId] || "") : "";
  }
  return data.data;
}

async function getItemAttachments(planId, itemId) {
  try {
    const data = await pcoGet(
      `/service_types/${serviceTypeId}/plans/${planId}/items/${itemId}/attachments?per_page=20`
    );
    return data.data;
  } catch (err) {
    console.warn("Could not get attachments for item " + itemId + ": " + err.message);
    return [];
  }
}

async function getPersonEmail(personId) {
  try {
    const data = await pcoGetPeople(`/people/${personId}/emails`);
    const primary = data.data.find(e => e.attributes.primary) || data.data[0];
    return primary ? primary.attributes.address : null;
  } catch (err) {
    console.warn("Could not get email for person " + personId + ": " + err.message);
    return null;
  }
}

// ── Team Member Lookups ──────────────────────────────────

function getSCInfo(members) {
  const sc = members.find(m =>
    (m.attributes.team_position_name || "").toLowerCase() === "coordinator"
  );
  if (!sc) return { name: "SC", personId: null };
  const personId = sc.relationships?.person?.data?.id || null;
  return { name: sc.attributes.name || "SC", personId };
}

// Returns ALL people in Proclaim position (supports shadowing)
function getProclaimInfoAll(members) {
  return members
    .filter(m =>
      (m.attributes.team_position_name || "").toLowerCase() === "proclaim" &&
      m._teamName.includes("technical")
    )
    .map(m => ({
      name: m.attributes.name || "Proclaim Tech",
      personId: m.relationships?.person?.data?.id || null,
    }));
}

// Returns ALL people in Comms Member position (supports shadowing)
function getCommsMemberInfoAll(members) {
  return members
    .filter(m =>
      (m.attributes.team_position_name || "").toLowerCase() === "member" &&
      m._teamName.includes("communications")
    )
    .map(m => ({
      name: m.attributes.name || "Comms Member",
      personId: m.relationships?.person?.data?.id || null,
    }));
}

function buildHeader(plan) {
  const planDate = plan.attributes.dates || (plan.attributes.sort_date || "").split("T")[0];
  const seriesTitle = plan.attributes.series_title || "";
  const weekTitle = plan.attributes.title || "";
  const planUrl = "https://services.planningcenteronline.com/plans/" + plan.id;
  return { planDate, seriesTitle, weekTitle, planUrl };
}

function itemMatches(item, keywords) {
  const title = (item.attributes.title || "").toLowerCase();
  return keywords.some(kw => title.includes(kw));
}

// ── Helpers ──────────────────────────────────────────────

// Returns true if value has real content (not empty, not a [placeholder])
function hasRealContent(value) {
  const v = (value || "").trim();
  return v.length > 0 && !v.startsWith("[");
}

// ── Item-level Checks ────────────────────────────────────

function isVerseFilled(item) {
  if (!item) return false;
  const desc = (item.attributes.description || "").toLowerCase();
  const details = (item.attributes.html_details || "").trim();
  const hasPlaceholder = desc.includes("[bible verse]");
  return !hasPlaceholder || details.length > 0;
}

// Checks description, html_details, and attachments (not notes — those are instructions)
async function isAnnouncementFilled(planId, item) {
  if (!item) return false;
  // Check description
  if (hasRealContent(item.attributes.description)) return true;
  // Check html_details
  if (hasRealContent(item.attributes.html_details)) return true;
  // Check attachments
  const attachments = await getItemAttachments(planId, item.id);
  return attachments.length > 0;
}

async function isWordFilled(planId, item) {
  if (!item) return false;
  const desc = (item.attributes.description || "");
  const details = (item.attributes.html_details || "").trim();
  const hasPlaceholder = desc.includes("[Attach Sermon Notes/Sermon Slides Here]");
  if (!hasPlaceholder || details.length > 0) return true;
  const attachments = await getItemAttachments(planId, item.id);
  return attachments.length > 0;
}

function isSongsFilled(items) {
  const songItems = items.filter(i => i.attributes.item_type === "song");
  if (songItems.length >= 4) return true;
  const songsItem = items.find(i => itemMatches(i, ["songs"]));
  if (songsItem) {
    const desc = (songsItem.attributes.description || "").toLowerCase();
    return !desc.includes("[add songs here]");
  }
  return false;
}

// ── Verse Items Config ───────────────────────────────────
const VERSE_ITEMS = [
  { keywords: ["call to worship"], label: "Call to Worship" },
  { keywords: ["tithes and offerings", "tithes & offerings"], label: "Tithes & Offerings" },
  { keywords: ["benediction"], label: "Benediction" },
];

// ── Day Checks ───────────────────────────────────────────
async function runFridayCheck(plan, items, teamMembers, emails) {
  logLine("FRIDAY CHECK - Full status summary");
  const { planDate, seriesTitle, weekTitle, planUrl } = buildHeader(plan);
  const { name: scName } = getSCInfo(teamMembers);

  let verseStatus = "";
  let versesMissing = false;
  for (const v of VERSE_ITEMS) {
    const item = items.find(i => itemMatches(i, v.keywords));
    const filled = isVerseFilled(item);
    if (!filled) versesMissing = true;
    verseStatus += (filled ? "✅" : "❌") + " " + v.label + "\n";
  }

  const songsFilled = isSongsFilled(items);
  const songCount = items.filter(i => i.attributes.item_type === "song").length;
  const allGood = !versesMissing && songsFilled;

  const subject = "📋 VCBA Friday Status — " + planDate;
  const body = "📋 VCBA Sunday Readiness\n"
    + (seriesTitle ? seriesTitle + " — " : "") + weekTitle + " | " + planDate + "\n"
    + planUrl + "\n\n"
    + "Friday Status Check (SC: " + scName + ")\n\n"
    + "📖 Verses:\n" + verseStatus + "\n"
    + "🎵 Songs: " + (songsFilled ? "✅" : "❌") + " " + songCount + "/4\n\n"
    + (allGood
      ? "✅ Verses and songs are good! Waiting on Saturday items (announcements + sermon)."
      : "⚠️ Some items still need attention — please follow up before Saturday.");

  return notify(emails, subject, body);
}

async function runSaturdayCheck(plan, items, teamMembers, emails) {
  logLine("SATURDAY CHECK - Final sweep");
  const { planDate, seriesTitle, weekTitle, planUrl } = buildHeader(plan);
  const { name: scName } = getSCInfo(teamMembers);

  let verseStatus = "";
  let versesMissing = false;
  for (const v of VERSE_ITEMS) {
    const item = items.find(i => itemMatches(i, v.keywords));
    const filled = isVerseFilled(item);
    if (!filled) versesMissing = true;
    verseStatus += (filled ? "✅" : "❌") + " " + v.label + "\n";
  }

  const songsFilled = isSongsFilled(items);
  const songCount = items.filter(i => i.attributes.item_type === "song").length;

  const announcementItem = items.find(i => i.attributes.item_type !== "header" && itemMatches(i, ["announcement"]) && !itemMatches(i, ["special"]));
  const announcementFilled = await isAnnouncementFilled(plan.id, announcementItem);

  const specialItem = items.find(i => i.attributes.item_type !== "header" && itemMatches(i, ["special announcement"]));
  const specialFilled = await isAnnouncementFilled(plan.id, specialItem);

  const wordItem = items.find(i => itemMatches(i, ["word"]));
  const wordFilled = await isWordFilled(plan.id, wordItem);

  // Special announcement is optional — does NOT block all-clear
  const allGood = !versesMissing && songsFilled && announcementFilled && wordFilled;

  const subject = "📢 VCBA Saturday Final Check — " + planDate;
  const body = "📋 VCBA Sunday Readiness — FINAL SWEEP\n"
    + (seriesTitle ? seriesTitle + " — " : "") + weekTitle + " | " + planDate + "\n"
    + planUrl + "\n\n"
    + "📖 Verses:\n" + verseStatus + "\n"
    + "🎵 Songs: " + (songsFilled ? "✅" : "❌") + " " + songCount + "/4\n\n"
    + "📣 Announcements:\n"
    + (announcementFilled ? "✅" : "❌") + " Announcement\n"
    + (specialFilled ? "✅" : "➖") + " Special Announcement/Intro (optional)\n\n"
    + "✝️ Sermon:\n"
    + (wordFilled ? "✅" : "❌") + " Word (sermon notes/slides)\n\n"
    + (allGood
      ? "🟢 ALL CLEAR — Everything is ready! SC notify Tech Team to build the PP7 playlist."
      : "⚠️ SC (" + scName + "): Some items still need attention before Sunday.");

  return notify(emails, subject, body);
}

async function runCompletionCheck(plan, items, teamMembers, emails, ctx) {
  logLine("COMPLETION CHECK - Is everything filled?");
  const { planDate, seriesTitle, weekTitle, planUrl } = buildHeader(plan);
  const { name: scName } = getSCInfo(teamMembers);

  let versesFilled = true;
  for (const v of VERSE_ITEMS) {
    const item = items.find(i => itemMatches(i, v.keywords));
    if (!isVerseFilled(item)) { versesFilled = false; break; }
  }

  const songsFilled = isSongsFilled(items);

  const announcementItem = items.find(i => i.attributes.item_type !== "header" && itemMatches(i, ["announcement"]) && !itemMatches(i, ["special"]));
  const announcementFilled = await isAnnouncementFilled(plan.id, announcementItem);

  const specialItem = items.find(i => i.attributes.item_type !== "header" && itemMatches(i, ["special announcement"]));
  const specialFilled = await isAnnouncementFilled(plan.id, specialItem);

  const wordItem = items.find(i => itemMatches(i, ["word"]));
  const wordFilled = await isWordFilled(plan.id, wordItem);

  // Special announcement optional — does NOT block all-clear
  const allFilled = versesFilled && songsFilled && announcementFilled && wordFilled;

  logLine("Verses: " + versesFilled + ", Songs: " + songsFilled
    + ", Announcement: " + announcementFilled
    + ", Special (optional): " + specialFilled
    + ", Word: " + wordFilled);

  if (!allFilled) {
    logLine("Not all filled yet — skipping completion notification");
    return;
  }

  if (!testMode && wasAllClearSent(ctx.state, plan.id)) {
    logLine("All-clear already sent for plan " + plan.id + " — skipping");
    return;
  }

  const subject = "🟢 VCBA OOS Ready — All Content Submitted! — " + planDate;
  const body = "🟢 ALL CLEAR — OOS READY TO BUILD\n"
    + (seriesTitle ? seriesTitle + " — " : "") + weekTitle + " | " + planDate + "\n"
    + planUrl + "\n\n"
    + "Everything has been submitted for this Sunday:\n"
    + "✅ Call to Worship verse\n"
    + "✅ Tithes & Offerings verse\n"
    + "✅ Benediction verse\n"
    + "✅ Songs\n"
    + "✅ Announcement\n"
    + (specialFilled ? "✅" : "➖") + " Special Announcement/Intro (optional)\n"
    + "✅ Word (sermon notes/slides)\n\n"
    + "📋 SC (" + scName + "): OOS is ready — please notify Tech Team to start building the PP7 playlist.";

  logLine("All content filled. Sending all-clear.");
  let recipients = emails;
  if (!testMode && !(recipients || []).some(Boolean) && ctx.resolveEmails) {
    recipients = await ctx.resolveEmails();
  }
  const delivered = await notify(recipients, subject, body);
  if (!testMode && delivered) {
    markAllClearSent(ctx.state, plan.id, new Date().toISOString());
    ctx.dirty = true;
  }
}

function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    return {
      slots: parsed.slots || {},
      allclear: parsed.allclear || {},
    };
  } catch (err) {
    if (err.code !== "ENOENT") console.warn("Could not read notify state: " + err.message);
    return emptyState();
  }
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n");
}

async function checkPlan({ plan, slot, dateKey, locationKey, ctx }) {
  logLine("Next plan: " + plan.attributes.title + " — " + plan.attributes.sort_date);

  const action = planAction({
    slot,
    dateKey,
    planId: plan.id,
    state: ctx.state,
    testMode,
    locationKey,
  });
  if (!action.sendStatus && !action.checkAllClear) {
    logLine("All-clear already sent for plan " + plan.id + " — reminders not needed");
    return;
  }

  const items = await getPlanItems(plan.id);
  const teamMembers = await getPlanTeamMembers(plan.id);

  async function loadRecipientEmails() {
    if (testMode) {
      console.log("TEST MODE — not looking up assignee emails");
      return [];
    }
    const { name: scName, personId: scPersonId } = getSCInfo(teamMembers);
    logLine("SC: " + scName + " (ID: " + scPersonId + ")");
    const scEmail = scPersonId ? await getPersonEmail(scPersonId) : null;
    logLine("SC Email: " + (scEmail || "NOT FOUND"));

    const proclaimEmails = [];
    for (const p of getProclaimInfoAll(teamMembers)) {
      if (p.personId) {
        const email = await getPersonEmail(p.personId);
        logLine("Proclaim: " + p.name + " → " + (email || "NOT FOUND"));
        if (email) proclaimEmails.push(email);
      }
    }

    const commsEmails = [];
    for (const c of getCommsMemberInfoAll(teamMembers)) {
      if (c.personId) {
        const email = await getPersonEmail(c.personId);
        logLine("Comms Member: " + c.name + " → " + (email || "NOT FOUND"));
        if (email) commsEmails.push(email);
      }
    }

    const found = [scEmail, ...proclaimEmails, ...commsEmails];
    logLine("Total recipients: " + found.filter(Boolean).length);
    return found;
  }
  ctx.resolveEmails = loadRecipientEmails;

  let emails = [];
  if (slot === "poll") {
    logLine("Poll — no Friday or Saturday reminder. All-clear only if the plan is complete.");
  } else if (!action.sendStatus) {
    logLine("Already sent " + slot + " for " + dateKey + " — skipping status message");
  } else {
    emails = await loadRecipientEmails();
    const delivered = slot === "friday"
      ? await runFridayCheck(plan, items, teamMembers, emails)
      : await runSaturdayCheck(plan, items, teamMembers, emails);
    // A failed send stays unmarked so a later run in the same window can retry.
    if (!testMode && delivered) {
      markSlotSent(ctx.state, slot, dateKey, new Date().toISOString(), locationKey);
      ctx.dirty = true;
      logLine("Recorded " + slot + " send for " + dateKey);
    }
  }

  if (action.checkAllClear) {
    await runCompletionCheck(plan, items, teamMembers, emails, ctx);
  }
}

async function checkProductionLocation(location, serviceTypes, { now, slot, dateKey, ctx }) {
  locationLabel = location.label;
  const lookup = lookupServiceTypeByName(serviceTypes, location.serviceTypeName, {
    required: location.required,
  });
  if (!lookup.id) {
    console.warn(location.label + ": " + lookup.warning + " — skipping");
    return;
  }
  serviceTypeId = lookup.id;
  logLine("Production service type: " + location.serviceTypeName + " (" + serviceTypeId + ")");

  const plans = await getFuturePlans();
  let plan;
  if (location.required) {
    plan = selectUpcomingPlan(plans, now, { testMode: false });
    if (!plan) {
      logLine("Year-end break after December 24 — no upcoming plan, no check");
      return;
    }
  } else {
    plan = selectThisWeeksPlan(plans, now);
    if (!plan) {
      logLine("no plan for this week's service — skipping");
      return;
    }
  }

  await checkPlan({
    plan,
    slot,
    dateKey,
    locationKey: location.key,
    ctx,
  });
}

// ── Main ─────────────────────────────────────────────────
async function main() {
  testMode = isTestMode(process.env.TEST_MODE);
  const now = new Date();
  const ctx = { state: emptyState(), dirty: false };
  let slot;
  let dateKey;

  if (testMode) {
    locationLabel = "";
    slot = resolveTestSlot(process.env.TEST_TIME);
    serviceTypeId = serviceTypeFor({
      testMode: true,
      testServiceTypeId: process.env.PCO_TEST_SERVICE_TYPE_ID,
    });
    dateKey = "test";
    console.log(
      "TEST MODE — simulating " + process.env.TEST_TIME +
      " (" + slot + ") on service type " + serviceTypeId +
      ". Time gate and dedupe bypassed. Plan assignees are not emailed."
    );
    const plan = await getUpcomingSundayPlan(now);
    if (!plan) {
      console.log("Year-end break after December 24 — no upcoming plan, no check");
      return;
    }
    await checkPlan({ plan, slot, dateKey, locationKey: null, ctx });
    console.log("PCO Checker complete");
    return;
  }

  if (process.env.DAY_OVERRIDE) {
    console.warn("DAY_OVERRIDE is ignored. Manual tests use test_mode and test_time.");
  }
  const decision = resolveSchedule(now);
  console.log("Pacific time: " + decision.pacificLabel);
  if (!decision.slot) {
    console.log("Quiet hours (Sunday 9:00am through midnight Pacific) — no check");
    return;
  }
  slot = decision.slot;
  dateKey = decision.dateKey;
  ctx.state = loadState();
  console.log("Run kind: " + slot + " (" + dateKey + ")");

  const serviceTypes = await listServiceTypes();
  const errors = [];
  for (const location of LOCATIONS) {
    try {
      await checkProductionLocation(location, serviceTypes, { now, slot, dateKey, ctx });
    } catch (err) {
      console.error(location.label + ": " + err.message);
      errors.push(err);
    }
  }

  if (!testMode && ctx.dirty) saveState(ctx.state);

  if (errors.length > 0) {
    throw new Error(errors.map((err) => err.message).join(" | "));
  }

  console.log("PCO Checker complete");
}

main().catch(err => {
  console.error("Error: " + err.message);
  process.exit(1);
});
