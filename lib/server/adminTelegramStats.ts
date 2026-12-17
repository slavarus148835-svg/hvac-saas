import type { Firestore } from "firebase-admin/firestore";
import { PRICING_FS } from "@/lib/pricingFirestorePaths";
import { firestoreTimeToMs, getTrialEndMsFromRecord } from "@/lib/server/firestoreTimeMs";
import { isStatsExcludedTelegramProvisionUid } from "@/lib/server/statsExcludeTelegramProvisionUid";
import {
  getConfirmedBankPaymentEventMs, userHasConfirmedBankPayment,
  userHasActiveConfirmedBankSubscription, formatRubForTelegram,
  MONTHLY_SUBSCRIPTION_PRICE_RUB, type UserRecord,
} from "@/lib/server/statsPaidUser";

export type AdminStatsPeriod = "today" | "yesterday" | "week";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MSK = 3 * HOUR;
const PERIOD_LABEL = {
  today: "Сегодня", yesterday: "Вчера", week: "Последние 7 полных дней",
} as const;

export function adminStatsRange(period: AdminStatsPeriod, now: number) {
  const midnight = Math.floor((now + MSK) / DAY) * DAY - MSK;
  if (period === "today") return [midnight, now] as const;
  return [midnight - (period === "week" ? 7 : 1) * DAY, midnight] as const;
}

export function computeAdminTelegramStats(
  users: Iterable<{ id: string; data(): UserRecord }>,
  period: AdminStatsPeriod,
  now: number,
) {
  const [start, end] = adminStatsRange(period, now);
  const inPeriod = (at: number) => at > 0 && at >= start && at < end;
  const stats = {
    total: 0, telegram: 0, calculated: 0, registrations: 0, firstCalculations: 0,
    recentPayers: 0, bankPayers: 0, activePaid: 0, otherTimedPaid: 0,
    activeTrial: 0, endedTrial: 0, endedTrialBankPayers: 0,
  };
  for (const doc of users) {
    const u = doc.data();
    if (isStatsExcludedTelegramProvisionUid(doc.id) || u.isMergedDuplicate === true ||
        u.isProvisionUser === true || u.provisionStatus === "merged" ||
        (typeof u.mergedIntoUid === "string" && u.mergedIntoUid.trim())) continue;
    const created = firestoreTimeToMs(u.createdAt);
    const calculated = firestoreTimeToMs(u.firstCalculationAt);
    const bank = userHasConfirmedBankPayment(u);
    const hasTimedAccess = firestoreTimeToMs(u.paidUntil) > now && !u.blocked;
    const trialEnds = getTrialEndMsFromRecord(u);
    stats.total++;
    if (/^\d+$/.test(String(u.telegramUserId ?? "")) ||
        /^\d+$/.test(String(u.telegramId ?? ""))) stats.telegram++;
    if (calculated > 0 && calculated <= now) stats.calculated++;
    if (inPeriod(created)) stats.registrations++;
    if (inPeriod(calculated)) stats.firstCalculations++;
    if (bank) {
      stats.bankPayers++;
      if (inPeriod(getConfirmedBankPaymentEventMs(u))) stats.recentPayers++;
    }
    if (!u.blocked && userHasActiveConfirmedBankSubscription(u, now)) stats.activePaid++;
    if (hasTimedAccess && !bank) stats.otherTimedPaid++;
    if (trialEnds > now && u.plan === "trial" && !u.blocked && !hasTimedAccess) {
      stats.activeTrial++;
    } else if (trialEnds > 0 && trialEnds <= now) {
      stats.endedTrial++;
      if (bank) stats.endedTrialBankPayers++;
    }
  }
  return stats;
}

export function formatAdminTelegramStats(
  period: AdminStatsPeriod,
  s: ReturnType<typeof computeAdminTelegramStats>,
): string {
  const pct = (n: number, d: number) =>
    d ? (100 * n / d).toFixed(2) + "%" : "—";
  return [
    "📊 HVAC-SaaS · " + PERIOD_LABEL[period] + " (МСК)",
    "👥 Новые регистрации: " + s.registrations,
    "🧮 Сделали первый расчёт: " + s.firstCalculations,
    "💳 Пользователи, чья последняя подтверждённая оплата в этом периоде: " + s.recentPayers,
    "",
    "📊 Всего по базе",
    "• Пользователи: " + s.total + " · с Telegram: " + s.telegram,
    "• Сделали расчёт: " + s.calculated + " (" + pct(s.calculated, s.total) + ")",
    "• Активные триалы: " + s.activeTrial + " · завершённые: " + s.endedTrial,
    "• Есть подтверждённая оплата Т-Банка: " + s.bankPayers,
    "• Активные банковские подписки: " + s.activePaid,
    "• Действующий доступ по сроку без подтверждённой оплаты: " + s.otherTimedPaid,
    "• Среди завершённых триалов с подтверждённой оплатой: " +
      s.endedTrialBankPayers + " из " + s.endedTrial + " (" +
      pct(s.endedTrialBankPayers, s.endedTrial) + ")",
    "• Оценка MRR по месячному тарифу: " +
      formatRubForTelegram(s.activePaid * MONTHLY_SUBSCRIPTION_PRICE_RUB),
  ].join("\n");
}

export async function buildAdminTelegramStats(
  db: Firestore,
  period: AdminStatsPeriod,
  now = Date.now(),
) {
  const snap = await db.collection(PRICING_FS.users).select(
    "isMergedDuplicate", "isProvisionUser", "provisionStatus", "mergedIntoUid",
    "createdAt", "firstCalculationAt", "telegramUserId", "telegramId",
    "plan", "blocked", "trialStartedAt", "trialEndsAt", "trialDays",
    "paidUntil", "lastPaymentConfirmed",
  ).get();
  return { text: formatAdminTelegramStats(period, computeAdminTelegramStats(snap.docs, period, now)), reads: snap.size };
}
