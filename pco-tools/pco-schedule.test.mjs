import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  discordWebhookFor,
  isYearEndBreak,
  markAllClearSent,
  markSlotSent,
  notificationRecipients,
  prefixTest,
  nextServiceTypesPath,
  PRODUCTION_SERVICE_TYPE_NAME,
  SAN_FRANCISCO_SERVICE_TYPE_NAME,
  lookupServiceTypeByName,
  comingSundayDateKey,
  resolveSchedule,
  resolveServiceTypeByName,
  resolveTestSlot,
  selectThisWeeksPlan,
  selectUpcomingPlan,
  serviceTypeFor,
  withLocationLabel,
  wasAllClearSent,
  wasSlotSent,
  emptyState,
  planAction,
} from "./pco-schedule.js";

function at(iso) {
  return resolveSchedule(new Date(iso));
}

test("Friday 8:00pm Pacific is the Friday slot in both PST and PDT", () => {
  // Fri 2026-11-20 20:00 PST = Sat 04:00 UTC. UTC getDay() is Saturday.
  const pst = at("2026-11-21T04:00:00Z");
  assert.equal(pst.slot, "friday");
  assert.equal(pst.dateKey, "2026-11-20");

  // Fri 2026-10-23 20:00 PDT = Sat 03:00 UTC. This run used to send FINAL SWEEP.
  const pdt = at("2026-10-24T03:00:00Z");
  assert.equal(pdt.slot, "friday");
  assert.equal(pdt.dateKey, "2026-10-23");

  // One minute early is a poll, not the Friday reminder (old PST cron was 7:00pm).
  assert.equal(at("2026-11-21T03:59:00Z").slot, "poll");
  assert.equal(at("2026-10-24T02:59:00Z").slot, "poll");
});

test("a late Friday run still sends Friday, including the Nov 21 2:18am case", () => {
  // 2026-11-21T10:18:51Z was Sat 2:18am PST and sent FINAL SWEEP.
  const late = at("2026-11-21T10:18:51Z");
  assert.equal(late.slot, "friday");
  assert.equal(late.dateKey, "2026-11-20");

  // Window stays open through 5:59am Pacific. 6:00am is a poll, not a second Friday.
  assert.equal(at("2026-11-21T13:59:00Z").slot, "friday");
  assert.equal(at("2026-11-21T14:00:00Z").slot, "poll");
});

test("Saturday 2:00pm Pacific is the Saturday slot, and a post-midnight-UTC delay still counts", () => {
  // Sat 2026-11-21 14:00 PST = 22:00 UTC.
  const pst = at("2026-11-21T22:00:00Z");
  assert.equal(pst.slot, "saturday");
  assert.equal(pst.dateKey, "2026-11-21");

  // Sat 2026-10-24 14:00 PDT = 21:00 UTC.
  const pdt = at("2026-10-24T21:00:00Z");
  assert.equal(pdt.slot, "saturday");
  assert.equal(pdt.dateKey, "2026-10-24");

  // 1:00pm PST is the old cron after DST. It may poll for all-clear, not the Saturday note.
  assert.equal(at("2026-11-21T21:00:00Z").slot, "poll");

  // 2026-11-22T00:57:40Z is Sunday UTC / Sat 4:57pm PST. The run skipped because getDay() was 0.
  const delayed = at("2026-11-22T00:57:40Z");
  assert.equal(delayed.slot, "saturday");
  assert.equal(delayed.dateKey, "2026-11-21");

  // Catch-up closes at 10:00pm Pacific. Later Saturday night is a poll.
  assert.equal(at("2026-11-22T05:59:00Z").slot, "saturday");
  assert.equal(at("2026-11-22T06:00:00Z").slot, "poll");
});

test("DST transition weekends still use Pacific wall time", () => {
  // 2026-03-08 is the spring-forward Sunday. Friday Mar 6 8:00pm is still PST (UTC-8).
  const before = at("2026-03-07T04:00:00Z");
  assert.equal(before.slot, "friday");
  assert.equal(before.dateKey, "2026-03-06");

  // Friday Mar 13 8:00pm is PDT (UTC-7) = Sat 03:00 UTC.
  const after = at("2026-03-14T03:00:00Z");
  assert.equal(after.slot, "friday");
  assert.equal(after.dateKey, "2026-03-13");

  // Fall-back Sunday is 2026-11-01. Saturday Oct 31 2:00pm PDT is still before the change.
  const satPdt = at("2026-10-31T21:00:00Z");
  assert.equal(satPdt.slot, "saturday");
  assert.equal(satPdt.dateKey, "2026-10-31");
});

