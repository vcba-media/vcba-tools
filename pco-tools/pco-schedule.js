// Pacific schedule gate for the Sunday readiness checker.
// GitHub cron is UTC-only and often starts late. Callers fire on several
// UTC crons around each slot; this module decides, in America/Los_Angeles,
// whether that run should send and which message it is.

const TZ = "America/Los_Angeles";

// Friday 8:00pm through Saturday 6:00am Pacific (catch-up if Actions is late).
const FRIDAY_START_MIN = 20 * 60;
const FRIDAY_END_NEXT_DAY_MIN = 6 * 60;
// Saturday 2:00pm through Saturday 10:00pm Pacific.
const SATURDAY_START_MIN = 14 * 60;
const SATURDAY_END_MIN = 22 * 60;
// No Planning Center calls from Sunday 9:00am through Sunday midnight.
// Service is Sunday morning; after 9:00am the next plan is the following week.
const QUIET_START_MIN = 9 * 60;

const TEST_TIMES = {
  fri20: "friday",
  sat14: "saturday",
  poll: "poll",
};

function pacificParts(date) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const month = parts.month;
  const day = parts.day;
  const year = parts.year;
  return {
    weekday: weekdayMap[parts.weekday],
    hour,
    minute: Number(parts.minute),
    dateKey: `${year}-${month}-${day}`,
    label: `${year}-${month}-${day} ${String(hour).padStart(2, "0")}:${parts.minute} ${parts.weekday} PT`,
  };
}

function shiftDateKey(dateKey, days) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

// Last service of the year is always December 24, including years when that
// date is not a Sunday. After that service there is no expected plan until
// the next year, unless someone adds one. December 24 itself still expects
// a plan, and January 1 onward expects the next year's plans again.
function isYearEndBreak(date = new Date()) {
  const p = pacificParts(date);
  const month = p.dateKey.slice(5, 7);
  const day = Number(p.dateKey.slice(8, 10));
  return month === "12" && day >= 25;
}

// Pick the next future plan. An empty list is a quiet skip only during the
// production year-end break. Any other empty list is still a missing plan.
function selectUpcomingPlan(plans, date = new Date(), { testMode = false } = {}) {
  if (plans && plans.length > 0) return plans[0];
  if (!testMode && isYearEndBreak(date)) return null;
  throw new Error("No upcoming plans found");
}

function resolveSchedule(date = new Date()) {
  const p = pacificParts(date);
  const mins = p.hour * 60 + p.minute;
  // Sunday 9:00am through midnight: stay quiet. Do not look at next week yet.
  if (p.weekday === 0 && mins >= QUIET_START_MIN) {
    return { slot: null, dateKey: null, pacificLabel: p.label };
  }
  if (p.weekday === 5 && mins >= FRIDAY_START_MIN) {
    return { slot: "friday", dateKey: p.dateKey, pacificLabel: p.label };
  }
  if (p.weekday === 6 && mins < FRIDAY_END_NEXT_DAY_MIN) {
    return { slot: "friday", dateKey: shiftDateKey(p.dateKey, -1), pacificLabel: p.label };
  }
  if (p.weekday === 6 && mins >= SATURDAY_START_MIN && mins < SATURDAY_END_MIN) {
    return { slot: "saturday", dateKey: p.dateKey, pacificLabel: p.label };
  }
  // Monday 12:00am through Sunday 8:59am, outside the two reminder windows.
  // A poll only sends the all-clear, and only when the plan is already full.
  return { slot: "poll", dateKey: p.dateKey, pacificLabel: p.label };
}

// What this run is allowed to send. An all-clear already recorded for the
// plan ends Friday and Saturday reminders for that Sunday.
function planAction({ slot, dateKey, planId, state, testMode, locationKey }) {
  if (!slot) {
    return { sendStatus: false, checkAllClear: false, reason: "quiet" };
  }
  if (!testMode && planId != null && planId !== "" && wasAllClearSent(state, planId)) {
    return { sendStatus: false, checkAllClear: false, reason: "allclear-already-sent" };
  }
  if (slot === "poll") {
    return { sendStatus: false, checkAllClear: true, reason: "poll" };
  }
  const statusAlreadySent = !testMode && wasSlotSent(state, slot, dateKey, locationKey);
  return {
    sendStatus: !statusAlreadySent,
    checkAllClear: true,
    reason: statusAlreadySent ? "status-already-sent" : slot,
  };
}

function slotStateKey(slot, dateKey, locationKey) {
  // San Jose keeps the original key so a reminder already sent this week
  // is not sent again after this change. Other locations get their own key.
  if (!locationKey || locationKey === "san-jose") return `${slot}:${dateKey}`;
  return `${slot}:${dateKey}:${locationKey}`;
}

