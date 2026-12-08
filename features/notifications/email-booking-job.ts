import type { Notification, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getBookedConsultationDurationMinutes } from "@/features/consultations/duration-policy";
import { sendResendBookingEmail } from "@/lib/notifications/resend-booking-alert";
import {
  emailBookingAlertSchema, emailBookingAlertSecret, fingerprintEmailAlert, getEmailBookingRecipients,
  getEmailBookingScope, parseAlertMailbox, type EmailBookingAlert
} from "./email-booking-alert";
import { formatBookingAlertSchedule } from "./line-booking-alert";
import { getStaffBookingEmailRecipients } from "./staff-booking-email-recipients";

const leaseMs = 60_000;
const recipientRoles = ["doctor", "admin"] as const;

function readMetadata(value: Prisma.JsonValue): Prisma.JsonObject | null {
  // Prisma raw queries return JSON as text on MariaDB.
  try {
    const parsed: Prisma.JsonValue = typeof value === "string" ? JSON.parse(value) : value;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function saveAlert(id: string, previous: Prisma.JsonObject, alert: EmailBookingAlert) {
  // Preserve concurrent LINE changes with full JSON compare-and-swap. Keep a detached snapshot.
  const next = JSON.parse(JSON.stringify({ ...previous, emailBookingAlert: alert })) as Prisma.JsonObject;
  const changed = await prisma.notification.updateMany({
    where: { id, metadataJson: { equals: previous } },
    data: { metadataJson: next }
  });
  return changed.count === 1 ? next : null;
}

async function getCurrentBooking(consultationId: string, alert: EmailBookingAlert) {
  const consultation = await prisma.consultation.findUnique({
    where: { id: consultationId },
    select: {
      status: true, doctorId: true, scheduledAt: true, bookedDurationMinutes: true,
      doctor: { select: { userId: true, status: true } }, payment: { select: { status: true } }
    }
  });
  return consultation?.status === "scheduled" && consultation.payment?.status === "verified" &&
    consultation.doctorId === alert.doctorId && consultation.doctor.status === "approved" &&
    consultation.scheduledAt?.toISOString() === alert.scheduledAt &&
    getBookedConsultationDurationMinutes(consultation.bookedDurationMinutes) === alert.durationMinutes
    ? consultation : null;
}

export async function runEmailBookingAlerts(now = new Date()) {
  const startedAt = Date.now();
  const currentTime = () => now.getTime() + Date.now() - startedAt;
  const result = { disabled: false, claimed: 0, accepted: 0, deferred: 0, attentionRequired: 0 };
  const scope = getEmailBookingScope();
  if (!scope) return { ...result, disabled: true };
  const secret = emailBookingAlertSecret();
  const from = parseAlertMailbox(process.env.EMAIL_FROM);
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const origin = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "");
  if (!secret || process.env.EMAIL_PROVIDER !== "resend" || !from || !apiKey ||
    origin.protocol !== "https:" || origin.username || origin.password) throw new Error("Email booking alerts are not configured.");

  const jobs = await prisma.$queryRaw<Pick<Notification, "id" | "metadataJson" | "userId">[]>`
    SELECT id, metadataJson, userId
    FROM Notification
    WHERE channel = 'in_app' AND type = 'consultation'
      AND JSON_EXTRACT(metadataJson, '$.emailBookingAlert.version') IN (1, 2)
      AND JSON_TYPE(JSON_EXTRACT(metadataJson, '$.emailBookingAlert.nextAttemptAt')) IN ('INTEGER', 'UNSIGNED INTEGER')
      AND CAST(JSON_UNQUOTE(JSON_EXTRACT(metadataJson, '$.emailBookingAlert.nextAttemptAt')) AS UNSIGNED) <= ${now.getTime()}
      AND JSON_UNQUOTE(JSON_EXTRACT(metadataJson, '$.emailBookingAlert.status')) IN ('pending', 'processing')
      AND JSON_UNQUOTE(JSON_EXTRACT(metadataJson, '$.emailBookingAlert.mode')) = ${scope.mode}
      AND (${scope.consultationId} IS NULL OR JSON_UNQUOTE(JSON_EXTRACT(metadataJson, '$.consultationId')) = ${scope.consultationId})
    ORDER BY createdAt, id
    LIMIT 2
  `;

  for (const job of jobs) {
    const metadata = readMetadata(job.metadataJson);
    const parsed = emailBookingAlertSchema.safeParse(metadata?.emailBookingAlert);
    if (!metadata || !parsed.success || typeof metadata.consultationId !== "string") {
      result.attentionRequired++;
      continue;
    }

    const alert = parsed.data;
    const consultationId = metadata.consultationId;
    if (alert.mode !== scope.mode || (scope.consultationId && scope.consultationId !== consultationId)) continue;
    alert.status = "processing";
    alert.nextAttemptAt = currentTime() + leaseMs;
    let snapshot = await saveAlert(job.id, metadata, alert);
    if (!snapshot) continue;
    result.claimed++;

    const doctorUserId = alert.recipients.doctor.userId;
    const approved = alert.version === 1
      ? getEmailBookingRecipients(doctorUserId)
      : await getStaffBookingEmailRecipients(doctorUserId);
    if (alert.version === 2 && !alert.recipientsBound) {
      for (const role of recipientRoles) {
        const { userId, mailbox } = approved[role];
        const recipient = alert.recipients[role];
        recipient.userId = userId;
        recipient.mailboxFingerprint = mailbox && fingerprintEmailAlert(secret, "mailbox", mailbox);
      }
      alert.recipientsBound = true;
      snapshot = await saveAlert(job.id, snapshot, alert);
      if (!snapshot) continue;
    }

    for (const role of recipientRoles) {
      const recipient = alert.recipients[role];
      if (recipient.status !== "pending") continue;
      if (currentTime() >= alert.expiresAt) {
        recipient.status = "skipped";
        recipient.error = "expired";
        continue;
      }

      const booking = await getCurrentBooking(consultationId, alert);
      if (!booking || booking.doctor.userId !== alert.recipients.doctor.userId || booking.doctor.userId !== job.userId) {
        recipient.status = "skipped";
        recipient.error = "booking_changed";
        continue;
      }

      const { userId, mailbox } = approved[role];
      const user = mailbox && userId === recipient.userId &&
        fingerprintEmailAlert(secret, "mailbox", mailbox) === recipient.mailboxFingerprint
        ? await prisma.user.findUnique({ where: { id: userId }, select: { role: true, status: true } })
        : null;
      if (!mailbox || user?.status !== "active" || user.role !== role) {
        recipient.status = "failed";
        recipient.error = "recipient_ineligible";
        continue;
      }

      const deliveryMailboxFingerprint = fingerprintEmailAlert(secret, "delivery-mailbox", mailbox.toLowerCase());
      if (role === "admin" && alert.recipients.doctor.deliveryMailboxFingerprint === deliveryMailboxFingerprint) {
        recipient.status = "skipped";
        recipient.error = "duplicate_recipient";
        continue;
      }

      const path = role === "doctor" ? "/doctor/consultations" : "/admin/schedules";
      const email = {
        from, to: [mailbox], subject: "แจ้งยืนยันนัดปรึกษา",
        text: `มีนัดปรึกษาที่ได้รับการยืนยันแล้ว\n${formatBookingAlertSchedule(alert)}\nดูตารางนัดหมาย ${new URL(path, origin).href}`
      };
      // Pin the provider credentials and exact payload before sending. An
      // ambiguous attempt must never be retried through a different account.
      const requestFingerprint = fingerprintEmailAlert(secret, "request", JSON.stringify({ apiKey, email }));
      if (recipient.requestFingerprint && recipient.requestFingerprint !== requestFingerprint) {
        recipient.status = "failed";
        recipient.error = "request_changed";
        continue;
      }

      recipient.requestFingerprint = requestFingerprint;
      recipient.deliveryMailboxFingerprint = deliveryMailboxFingerprint;
      recipient.attempts++;
      alert.nextAttemptAt = currentTime() + leaseMs;
      snapshot = await saveAlert(job.id, snapshot, alert);
      if (!snapshot) break;
      if (currentTime() >= alert.expiresAt) {
        recipient.status = "skipped";
        recipient.error = "expired";
        continue;
      }

      const outcome = await sendResendBookingEmail(apiKey, recipient.retryKey, email);
      if (outcome === "accepted") {
        recipient.status = "accepted";
        result.accepted++;
      } else if (outcome === "failed" || recipient.attempts >= 8) {
        recipient.status = "failed";
        recipient.error = "provider_failed";
      } else {
        result.deferred++;
      }
      // Store acceptance independently before moving to the other recipient.
      snapshot = await saveAlert(job.id, snapshot, alert);
      if (!snapshot) break;
    }

    if (!snapshot) continue;
    const recipients = Object.values(alert.recipients);
    const pending = recipients.some(({ status }) => status === "pending");
    alert.status = pending ? "pending" : "done";
    const attempts = Math.max(...recipients.map((recipient) => recipient.attempts));
    alert.nextAttemptAt = Math.min(alert.expiresAt, currentTime() + Math.min(60 * 60_000, 60_000 * 2 ** attempts));
    snapshot = await saveAlert(job.id, snapshot, alert);
    if (snapshot && recipients.some(({ status, error }) => status === "failed" || error === "expired")) {
      result.attentionRequired++;
    }
  }
  return result;
}