test("poll covers the week and stops Sunday at 9:00am Pacific", () => {
  // Monday 10:00am PST.
  assert.equal(at("2026-11-23T18:00:00Z").slot, "poll");
  // Thursday 3:00pm PDT.
  assert.equal(at("2026-10-22T22:00:00Z").slot, "poll");
  // Sunday 8:59am PST is still a poll. 9:00am is quiet in both PST and PDT.
  assert.equal(at("2026-11-22T16:59:00Z").slot, "poll");
  assert.equal(at("2026-11-22T17:00:00Z").slot, null);
  assert.equal(at("2026-03-15T15:59:00Z").slot, "poll");
  assert.equal(at("2026-03-15T16:00:00Z").slot, null);
  // Sunday afternoon stays quiet.
  assert.equal(at("2026-11-22T21:00:00Z").slot, null);
});

test("year-end break is December 25 through 31 Pacific, after the December 24 service", () => {
  // Last successful live run: 2026-12-25 07:05 UTC = Dec 24 23:05 PT.
  assert.equal(isYearEndBreak(new Date("2026-12-25T07:05:00Z")), false);
  // First failing live run: 2026-12-25 08:05 UTC = Dec 25 00:05 PT.
  assert.equal(isYearEndBreak(new Date("2026-12-25T08:05:00Z")), true);
  // Still in the break on New Year's Eve Pacific, even after UTC has rolled over.
  assert.equal(isYearEndBreak(new Date("2027-01-01T07:05:00Z")), true);
  // January 1 Pacific is the next year. A missing plan is a real problem again.
  assert.equal(isYearEndBreak(new Date("2027-01-01T08:05:00Z")), false);
  // A normal week, and December 24 itself, still expect a plan.
  assert.equal(isYearEndBreak(new Date("2026-11-23T18:00:00Z")), false);
  assert.equal(isYearEndBreak(new Date("2026-12-24T20:00:00Z")), false);
});

test("no upcoming plan is a quiet skip only in the year-end break", () => {
  const yearEnd = new Date("2026-12-25T08:05:00Z");
  assert.equal(selectUpcomingPlan([], yearEnd), null);
  assert.equal(selectUpcomingPlan(null, yearEnd), null);

  assert.throws(() => selectUpcomingPlan([], new Date("2026-12-25T07:05:00Z")), /No upcoming plans found/);
  assert.throws(() => selectUpcomingPlan([], new Date("2026-11-23T18:00:00Z")), /No upcoming plans found/);
  assert.throws(() => selectUpcomingPlan([], new Date("2027-01-01T08:05:00Z")), /No upcoming plans found/);
  // Test mode still needs a future plan on the test service type.
  assert.throws(
    () => selectUpcomingPlan([], yearEnd, { testMode: true }),
    /No upcoming plans found/
  );
});

test("a future plan is still checked, including one added during the year-end break", () => {
  const plan = { id: "99", attributes: { title: "New Year", sort_date: "2027-01-03T18:00:00Z" } };
  const later = { id: "100", attributes: { title: "Week 2", sort_date: "2027-01-10T18:00:00Z" } };

  assert.equal(selectUpcomingPlan([plan, later], new Date("2026-11-23T18:00:00Z")).id, "99");
  assert.equal(selectUpcomingPlan([plan], new Date("2026-12-25T08:05:00Z")).id, "99");
  assert.equal(selectUpcomingPlan([plan], new Date("2026-12-25T08:05:00Z"), { testMode: true }).id, "99");
});

test("an all-clear already sent skips Friday and Saturday reminders", () => {
  const state = emptyState();
  markAllClearSent(state, "42", "2026-11-25T18:00:00Z");

  const skipped = planAction({
    slot: "friday",
    dateKey: "2026-11-27",
    planId: "42",
    state,
    testMode: false,
  });
  assert.equal(skipped.sendStatus, false);
  assert.equal(skipped.checkAllClear, false);
  assert.equal(skipped.reason, "allclear-already-sent");

  const saturday = planAction({
    slot: "saturday",
    dateKey: "2026-11-28",
    planId: "42",
    state,
    testMode: false,
  });
  assert.equal(saturday.reason, "allclear-already-sent");

  const poll = planAction({
    slot: "poll",
    dateKey: "2026-11-25",
    planId: "42",
    state,
    testMode: false,
  });
  assert.equal(poll.sendStatus, false);
  assert.equal(poll.checkAllClear, false);

  const otherPlan = planAction({
    slot: "friday",
    dateKey: "2026-11-27",
    planId: "99",
    state,
    testMode: false,
  });
  assert.equal(otherPlan.sendStatus, true);
  assert.equal(otherPlan.checkAllClear, true);
  assert.equal(otherPlan.reason, "friday");
});

