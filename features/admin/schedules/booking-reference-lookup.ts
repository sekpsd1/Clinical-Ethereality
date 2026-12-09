import { unstable_noStore as noStore } from "next/cache";
import { requireActiveAdminSession } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { getAdminConsultationStatusCopy } from "@/features/admin/customers/status";
import { CLINIC_TIME_ZONE } from "@/features/consultations/booking/slots";
import { parseConsultationReference } from "@/features/consultations/reference";

const resultLimit = 10;
const bookingTime = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium", timeStyle: "short", timeZone: CLINIC_TIME_ZONE
});

export async function lookupAdminBookingReference(input: unknown) {
  if (input === undefined || input === "") return null;
  await requireActiveAdminSession();
  noStore();

  const reference = parseConsultationReference(input);
  if (!reference) return { state: "invalid" } as const;

  try {
    const matches = await prisma.consultation.findMany({
      where: { id: { endsWith: reference.slice(-6).toLowerCase() } },
      orderBy: [{ scheduledAt: "desc" }, { id: "asc" }],
      take: resultLimit + 1,
      select: {
        id: true, scheduledAt: true, status: true, slotLock: { select: { expiresAt: true } },
        doctor: { select: { user: { select: { fullName: true, displayName: true } } } }
      }
    });
    const now = Date.now();
    const bookings = matches.slice(0, resultLimit).map(({ id, scheduledAt, status, slotLock, doctor }) => ({
      id,
      doctorName: doctor.user.fullName ?? doctor.user.displayName ?? "แพทย์ผู้ให้คำปรึกษา",
      scheduledTime: scheduledAt ? bookingTime.format(scheduledAt) : "ยังไม่ระบุเวลา",
      status: status === "pending_payment" && slotLock?.expiresAt && slotLock.expiresAt.getTime() <= now
        ? { label: "หมดเวลาสำรองนัด", tone: "danger" as const }
        : getAdminConsultationStatusCopy(status)
    }));
    return { state: "found", reference, bookings, truncated: matches.length > resultLimit } as const;
  } catch {
    return { state: "unavailable", reference } as const;
  }
}
