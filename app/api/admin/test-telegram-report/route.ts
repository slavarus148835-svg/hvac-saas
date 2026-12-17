import { NextResponse } from "next/server";
import { buildAdminTelegramStats } from "@/lib/server/adminTelegramStats";
import { getAdminDb } from "@/lib/firebaseAdmin";
import { requireCronSecret } from "@/lib/server/requireCronSecret";

export const runtime = "nodejs";

// Authenticated, read-only diagnostic; only /stat sends reports to Telegram.
export async function GET(req: Request) {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  const db = getAdminDb();
  if (!db) return NextResponse.json({ error: "firestore_admin_unavailable" }, { status: 503 });
  try {
    const report = await buildAdminTelegramStats(db);
    return NextResponse.json({ ok: true, ...report }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[admin-telegram-stats] build failed", e);
    return NextResponse.json({ error: "stats_unavailable" }, { status: 503 });
  }
}
