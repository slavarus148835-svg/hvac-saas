import assert from "node:assert/strict";
import { adminStatsRange, computeAdminTelegramStats, formatAdminTelegramStats, formatAdminTelegramOverview } from "../lib/server/adminTelegramStats";
import type { UserRecord } from "../lib/server/statsPaidUser";

const now = Date.parse("2026-12-17T19:00:00Z");
const ms = Date.parse;
const [start, end] = adminStatsRange("yesterday", now);
assert.equal(start, ms("2026-12-15T21:00:00Z"));
assert.equal(end, ms("2026-12-16T21:00:00Z"));
assert.equal(adminStatsRange("week", now)[0], ms("2026-12-09T21:00:00Z"));
assert.equal(adminStatsRange("today", now)[0], end);
const user = (id: string, value: UserRecord) => ({ id, data: () => value });
const old = ms("2026-11-01T10:00:00Z");
const future = ms("2026-12-30T00:00:00Z");
const bank = (orderId: string, confirmedAt: number) => ({ orderId, source: "webhook", confirmedAt });
const docs = [
  user("active-trial", { plan: "trial", createdAt: start, trialEndsAt: future, firstCalculationAt: end, telegramUserId: 123 }),
  user("expired-trial", { plan: "trial", createdAt: old, trialEndsAt: now }),
  user("past-subscriber", { plan: "standard", createdAt: old, paidUntil: now, lastPaymentConfirmed: bank("past", start) }),
  user("current-subscriber", { plan: "standard", createdAt: old, paidUntil: future, lastPaymentConfirmed: bank("current", end) }),
  user("other-access", { plan: "standard", createdAt: old, paidUntil: future, lastPaymentConfirmed: { orderId: "manual_recovery_intent_bug", source: "debug_grant_paid_access_recovery", confirmedAt: start } }),
  user("six-days-back", { plan: "trial", createdAt: ms("2026-12-11T00:00:00Z"), trialEndsAt: future }),
  user("at-yesterday-end", { plan: "trial", createdAt: end, trialEndsAt: future, blocked: true }),
  user("tg_123", { createdAt: start }),
  user("merged", { createdAt: start, mergedIntoUid: "active-trial" }),
  user("provision", { createdAt: start, isProvisionUser: true }),
];
const daily = computeAdminTelegramStats(docs, "yesterday", now);
assert.deepEqual(daily, {
  total: 7, telegram: 1, calculated: 1, registrations: 1, firstCalculations: 0,
  recentPayers: 1, bankPayers: 2, activePaid: 1, otherTimedPaid: 1,
  activeTrial: 2, endedTrial: 4, endedTrialBankPayers: 2, pendingTrial: 2,
});
assert.equal(computeAdminTelegramStats(docs, "week", now).registrations, 2);
assert.equal(computeAdminTelegramStats(docs, "today", now).recentPayers, 1);
assert.doesNotMatch(formatAdminTelegramStats("yesterday", daily), /NaN|Infinity|Конверсия за вчера/);
const overview = formatAdminTelegramOverview(docs, now);
assert.match(overview, /Сегодня: 1 \/ 1 \/ 1/);
assert.match(overview, /Вчера: 1 \/ 0 \/ 1/);
assert.match(overview, /7 полных дней: 2 \/ 0 \/ 1/);
console.log("Telegram report fixture tests passed");
