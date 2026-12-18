import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { BEGET_SENDER, MAIL_DISPLAY_NAME, begetSmtpEnabled, begetSmtpConfigured, createBegetSmtpTransporter } from "@/lib/server/begetSmtp";

export const runtime = "nodejs";
export const maxDuration = 60;

// Temporary, fixed-recipient SMTP check. No customer data or verification codes.
export async function POST(req: Request) {
  const expected = process.env.INTERNAL_DEBUG_SECRET?.trim() || "";
  const provided = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const a = Buffer.from(expected), b = Buffer.from(provided);
  if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({error:"unauthorized"}, {status:401});
  }
  if (begetSmtpEnabled()) return NextResponse.json({error:"test_disabled"}, {status:409});
  if (!begetSmtpConfigured()) return NextResponse.json({error:"missing_credential"}, {status:503});
  const transporter = createBegetSmtpTransporter();
  try {
    await transporter.verify();
    const info = await transporter.sendMail({
      from: { name: MAIL_DISPLAY_NAME, address: BEGET_SENDER },
      to: "support@taneevclimate.ru",
      subject: "TANEEV.CLIMATE - SMTP test",
      text: "Test message from TANEEV.CLIMATE. Beget SMTP connection check; not a verification code.",
    });
    const accepted = info.accepted.includes("support@taneevclimate.ru");
    return NextResponse.json({ok:accepted, accepted, from:BEGET_SENDER, recipient:"support@taneevclimate.ru"}, {status:accepted ? 200 : 502});
  } catch(error) {
    const e = error as { code?: string; responseCode?: number };
    return NextResponse.json({ok:false, error:typeof e.code==="string" ? e.code : "send_failed", responseCode:typeof e.responseCode==="number" ? e.responseCode : null}, {status:502});
  } finally {
    transporter.close();
  }
}