test("poll never sends a status reminder, and a sent slot still checks all-clear", () => {
  const state = emptyState();
  const poll = planAction({
    slot: "poll",
    dateKey: "2026-11-24",
    planId: "7",
    state,
    testMode: false,
  });
  assert.deepEqual(
    { sendStatus: poll.sendStatus, checkAllClear: poll.checkAllClear, reason: poll.reason },
    { sendStatus: false, checkAllClear: true, reason: "poll" }
  );

  markSlotSent(state, "friday", "2026-11-27", "2026-11-28T04:05:00Z");
  const again = planAction({
    slot: "friday",
    dateKey: "2026-11-27",
    planId: "7",
    state,
    testMode: false,
  });
  assert.equal(again.sendStatus, false);
  assert.equal(again.checkAllClear, true);
  assert.equal(again.reason, "status-already-sent");

  const quiet = planAction({ slot: null, dateKey: null, planId: "7", state, testMode: false });
  assert.equal(quiet.reason, "quiet");
  assert.equal(quiet.checkAllClear, false);
});

test("slot dedupe is per Pacific date and all-clear is per plan", () => {
  const state = emptyState();
  assert.equal(wasSlotSent(state, "friday", "2026-11-20"), false);
  markSlotSent(state, "friday", "2026-11-20", "2026-11-21T04:05:00Z");
  assert.equal(wasSlotSent(state, "friday", "2026-11-20"), true);
  assert.equal(wasSlotSent(state, "friday", "2026-11-27"), false);
  assert.equal(wasSlotSent(state, "saturday", "2026-11-21"), false);

  assert.equal(wasAllClearSent(state, "99"), false);
  markAllClearSent(state, "99", "2026-11-21T04:06:00Z");
  assert.equal(wasAllClearSent(state, "99"), true);
  assert.equal(wasAllClearSent(state, "100"), false);
});

test("test mode cannot select production recipients, webhook, or service type", () => {
  assert.deepEqual(
    notificationRecipients({
      testMode: true,
      testEmail: "owner@example.com",
      emails: ["volunteer@example.com"],
    }),
    ["owner@example.com"]
  );
  assert.deepEqual(
    notificationRecipients({
      testMode: true,
      testEmail: "",
      emails: ["volunteer@example.com"],
    }),
    []
  );
  assert.deepEqual(
    notificationRecipients({
      testMode: false,
      testEmail: "owner@example.com",
      emails: ["sc@example.com", null, "tech@example.com"],
    }),
    ["sc@example.com", "tech@example.com"]
  );

  assert.equal(
    discordWebhookFor({
      testMode: true,
      productionWebhook: "https://discord.example/prod",
      testWebhook: "https://discord.example/test",
    }),
    "https://discord.example/test"
  );
  assert.equal(
    discordWebhookFor({
      testMode: true,
      productionWebhook: "https://discord.example/prod",
      testWebhook: "",
    }),
    ""
  );
  assert.equal(
    discordWebhookFor({
      testMode: false,
      productionWebhook: "https://discord.example/prod",
      testWebhook: "",
    }),
    "https://discord.example/prod"
  );

  assert.equal(
    serviceTypeFor({
      testMode: true,
      testServiceTypeId: "1846029",
      productionServiceTypeId: "live-sunday",
    }),
    "1846029"
  );
  assert.throws(() =>
    serviceTypeFor({
      testMode: true,
      testServiceTypeId: "  ",
      productionServiceTypeId: "live-sunday",
    })
  );
  assert.equal(
    serviceTypeFor({
      testMode: false,
      testServiceTypeId: "1846029",
      productionServiceTypeId: "resolved-live-id",
    }),
    "resolved-live-id"
  );

  assert.equal(resolveTestSlot("fri20"), "friday");
  assert.equal(resolveTestSlot("sat14"), "saturday");
  assert.equal(resolveTestSlot("poll"), "poll");
  assert.throws(() => resolveTestSlot("sun"));
});

test("test prefix is applied once", () => {
  const once = prefixTest("📋 VCBA Friday Status — Nov 29", "📋 VCBA Sunday Readiness");
  assert.equal(once.subject, "[TEST] 📋 VCBA Friday Status — Nov 29");
  assert.equal(once.body, "[TEST] 📋 VCBA Sunday Readiness");
  const twice = prefixTest(once.subject, once.body);
  assert.equal(twice.subject, once.subject);
  assert.equal(twice.body, once.body);
});