function emptyState() {
  return { slots: {}, allclear: {} };
}

function wasSlotSent(state, slot, dateKey, locationKey) {
  return Boolean(state && state.slots && state.slots[slotStateKey(slot, dateKey, locationKey)]);
}

function markSlotSent(state, slot, dateKey, iso, locationKey) {
  if (!state.slots) state.slots = {};
  state.slots[slotStateKey(slot, dateKey, locationKey)] = iso;
  pruneState(state);
}

function wasAllClearSent(state, planId) {
  return Boolean(state && state.allclear && state.allclear[String(planId)]);
}

function markAllClearSent(state, planId, iso) {
  if (!state.allclear) state.allclear = {};
  state.allclear[String(planId)] = iso;
  pruneState(state);
}

function pruneState(state, now = new Date()) {
  const cutoff = now.getTime() - 45 * 24 * 60 * 60 * 1000;
  if (state.slots) {
    for (const [key, iso] of Object.entries(state.slots)) {
      const datePart = key.split(":")[1];
      const stamp = datePart ? Date.parse(`${datePart}T00:00:00Z`) : Date.parse(iso);
      if (!Number.isFinite(stamp) || stamp < cutoff) delete state.slots[key];
    }
  }
  if (state.allclear) {
    for (const [id, iso] of Object.entries(state.allclear)) {
      const stamp = Date.parse(iso);
      if (!Number.isFinite(stamp) || stamp < cutoff) delete state.allclear[id];
    }
  }
}

function prefixTest(subject, body) {
  return {
    subject: subject.startsWith("[TEST] ") ? subject : `[TEST] ${subject}`,
    body: body.startsWith("[TEST] ") ? body : `[TEST] ${body}`,
  };
}

// Test mode never falls back to production recipients or the production webhook.
function notificationRecipients({ testMode, testEmail, emails }) {
  if (testMode) return testEmail ? [testEmail] : [];
  return (emails || []).filter(Boolean);
}

function discordWebhookFor({ testMode, productionWebhook, testWebhook }) {
  if (testMode) return testWebhook || "";
  return productionWebhook || "";
}

// Live Sunday plans now live under these Planning Center service types.
// The checker looks each type up by exact name so a later id change
// does not require another code edit.
const PRODUCTION_SERVICE_TYPE_NAME = "Victory San Jose Service";
const SAN_FRANCISCO_SERVICE_TYPE_NAME = "Victory San Francisco Service";

const LOCATIONS = [
  {
    key: "san-jose",
    label: "San Jose",
    serviceTypeName: PRODUCTION_SERVICE_TYPE_NAME,
    required: true,
  },
  {
    key: "san-francisco",
    label: "San Francisco",
    serviceTypeName: SAN_FRANCISCO_SERVICE_TYPE_NAME,
    required: false,
  },
];

function serviceTypeFor({ testMode, testServiceTypeId, productionServiceTypeId }) {
  if (testMode) {
    const id = (testServiceTypeId || "").trim();
    if (!id) {
      throw new Error(
        "TEST_MODE requires PCO_TEST_SERVICE_TYPE_ID (the test service type, not the live Sunday service)"
      );
    }
    return id;
  }
  return productionServiceTypeId;
}

function isActiveServiceType(serviceType) {
  const attrs = (serviceType && serviceType.attributes) || {};
  return !attrs.archived_at && !attrs.deleted_at;
}

// Exact name match. Zero or several live matches is an error so the checker
// never guesses which Sunday service to read.
function resolveServiceTypeByName(serviceTypes, name) {
  const wanted = (name || "").trim();
  if (!wanted) {
    throw new Error("Production service type name is required");
  }
  const matches = (serviceTypes || []).filter((serviceType) => {
    if (!isActiveServiceType(serviceType)) return false;
    const actual = ((serviceType.attributes && serviceType.attributes.name) || "").trim();
    return actual === wanted;
  });
  if (matches.length === 0) {
    throw new Error(
      `No Planning Center service type named "${wanted}". Check that the live Sunday service still uses that exact name.`
    );
  }
  if (matches.length > 1) {
    const ids = matches.map((serviceType) => serviceType.id).join(", ");
    throw new Error(
      `Multiple Planning Center service types named "${wanted}": ${ids}. Rename or archive the extras so only one remains.`
    );
  }
  const id = matches[0].id;
  if (id == null || String(id).trim() === "") {
    throw new Error(`Planning Center service type "${wanted}" is missing an id`);
  }
  return String(id);
}

