"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { requireActiveAdminSession } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { parseAlertMailbox } from "@/features/notifications/email-booking-alert";
import { bookingEmailAdminKey, bookingEmailDoctorKey } from "@/features/notifications/staff-booking-email-recipients";

const formSchema = z.object({
  userId: z.string().trim().min(1).max(160),
  role: z.enum(["doctor", "admin"]),
  intent: z.enum(["save", "clear"]),
  email: z.string()
});

export type BookingEmailActionState = {
  status: "idle" | "success" | "error";
  message: string;
};

export async function saveStaffBookingEmailAction(
  _previous: BookingEmailActionState,
  formData: FormData
): Promise<BookingEmailActionState> {
  const session = await requireActiveAdminSession();
  const parsed = formSchema.safeParse({
    userId: formData.get("userId"), role: formData.get("role"),
    intent: formData.get("intent"), email: formData.get("email") ?? ""
  });
  if (!parsed.success) return { status: "error", message: "ข้อมูลผู้รับแจ้งเตือนไม่ถูกต้อง" };

  const { userId, role, intent, email } = parsed.data;
  const mailbox = intent === "save" ? parseAlertMailbox(email) : null;
  if (intent === "save" && !mailbox) return { status: "error", message: "กรุณากรอกอีเมลทำงานที่ถูกต้อง" };
  const key = role === "admin" ? bookingEmailAdminKey : bookingEmailDoctorKey(userId);

  try {
    const saved = await prisma.$transaction(async (tx) => {
      const actor = await tx.user.findFirst({
        where: { id: session.userId, role: "admin", status: "active" }, select: { id: true }
      });
      if (!actor) return false;
      const target = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true, status: true, doctorProfile: { select: { status: true } } }
      });
      if (target?.role !== role || target.status !== "active" ||
        (role === "doctor" && target.doctorProfile?.status !== "approved")) return false;

      const previous = await tx.staffBookingEmailRecipient.findUnique({ where: { key } });
      if (mailbox) {
        if (previous?.email === mailbox && previous.userId === userId) return true;
        await tx.staffBookingEmailRecipient.upsert({
          where: { key },
          create: { key, userId, email: mailbox },
          update: { userId, email: mailbox }
        });
      } else {
        // A stale form for the previous Admin cannot clear a newer selection.
        const { count } = await tx.staffBookingEmailRecipient.deleteMany({ where: { key, userId } });
        if (!count) return false;
      }

      await writeAuditLog(tx, {
        actorId: session.userId, action: "user.booking_email_recipient_update", entityType: "user", entityId: userId,
        metadata: { role, operation: intent, previousRecipientId: previous?.userId ?? null }
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!saved) return { status: "error", message: "บัญชีหรือผู้รับแจ้งเตือนเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่" };
    revalidatePath("/admin/users");
    return { status: "success", message: mailbox ? "บันทึกอีเมลรับแจ้งเตือนแล้ว" : "ล้างอีเมลรับแจ้งเตือนแล้ว" };
  } catch {
    return { status: "error", message: "บันทึกอีเมลไม่ได้ กรุณาโหลดหน้าใหม่และลองอีกครั้ง" };
  }
}
