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
    activeTrial: 0, endedTrial: 0, endedTrialBankPayers: 0, pendingTrial: 0,
  };
  for (const doc of users) {
    const u = doc.data();
    if (isStatsExcludedTelegramProvisionUid(doc.id) || u.isMergedDuplicate === true ||
        u.isProvisionUser === true || u.provisionStatus === "merged" ||
        (typeof u.mergedIntoUid === "string" && u.mergedIntoUid.trim())) continue;
    const created = firestoreTimeToMs(u.createdAt);
    const calculated = firestoreTimeToMs(u.firstCalculationAt);
    const bank = userHasConfirmedBankPayment(u);
    const hasTimedAccess = (u.plan === "standard" || u.plan === "pro") && firestoreTimeToMs(u.paidUntil) > now && !u.blocked;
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
    if (hasTimedAccess && userHasActiveConfirmedBankSubscription(u, now)) stats.activePaid++;
    if (hasTimedAccess && !bank) stats.otherTimedPaid++;
    if (trialEnds > now && u.plan === "trial" && !u.blocked && !hasTimedAccess) {
      stats.activeTrial++;
      if (firestoreTimeToMs(u.trialStartedAt) <= 0) stats.pendingTrial++;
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

export function formatAdminTelegramOverview(
  users: Array<{ id: string; data(): UserRecord }>,
  now: number,
): string {
  const today = computeAdminTelegramStats(users, "today", now);
  const yesterday = computeAdminTelegramStats(users, "yesterday", now);
  const week = computeAdminTelegramStats(users, "week", now);
  const time = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short",
  }).format(now);
  const pct = (n: number, d: number) => d ? (100 * n / d).toFixed(2) + "%" : "—";
  const period = (name: string, s: typeof today) =>
    name + ": " + s.registrations + " / " + s.firstCalculations + " / " + s.recentPayers;
  return [
    "📊 HVAC-SaaS · " + time + " МСК",
    "",
    "👥 Пользователи",
    "• Всего зарегистрированных профилей: " + today.total,
    "• Привязали Telegram: " + today.telegram,
    "• Сделали расчёт: " + today.calculated + " (" + pct(today.calculated, today.total) + ")",
    "",
    "⏳ Пробный период",
    "• Действующий: " + today.activeTrial + " (из них не начат: " + today.pendingTrial + ")",
    "• Срок истёк: " + today.endedTrial,
    "• Из них без подтверждённой оплаты: " + (today.endedTrial - today.endedTrialBankPayers),
    "",
    "💳 Подписки и доступ",
    "• Пользователи с подтверждённой оплатой Т-Банка: " + today.bankPayers,
    "• Действующие банковские подписки: " + today.activePaid,
    "• Действующий доступ без подтверждённой оплаты: " + today.otherTimedPaid,
    "• Действующий доступ по плану (включая триал): " + (today.activeTrial + today.activePaid + today.otherTimedPaid),
    "• Доля с оплатой среди истёкших триалов: " + pct(today.endedTrialBankPayers, today.endedTrial),
    "• Оценка MRR: " + formatRubForTelegram(today.activePaid * MONTHLY_SUBSCRIPTION_PRICE_RUB),
    "",
    "📈 Динамика: регистрации / первые расчёты / плательщики",
    period("Сегодня", today),
    period("Вчера", yesterday),
    period("7 полных дней", week),
    "",
    "Плательщики за период — по последней подтверждённой оплате пользователя; не число транзакций.",
  ].join("\n");
}

// Only an explicit administrator request uses this bounded, projected read.
const MAX_STATS_PROFILES = 1000;
export async function buildAdminTelegramStats(db: Firestore, now = Date.now()) {
  const snap = await db.collection(PRICING_FS.users).select(
    "isMergedDuplicate", "isProvisionUser", "provisionStatus", "mergedIntoUid",
    "createdAt", "firstCalculationAt", "telegramUserId", "telegramId",
    "plan", "blocked", "trialStartedAt", "trialEndsAt", "trialDays",
    "paidUntil", "lastPaymentConfirmed",
  ).limit(MAX_STATS_PROFILES + 1).get();
  if (snap.size > MAX_STATS_PROFILES) throw new Error("STAT_PROFILE_LIMIT_EXCEEDED");
  return { text: formatAdminTelegramOverview(snap.docs, now), reads: snap.size };
}