test("workflows select test or production and still read secrets", () => {
  const checker = fs.readFileSync(new URL("../.github/workflows/pco-checker.yml", import.meta.url), "utf8");
  const inspector = fs.readFileSync(new URL("../.github/workflows/pco-inspector.yml", import.meta.url), "utf8");
  assert.match(checker, /environment: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.test_mode == true && 'test' \|\| 'production' \}\}/);
  assert.match(checker, /secrets\.PCO_APP_ID/);
  assert.match(checker, /secrets\.DISCORD_WEBHOOK_TEST/);
  assert.match(checker, /secrets\.TEST_EMAIL \|\| vars\.TEST_EMAIL/);
  assert.match(inspector, /environment: production/);
  assert.match(inspector, /secrets\.PCO_APP_ID/);
  assert.match(inspector, /secrets\.PCO_SECRET/);
});

test("production service type is resolved by the exact live name", () => {
  assert.equal(PRODUCTION_SERVICE_TYPE_NAME, "Victory San Jose Service");

  const types = [
    { id: "11", attributes: { name: "Victory San Francisco Service" } },
    { id: "22", attributes: { name: "Victory San Jose Service" } },
    { id: "33", attributes: { name: "ZZ Test - Chat" } },
  ];
  assert.equal(resolveServiceTypeByName(types, PRODUCTION_SERVICE_TYPE_NAME), "22");

  assert.throws(
    () => resolveServiceTypeByName(types, "Victory San Jose"),
    /No Planning Center service type named "Victory San Jose"/
  );
  assert.throws(
    () => resolveServiceTypeByName([], PRODUCTION_SERVICE_TYPE_NAME),
    /No Planning Center service type named "Victory San Jose Service"/
  );
  assert.throws(
    () =>
      resolveServiceTypeByName(
        [
          { id: "22", attributes: { name: "Victory San Jose Service" } },
          { id: "44", attributes: { name: "Victory San Jose Service" } },
        ],
        PRODUCTION_SERVICE_TYPE_NAME
      ),
    /Multiple Planning Center service types named "Victory San Jose Service": 22, 44/
  );

  // Archived or deleted copies of the same name do not count as a second match.
  assert.equal(
    resolveServiceTypeByName(
      [
        { id: "22", attributes: { name: "Victory San Jose Service" } },
        { id: "55", attributes: { name: "Victory San Jose Service", archived_at: "2026-12-31T00:00:00Z" } },
        { id: "66", attributes: { name: "Victory San Jose Service", deleted_at: "2026-12-31T00:00:00Z" } },
      ],
      PRODUCTION_SERVICE_TYPE_NAME
    ),
    "22"
  );
  assert.throws(
    () =>
      resolveServiceTypeByName(
        [{ id: "55", attributes: { name: "Victory San Jose Service", archived_at: "2026-12-31T00:00:00Z" } }],
        PRODUCTION_SERVICE_TYPE_NAME
      ),
    /No Planning Center service type named "Victory San Jose Service"/
  );
});

test("service type list follows Planning Center next-page links", () => {
  assert.equal(nextServiceTypesPath(null), null);
  assert.equal(nextServiceTypesPath({}), null);
  assert.equal(
    nextServiceTypesPath({
      next: "https://api.planningcenteronline.com/services/v2/service_types?per_page=100&offset=100",
    }),
    "/service_types?per_page=100&offset=100"
  );
  assert.throws(
    () => nextServiceTypesPath({ next: "https://example.com/other" }),
    /unexpected next page URL/
  );
});

test("San Francisco with no plan this week is a quiet skip", () => {
  // Friday Jan 1 2027 PT. Coming Sunday is Jan 3. Next SF preview is Jan 17.
  const now = new Date("2027-01-02T04:05:00Z");
  assert.equal(comingSundayDateKey(now), "2027-01-03");

  const laterPreview = {
    id: "sf-jan17",
    attributes: { title: "Preview", sort_date: "2027-01-17T19:00:00Z" },
  };
  assert.equal(selectThisWeeksPlan([], now), null);
  assert.equal(selectThisWeeksPlan(null, now), null);
  assert.equal(selectThisWeeksPlan([laterPreview], now), null);

  // San Jose still treats an empty list as a missing plan outside year-end.
  assert.throws(() => selectUpcomingPlan([], now), /No upcoming plans found/);
});

