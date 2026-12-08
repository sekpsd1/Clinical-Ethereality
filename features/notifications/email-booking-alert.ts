import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { getBookedConsultationDurationMinutes } from "@/features/consultations/duration-policy";

const mailboxSchema = z.string().trim().max(254).email();
const recipientSchema = z.object({
  userId: z.string(),
  mailboxFingerprint: z.string().nullable(),
  retryKey: z.string().uuid(),
  deliveryMailboxFingerprint: z.string().nullable(),
  requestFingerprint: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  status: z.enum(["pending", "accepted", "failed", "skipped"]),
  error: z.enum(["recipient_ineligible", "duplicate_recipient", "booking_changed", "expired", "request_changed", "provider_failed"]).nullable()
});

export const emailBookingAlertSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  recipientsBound: z.boolean().optional(),
  mode: z.enum(["test", "all"]),
  nextAttemptAt: z.number().int(),
  status: z.enum(["pending", "processing", "done"]),
  doctorId: z.string(),
  scheduledAt: z.string().datetime(),
  durationMinutes: z.number().int().positive(),
  expiresAt: z.number().int(),
  recipients: z.object({ doctor: recipientSchema, admin: recipientSchema })
});

export type EmailBookingAlert = z.infer<typeof emailBookingAlertSchema>;
export type EmailRecipientRole = keyof EmailBookingAlert["recipients"];

const directorySchema = z.object({
  doctors: z.record(z.unknown()).default({}),
  admin: z.unknown().optional()
}).strict();
const adminSchema = z.object({ userId: z.string().trim().min(1), email: z.unknown() }).strict();

export function getEmailBookingScope() {
  if (process.env.ENABLE_EMAIL_BOOKING_ALERTS !== "true") return null;
  const mode = process.env.EMAIL_BOOKING_ALERT_MODE;
  if (mode === "all") return { mode, consultationId: null } as const;
  const consultationId = process.env.EMAIL_BOOKING_ALERT_TEST_CONSULTATION_ID?.trim();
  return mode === "test" && consultationId ? { mode, consultationId } as const : null;
}

export function emailBookingAlertSecret() {
  const secret = process.env.EMAIL_BOOKING_ALERT_JOB_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export function fingerprintEmailAlert(secret: string, purpose: "mailbox" | "delivery-mailbox" | "request", value: string) {
  return createHmac("sha256", secret).update(purpose).update("\0").update(value).digest("hex");
}

export function parseAlertMailbox(value: unknown) {
  const parsed = mailboxSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function getEmailBookingRecipients(doctorUserId: string) {
  const fallback = { doctor: { userId: doctorUserId, mailbox: null }, admin: { userId: "", mailbox: null } };
  try {
    const directory = directorySchema.parse(JSON.parse(process.env.EMAIL_BOOKING_ALERT_RECIPIENTS ?? "{}"));
    const admin = adminSchema.safeParse(directory.admin);
    return {
      doctor: {
        userId: doctorUserId,
        mailbox: Object.hasOwn(directory.doctors, doctorUserId) ? parseAlertMailbox(directory.doctors[doctorUserId]) : null
      },
      admin: admin.success ? { userId: admin.data.userId, mailbox: parseAlertMailbox(admin.data.email) } : fallback.admin
    };
  } catch {
    return fallback;
  }
}

// Pure configuration and JSON only. Persist with the existing in-app notification on confirmation.
export function bookingEmailAlertMetadata(input: {
  consultationId: string;
  doctorId: string;
  doctorUserId: string;
  scheduledAt: Date | null;
  bookedDurationMinutes: number | null;
}, now: Date): { emailBookingAlert?: EmailBookingAlert } {
  const scope = getEmailBookingScope();
  const secret = emailBookingAlertSecret();
  if (!scope || !secret || (scope.consultationId && scope.consultationId !== input.consultationId) ||
    !input.scheduledAt || !Number.isFinite(input.scheduledAt.getTime()) || input.scheduledAt <= now) return {};

  // The worker binds the staff directory after commit. Payment needs no directory query.
  const recipient = (userId: string): z.infer<typeof recipientSchema> => ({
    userId, mailboxFingerprint: null,
    retryKey: randomUUID(), deliveryMailboxFingerprint: null, requestFingerprint: null, attempts: 0, status: "pending", error: null
  });

  return { emailBookingAlert: {
    version: 2, recipientsBound: false, mode: scope.mode, status: "pending", nextAttemptAt: now.getTime(),
    doctorId: input.doctorId, scheduledAt: input.scheduledAt.toISOString(),
    durationMinutes: getBookedConsultationDurationMinutes(input.bookedDurationMinutes),
    expiresAt: Math.min(input.scheduledAt.getTime(), now.getTime() + 23 * 60 * 60_000),
    recipients: { doctor: recipient(input.doctorUserId), admin: recipient("") }
  } };
}
