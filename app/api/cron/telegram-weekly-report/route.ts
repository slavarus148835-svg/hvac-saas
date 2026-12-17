import { NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/server/requireCronSecret";

export const runtime = "nodejs";

// Kept for older scheduled callers; never sends Telegram statistics.
export async function GET(req: Request) {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, skipped: true, reason: "stat_command_only" });
}
