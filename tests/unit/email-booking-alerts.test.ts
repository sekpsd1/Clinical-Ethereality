import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookingConfirmationMetadata } from "@/features/notifications/booking-confirmation-metadata";
import { runEmailBookingAlerts } from "@/features/notifications/email-booking-job";
import { fingerprintEmailAlert, type EmailBookingAlert } from "@/features/notifications/email-booking-alert";
import { POST } from "@/app/api/jobs/email-booking-alerts/route";
import { NextRequest } from "next/server";

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  consultation: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  staffBookingEmailRecipient: { findMany: vi.fn() },
  notification: { updateMany: vi.fn() }
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const now = new Date("2030-01-01T10:00:00Z");
const startsAt = new Date("2030-01-01T16:45:00Z");
const secret = "test-only-secret-at-least-32-chars";
const booking = {
  consultationId: "private-booking-id", patientId: "private-patient-id", doctorId: "doctor-1",
  doctorUserId: "doc-user", scheduledAt: startsAt, bookedDurationMinutes: 30
};
const doctorMailbox = "doctor@example.invalid";
const adminMailbox = "admin@example.invalid";
const lineMarker = { status: "pending", untouched: true };
const fetchMock = vi.fn<typeof fetch>();
let metadata: { consultationId: string; lineBookingAlert: typeof lineMarker; emailBookingAlert: EmailBookingAlert };

function directory(doctor: string | null = doctorMailbox, admin: string | null = adminMailbox) {
  db.staffBookingEmailRecipient.findMany.mockResolvedValue([
    { key: `doctor:${booking.doctorUserId}`, userId: booking.doctorUserId, email: doctor },
    { key: "admin", userId: "admin-user", email: admin }
  ]);
  vi.stubEnv("EMAIL_BOOKING_ALERT_RECIPIENTS", JSON.stringify({
    doctors: { [booking.doctorUserId]: doctor }, admin: { userId: "admin-user", email: admin }
  }));
}

function enqueue() {
  const { emailBookingAlert } = bookingConfirmationMetadata(booking, now);
  if (!emailBookingAlert) throw new Error("No synthetic marker");
  metadata = { consultationId: booking.consultationId, lineBookingAlert: { ...lineMarker }, emailBookingAlert };
}

function currentBooking(status = "scheduled", paymentStatus = "verified") {
  return {
    status, doctorId: booking.doctorId, scheduledAt: startsAt, bookedDurationMinutes: 30,
    doctor: { userId: booking.doctorUserId, status: "approved" }, payment: { status: paymentStatus },
    patient: { fullName: "Synthetic Patient", symptoms: "Synthetic Health Detail" },
    slip: "Synthetic Private Slip"
  };
}

function accepted() {
  return Response.json({ id: "synthetic-provider-email-id" });
}

function retryTime() {
  return new Date(metadata.emailBookingAlert.nextAttemptAt + 1);
}

