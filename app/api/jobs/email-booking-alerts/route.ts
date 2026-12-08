import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { emailBookingAlertSecret } from "@/features/notifications/email-booking-alert";
import { runEmailBookingAlerts } from "@/features/notifications/email-booking-job";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const secret = emailBookingAlertSecret();
  if (!secret) return NextResponse.json({ ok: false }, { status: 503 });
  const received = Buffer.from(request.headers.get("x-clinical-job-secret") ?? "");
  const expected = Buffer.from(secret);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  try {
    const result = await runEmailBookingAlerts();
    return NextResponse.json({ ok: result.attentionRequired === 0, result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "Email booking alert job requires attention." }, { status: 503 });
  }
}
