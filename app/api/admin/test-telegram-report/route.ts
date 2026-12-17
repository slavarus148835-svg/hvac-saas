import { NextResponse } from "next/server";
import { buildAdminTelegramStats } from "@/lib/server/adminTelegramStats";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireCronSecret } from "@/lib/server/requireCronSecret";
import { sendTelegramMessage } from "@/lib/server/sendTelegramMessage";

export const runtime = "nodejs";

/** Ручная проверка: отчёт за сегодня в ADMIN_TELEGRAM_CHAT_ID. */
export async function GET(req: Request) {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const adminChat = String(process.env.ADMIN_TELEGRAM_CHAT_ID ?? "").trim();
  if (!adminChat) {
    return NextResponse.json({ error: "admin_telegram_chat_id_missing" }, { status: 503 });
  }

  const db = getAdminDb();
  if (!db) return NextResponse.json({ error: "firestore_admin_unavailable" }, { status: 503 });
  let text: string;
  try {
    ({ text } = await buildAdminTelegramStats(db, "today"));
  } catch (e) {
    console.error("[admin-telegram-stats] build failed", e);
    return NextResponse.json({ error: "stats_unavailable" }, { status: 503 });
  }
  const send = await sendTelegramMessage(adminChat, text);
  if (!send.ok) {
    console.error("[admin/test-telegram-report] send failed", send.error);
    return NextResponse.json({ ok: false, error: send.error }, { status: 502 });
  }
  return NextResponse.json({ ok: true, period: "today" });
}