function sent() {
  return fetchMock.mock.calls.map(([url, options]) => ({
    url, key: new Headers(options?.headers).get("Idempotency-Key"), payload: JSON.parse(String(options?.body))
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("ENABLE_EMAIL_BOOKING_ALERTS", "true");
  vi.stubEnv("EMAIL_BOOKING_ALERT_MODE", "all");
  vi.stubEnv("EMAIL_BOOKING_ALERT_JOB_SECRET", secret);
  vi.stubEnv("ENABLE_LINE_BOOKING_ALERTS", "false");
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("EMAIL_FROM", "sender@example.invalid");
  vi.stubEnv("RESEND_API_KEY", "mock-only");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://clinic.example.invalid");
  directory();
  enqueue();
  db.$queryRaw.mockImplementation(async (_strings, timestamp: number, mode: string, scope: string | null) => {
    const alert = metadata.emailBookingAlert;
    return alert.status !== "done" && alert.nextAttemptAt <= timestamp && alert.mode === mode &&
      (!scope || scope === metadata.consultationId)
      ? [{ id: "notice", userId: booking.doctorUserId, metadataJson: JSON.stringify(metadata) }] : [];
  });
  db.notification.updateMany.mockImplementation(async ({ where, data }) => {
    if (JSON.stringify(metadata) !== JSON.stringify(where.metadataJson.equals)) return { count: 0 };
    metadata = structuredClone(data.metadataJson);
    return { count: 1 };
  });
  db.consultation.findUnique.mockResolvedValue(currentBooking());
  db.user.findUnique.mockImplementation(async ({ where }) => ({
    status: "active", role: where.id === booking.doctorUserId ? "doctor" : "admin", email: "unverified@example.invalid"
  }));
  fetchMock.mockImplementation(async () => accepted());
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("confirmed consultation email worker", () => {
  it("sends once to each approved role with Bangkok dates across midnight and private links", async () => {
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 2, attentionRequired: 0 });
    expect(await runEmailBookingAlerts(retryTime())).toMatchObject({ claimed: 0, accepted: 0 });
    const messages = sent();
    expect(messages.map(({ payload }) => payload.to)).toEqual([[doctorMailbox], [adminMailbox]]);
    expect(messages[0].url).toBe("https://api.resend.com/emails");
    expect(messages[0].key).not.toBe(messages[1].key);
    expect(messages[0].payload.text).toContain("https://clinic.example.invalid/doctor/consultations");
    expect(messages[1].payload.text).toContain("https://clinic.example.invalid/admin/schedules");
    for (const { payload } of messages) {
      expect(payload.subject).toBe("แจ้งยืนยันนัดปรึกษา");
      expect(payload.text).toContain("1 มกราคม 2573 เวลา 23:45");
      expect(payload.text).toContain("2 มกราคม 2573 เวลา 00:15");
      expect(JSON.stringify(payload)).not.toMatch(/private-|Synthetic|unverified@/);
    }
    expect(JSON.stringify(metadata)).not.toMatch(/example\.invalid|synthetic-provider-email-id/);
    expect(metadata.lineBookingAlert).toEqual(lineMarker);
  });

  it.each(["doctor", "admin"])("retries an ambiguous %s result with the same key and payload only", async (role) => {
    if (role === "admin") fetchMock.mockResolvedValueOnce(accepted());
    fetchMock.mockRejectedValueOnce(new DOMException("Mock provider timeout", "TimeoutError"));
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1, deferred: 1 });
    const retryRequest = sent()[role === "doctor" ? 0 : 1];
    expect(await runEmailBookingAlerts(retryTime())).toMatchObject({ accepted: 1, deferred: 0 });
    expect(sent()).toHaveLength(3);
    expect(sent()[2]).toEqual(retryRequest);
  });

  it("pins credentials and content after an ambiguous send", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await runEmailBookingAlerts(now);
    vi.stubEnv("EMAIL_FROM", "replacement@example.invalid");
    expect(await runEmailBookingAlerts(retryTime())).toMatchObject({ accepted: 0, attentionRequired: 1 });
    expect(sent()).toHaveLength(2);
    expect(metadata.emailBookingAlert.recipients.doctor.error).toBe("request_changed");
    expect(metadata.emailBookingAlert.recipients.admin.status).toBe("accepted");
  });

  it("fails only the missing or invalid recipient and uses no profile fallback", async () => {
    directory(null, adminMailbox);
    enqueue();
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1, attentionRequired: 1 });
    expect(sent()[0].payload.to).toEqual([adminMailbox]);
    directory(doctorMailbox, "invalid address");
    enqueue();
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1, attentionRequired: 1 });
    expect(sent()[1].payload.to).toEqual([doctorMailbox]);
  });

  it("uses staff settings for new jobs and rechecks the current role", async () => {
    vi.stubEnv("EMAIL_BOOKING_ALERT_RECIPIENTS", "{}");
    db.user.findUnique.mockResolvedValueOnce({ status: "suspended", role: "doctor" });
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1, attentionRequired: 1 });
    expect(sent().map(({ payload }) => payload.to)).toEqual([[adminMailbox]]);
    expect(metadata.emailBookingAlert).toMatchObject({ version: 2, recipientsBound: true });
  });

  it("pins both staff recipients at first claim and does not reroute a pending recipient", async () => {
    fetchMock.mockRejectedValueOnce(new DOMException("Mock provider timeout", "TimeoutError"));
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1, deferred: 1 });
    directory("changed@example.invalid", adminMailbox);
    expect(await runEmailBookingAlerts(retryTime())).toMatchObject({ accepted: 0, attentionRequired: 1 });
    expect(metadata.emailBookingAlert.recipients.doctor.error).toBe("recipient_ineligible");
    expect(sent()).toHaveLength(2);
  });

  it("keeps previously queued version-one jobs pinned to their environment directory", async () => {
    const alert = metadata.emailBookingAlert;
    alert.version = 1;
    delete alert.recipientsBound;
    alert.recipients.doctor.mailboxFingerprint = fingerprintEmailAlert(secret, "mailbox", doctorMailbox);
    alert.recipients.admin.userId = "admin-user";
    alert.recipients.admin.mailboxFingerprint = fingerprintEmailAlert(secret, "mailbox", adminMailbox);
    db.staffBookingEmailRecipient.findMany.mockRejectedValue(new Error("Staff directory unavailable"));
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 2, attentionRequired: 0 });
    expect(db.staffBookingEmailRecipient.findMany).not.toHaveBeenCalled();
  });

  it("deduplicates a shared configured mailbox by case", async () => {
    directory(doctorMailbox, doctorMailbox.toUpperCase());
    enqueue();
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1 });
    expect(metadata.emailBookingAlert.recipients.admin.error).toBe("duplicate_recipient");
  });

  it.each([
    ["pending_payment", "pending_review"], ["scheduled", "rejected"], ["reschedule_required", "verified"]
  ])("does not send for booking %s and payment %s", async (status, payment) => {
    db.consultation.findUnique.mockResolvedValue(currentBooking(status, payment));
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 0 });
    expect(sent()).toHaveLength(0);
  });

  it("does not send for a stale slot or after its deadline", async () => {
    db.consultation.findUnique.mockResolvedValue({ ...currentBooking(), scheduledAt: new Date(startsAt.getTime() + 60_000) });
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 0 });
    enqueue();
    expect(await runEmailBookingAlerts(startsAt)).toMatchObject({ accepted: 0, attentionRequired: 1 });
    expect(sent()).toHaveLength(0);
  });

  it("lets a single worker claim the lease while preserving LINE metadata", async () => {
    const runs = await Promise.all([runEmailBookingAlerts(now), runEmailBookingAlerts(now)]);
    expect(runs.reduce((count, run) => count + run.claimed, 0)).toBe(1);
    expect(sent()).toHaveLength(2);
    expect(metadata.lineBookingAlert).toEqual(lineMarker);
  });

  it("leaves concurrent LINE changes intact and retries with the same request after a lost save", async () => {
    fetchMock.mockImplementationOnce(async () => {
      metadata.lineBookingAlert.status = "accepted";
      return accepted();
    });
    await runEmailBookingAlerts(now);
    expect(sent()).toHaveLength(1);
    await runEmailBookingAlerts(retryTime());
    expect(sent()).toHaveLength(3);
    expect(sent()[0]).toEqual(sent()[1]);
    expect(metadata.lineBookingAlert.status).toBe("accepted");
  });

  it("handles a permanent provider error without leaking its body into state", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ name: "validation_error", message: "private provider diagnostic" }, { status: 422 }));
    expect(await runEmailBookingAlerts(now)).toMatchObject({ accepted: 1, attentionRequired: 1 });
    expect(metadata.emailBookingAlert.recipients.doctor.error).toBe("provider_failed");
    expect(JSON.stringify(metadata)).not.toContain("private provider diagnostic");
    expect(await runEmailBookingAlerts(retryTime())).toMatchObject({ claimed: 0 });
  });

  it("is disabled by default and isolates test bookings from all-mode", async () => {
    vi.stubEnv("ENABLE_EMAIL_BOOKING_ALERTS", undefined);
    expect(bookingConfirmationMetadata(booking, now)).toEqual({});
    expect(await runEmailBookingAlerts(now)).toMatchObject({ disabled: true });
    expect(db.$queryRaw).not.toHaveBeenCalled();
    vi.stubEnv("ENABLE_EMAIL_BOOKING_ALERTS", "true");
    vi.stubEnv("EMAIL_BOOKING_ALERT_MODE", "test");
    expect(bookingConfirmationMetadata(booking, now)).toEqual({});
    vi.stubEnv("EMAIL_BOOKING_ALERT_TEST_CONSULTATION_ID", booking.consultationId);
    expect(bookingConfirmationMetadata({ ...booking, consultationId: "other" }, now)).toEqual({});
    enqueue();
    vi.stubEnv("EMAIL_BOOKING_ALERT_MODE", "all");
    expect(await runEmailBookingAlerts(now)).toMatchObject({ claimed: 0 });
    expect(sent()).toHaveLength(0);
  });

  it("requires the separate job secret before accessing the database", async () => {
    const request = new NextRequest("https://clinic.example.invalid/api/jobs/email-booking-alerts", { method: "POST" });
    expect((await POST(request)).status).toBe(401);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    vi.stubEnv("EMAIL_BOOKING_ALERT_JOB_SECRET", "");
    expect((await POST(request)).status).toBe(503);
  });
});