test("San Francisco plan for this week's service is selected for checking", () => {
  const now = new Date("2027-01-15T20:05:00Z"); // Friday Jan 15 PT, coming Sunday Jan 17
  assert.equal(comingSundayDateKey(now), "2027-01-17");

  const thisSunday = {
    id: "sf-this",
    attributes: { title: "Preview", sort_date: "2027-01-17T19:00:00Z" },
  };
  const later = {
    id: "sf-later",
    attributes: { title: "Next preview", sort_date: "2027-02-21T19:00:00Z" },
  };
  assert.equal(selectThisWeeksPlan([thisSunday, later], now).id, "sf-this");

  // Sunday morning still belongs to that Sunday's service.
  const sundayMorning = new Date("2027-01-17T16:05:00Z"); // 8:05am PT
  assert.equal(comingSundayDateKey(sundayMorning), "2027-01-17");
  assert.equal(selectThisWeeksPlan([thisSunday], sundayMorning).id, "sf-this");
});

test("missing San Francisco service type is a warning, San Jose still fails", () => {
  const types = [{ id: "22", attributes: { name: "Victory San Jose Service" } }];

  const sf = lookupServiceTypeByName(types, SAN_FRANCISCO_SERVICE_TYPE_NAME, { required: false });
  assert.equal(sf.id, null);
  assert.match(sf.warning, /No Planning Center service type named "Victory San Francisco Service"/);

  assert.throws(
    () => lookupServiceTypeByName([], PRODUCTION_SERVICE_TYPE_NAME, { required: true }),
    /No Planning Center service type named "Victory San Jose Service"/
  );

  const found = lookupServiceTypeByName(
    [
      { id: "22", attributes: { name: "Victory San Jose Service" } },
      { id: "11", attributes: { name: "Victory San Francisco Service" } },
    ],
    SAN_FRANCISCO_SERVICE_TYPE_NAME,
    { required: false }
  );
  assert.equal(found.id, "11");
  assert.equal(found.warning, null);
});

test("alerts and subjects are labeled per location", () => {
  const friday = withLocationLabel(
    "San Jose",
    "📋 VCBA Friday Status — Jan 3",
    "📋 VCBA Sunday Readiness"
  );
  assert.equal(friday.subject, "📋 VCBA Friday Status — San Jose — Jan 3");
  assert.equal(friday.body, "San Jose\n📋 VCBA Sunday Readiness");

  const sf = withLocationLabel(
    "San Francisco",
    "📢 VCBA Saturday Final Check — Jan 17",
    "📋 VCBA Sunday Readiness — FINAL SWEEP"
  );
  assert.equal(sf.subject, "📢 VCBA Saturday Final Check — San Francisco — Jan 17");
  assert.match(sf.body, /^San Francisco\n/);

  const unlabeled = withLocationLabel("", "📋 VCBA Friday Status — Jan 3", "body");
  assert.equal(unlabeled.subject, "📋 VCBA Friday Status — Jan 3");
  assert.equal(unlabeled.body, "body");

  const state = emptyState();
  markSlotSent(state, "friday", "2027-01-15", "2027-01-16T04:05:00Z", "san-jose");
  assert.equal(wasSlotSent(state, "friday", "2027-01-15", "san-jose"), true);
  assert.equal(wasSlotSent(state, "friday", "2027-01-15", "san-francisco"), false);
  markSlotSent(state, "friday", "2027-01-15", "2027-01-16T04:06:00Z", "san-francisco");
  assert.equal(wasSlotSent(state, "friday", "2027-01-15", "san-francisco"), true);
});

test("checker no longer uses UTC getDay to pick the message", () => {
  const src = fs.readFileSync(new URL("./pco-checker.js", import.meta.url), "utf8");
  const inspector = fs.readFileSync(new URL("./pco-inspector.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /getDay\s*\(/);
  assert.match(src, /resolveSchedule/);
  assert.match(src, /selectUpcomingPlan/);
  assert.match(src, /selectThisWeeksPlan/);
  assert.match(src, /Year-end break after December 24/);
  assert.match(src, /getPlanItems\(plan\.id\)/);
  assert.match(src, /PCO_TEST_SERVICE_TYPE_ID/);
  assert.match(src, /DISCORD_WEBHOOK_TEST/);
  assert.match(src, /prefixTest/);
  assert.match(src, /Victory San Francisco Service|SAN_FRANCISCO_SERVICE_TYPE_NAME|LOCATIONS/);
  assert.match(src, /no plan for this week's service — skipping/);
  assert.match(src, /withLocationLabel/);
  assert.doesNotMatch(src, /1723712/);
  assert.doesNotMatch(inspector, /1723712/);
  assert.match(inspector, /PRODUCTION_SERVICE_TYPE_NAME/);
  assert.doesNotMatch(src, /\/tmp\/vcba_allclear_/);
});
