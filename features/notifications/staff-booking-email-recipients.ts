import { prisma } from "@/lib/db/prisma";
import { parseAlertMailbox } from "./email-booking-alert";

export const bookingEmailAdminKey = "admin";
export function bookingEmailDoctorKey(userId: string) {
  return `doctor:${userId}`;
}

export async function getStaffBookingEmailRecipients(doctorUserId: string) {
  const doctorKey = bookingEmailDoctorKey(doctorUserId);
  const entries = await prisma.staffBookingEmailRecipient.findMany({
    where: { key: { in: [doctorKey, bookingEmailAdminKey] } },
    select: { key: true, userId: true, email: true }
  });
  const doctor = entries.find(({ key, userId }) => key === doctorKey && userId === doctorUserId);
  const admin = entries.find(({ key }) => key === bookingEmailAdminKey);
  return {
    doctor: { userId: doctorUserId, mailbox: parseAlertMailbox(doctor?.email) },
    admin: { userId: admin?.userId ?? "", mailbox: parseAlertMailbox(admin?.email) }
  };
}