// Optional locations must not fail the run when the type is missing or
// duplicated. Required locations still throw.
function lookupServiceTypeByName(serviceTypes, name, { required = true } = {}) {
  try {
    return { id: resolveServiceTypeByName(serviceTypes, name), warning: null };
  } catch (err) {
    if (required) throw err;
    return { id: null, warning: err.message };
  }
}

function planDateKey(plan) {
  const sortDate = plan && plan.attributes && plan.attributes.sort_date;
  if (!sortDate) return null;
  const parsed = new Date(sortDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return pacificParts(parsed).dateKey;
}

// The service week runs Monday through the coming Sunday, Pacific time.
// Sunday morning checks still belong to that same Sunday.
function comingSundayDateKey(date = new Date()) {
  const p = pacificParts(date);
  const daysUntilSunday = p.weekday === 0 ? 0 : 7 - p.weekday;
  return shiftDateKey(p.dateKey, daysUntilSunday);
}

function serviceWeekStartDateKey(date = new Date()) {
  return shiftDateKey(comingSundayDateKey(date), -6);
}

function planIsThisWeeksService(plan, date = new Date()) {
  const key = planDateKey(plan);
  if (!key) return false;
  return key >= serviceWeekStartDateKey(date) && key <= comingSundayDateKey(date);
}

// San Francisco is not weekly yet. A missing plan, or a next plan that is
// not this week's service, is a quiet skip rather than a failure.
function selectThisWeeksPlan(plans, date = new Date()) {
  if (!plans || plans.length === 0) return null;
  return planIsThisWeeksService(plans[0], date) ? plans[0] : null;
}

function withLocationLabel(locationLabel, subject, body) {
  if (!locationLabel) return { subject, body };
  const labeledSubject = subject.includes(` — ${locationLabel} — `)
    ? subject
    : subject.replace(" — ", ` — ${locationLabel} — `);
  const labeledBody = body.startsWith(locationLabel + "\n") ? body : `${locationLabel}\n${body}`;
  return { subject: labeledSubject, body: labeledBody };
}

function nextServiceTypesPath(links) {
  const next = links && links.next;
  if (!next) return null;
  const marker = "/services/v2";
  const index = String(next).indexOf(marker);
  if (index === -1) {
    throw new Error("Planning Center service type list returned an unexpected next page URL");
  }
  return String(next).slice(index + marker.length);
}

function resolveTestSlot(testTime) {
  const slot = TEST_TIMES[testTime];
  if (!slot) {
    throw new Error("TEST_MODE requires TEST_TIME fri20, sat14, or poll");
  }
  return slot;
}

function isTestMode(value) {
  return value === "true";
}

module.exports = {
  TZ,
  TEST_TIMES,
  pacificParts,
  isYearEndBreak,
  selectUpcomingPlan,
  resolveSchedule,
  planAction,
  slotStateKey,
  emptyState,
  wasSlotSent,
  markSlotSent,
  wasAllClearSent,
  markAllClearSent,
  pruneState,
  prefixTest,
  notificationRecipients,
  discordWebhookFor,
  PRODUCTION_SERVICE_TYPE_NAME,
  SAN_FRANCISCO_SERVICE_TYPE_NAME,
  LOCATIONS,
  serviceTypeFor,
  resolveServiceTypeByName,
  lookupServiceTypeByName,
  planDateKey,
  comingSundayDateKey,
  serviceWeekStartDateKey,
  planIsThisWeeksService,
  selectThisWeeksPlan,
  withLocationLabel,
  nextServiceTypesPath,
  resolveTestSlot,
  isTestMode,
};

if (require.main === module) {
  // Workflow gate. Stdout is appended to GITHUB_OUTPUT; logs go to stderr.
  const testMode = isTestMode(process.env.TEST_MODE);
  let run = false;
  let slot = "";
  let dateKey = "";
  let label = "";
  try {
    if (testMode) {
      slot = resolveTestSlot(process.env.TEST_TIME);
      run = true;
      label = `test ${process.env.TEST_TIME}`;
    } else {
      const decision = resolveSchedule(new Date());
      label = decision.pacificLabel;
      if (decision.slot) {
        run = true;
        slot = decision.slot;
        dateKey = decision.dateKey;
      }
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.error(`PCO schedule gate: ${label} run=${run} slot=${slot || "-"} date=${dateKey || "-"} test=${testMode}`);
  process.stdout.write(
    `run=${run ? "true" : "false"}\n` +
      `slot=${slot}\n` +
      `date=${dateKey}\n` +
      `test=${testMode ? "true" : "false"}\n`
  );
}
