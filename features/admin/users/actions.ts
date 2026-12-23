"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { requireActiveAdminSession, requireAdminSession } from "@/lib/auth/guards";
import { writeAuditLog } from "@/lib/audit/audit-log";
import { assertPermission } from "@/lib/permissions";
import {
  approveStaffRoleSchema,
  deleteUserSchema,
  updateUserRoleSchema,
  updateUserStatusSchema
} from "@/features/admin/users/schema";
import {
  getStaffFileErrorMessage,
  StaffFileError
} from "@/features/staff-files/service";
import { staffFileEntityTypes, type StaffFileKind } from "@/features/staff-files/types";
import { uploadAdminStaffFile } from "@/features/admin/users/staff-files";
import {
  cleanupDeletedUserFiles,
  deleteUserPermanently,
  UserDeletionError
} from "@/features/admin/users/delete-service";

export type AdminUserActionState = {
  status: "idle" | "success" | "error";
  message: string;
};

function formDataToObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

export async function deleteUserPermanentlyAction(
  _previousState: AdminUserActionState,
  formData: FormData
): Promise<AdminUserActionState> {
  const session = await requireAdminSession();
  assertPermission(session, "user:delete");
  const parsed = deleteUserSchema.safeParse(formDataToObject(formData));

  if (!parsed.success) {
    return { status: "error", message: "บัญชีผู้ใช้ที่เลือกไม่ถูกต้อง" };
  }

  if (parsed.data.userId === session.userId) {
    return {
      status: "error",
      message: "ให้ผู้ดูแลระบบอีกบัญชีเป็นผู้ลบบัญชีที่กำลังใช้งานอยู่"
    };
  }

  try {
    const result = await prisma.$transaction(
      (tx) =>
        deleteUserPermanently(tx, {
          actorId: session.userId,
          userId: parsed.data.userId
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 120_000 }
    );
    await cleanupDeletedUserFiles(result.files);
  } catch (error) {
    if (error instanceof UserDeletionError) {
      return {
        status: "error",
        message:
          error.code === "SELF_DELETE"
            ? "ให้ผู้ดูแลระบบอีกบัญชีเป็นผู้ลบบัญชีที่กำลังใช้งานอยู่"
            : "ไม่พบบัญชีผู้ใช้ที่ต้องการลบ"
      };
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return {
        status: "error",
        message: "มีรายการอื่นกำลังเปลี่ยนข้อมูล กรุณากดลบอีกครั้ง"
      };
    }

    return {
      status: "error",
      message: "ไม่สามารถลบบัญชีผู้ใช้ได้ กรุณาลองอีกครั้ง"
    };
  }

  revalidatePath("/");
  revalidatePath("/consult");
  revalidatePath("/store");
  revalidatePath("/community");
  revalidatePath("/profile");
  revalidatePath("/admin");
  revalidatePath("/admin/users");
  revalidatePath("/admin/customers");
  revalidatePath("/admin/audit");

  return {
    status: "success",
    message: "ลบบัญชีและข้อมูลที่เกี่ยวข้องออกจากระบบถาวรแล้ว"
  };
}

export async function approveStaffRoleAction(
  _previousState: AdminUserActionState,
  formData: FormData
): Promise<AdminUserActionState> {
  const session = await requireAdminSession();
  assertPermission(session, "admin:access");
  const parsed = approveStaffRoleSchema.safeParse(formDataToObject(formData));

  if (!parsed.success) {
    return {
      status: "error",
      message: "คำขออนุมัติไม่ถูกต้อง"
    };
  }

  if (parsed.data.role === "doctor") {
    return {
      status: "error",
      message: "ให้กรอกและอนุมัติข้อมูลแพทย์ผ่านฟอร์มข้อมูลแพทย์ของผู้ดูแลระบบ"
    };
  }

  if (parsed.data.userId === session.userId) {
    return {
      status: "error",
      message: "ผู้ดูแลไม่สามารถเปลี่ยนสิทธิ์ของตนเองจากขั้นตอนนี้ได้"
    };
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (parsed.data.role === "doctor" || parsed.data.role === "pharmacist") {
        const requiredFiles = await tx.fileAttachment.findMany({
          where: {
            ownerId: parsed.data.userId,
            entityId: parsed.data.userId,
            entityType: {
              in: [staffFileEntityTypes.profilePhoto, staffFileEntityTypes.licenseProof]
            },
            status: "attached"
          },
          select: {
            entityType: true
          }
        });

        const attachedKinds = new Set(requiredFiles.map((file) => file.entityType));

        if (
          !attachedKinds.has(staffFileEntityTypes.profilePhoto) ||
          !attachedKinds.has(staffFileEntityTypes.licenseProof)
        ) {
          throw new Error("STAFF_FILES_REQUIRED");
        }
      }

      await tx.user.update({
        where: {
          id: parsed.data.userId
        },
        data: {
          role: parsed.data.role,
          status: "active"
        }
      });

      if (parsed.data.role === "doctor") {
        await tx.doctor.upsert({
          where: {
            userId: parsed.data.userId
          },
          create: {
            userId: parsed.data.userId,
            status: "approved",
            approvedAt: new Date()
          },
          update: {
            status: "approved",
            approvedAt: new Date()
          }
        });
      }

      if (parsed.data.role === "pharmacist") {
        await tx.pharmacist.upsert({
          where: {
            userId: parsed.data.userId
          },
          create: {
            userId: parsed.data.userId,
            status: "approved",
            approvedAt: new Date()
          },
          update: {
            status: "approved",
            approvedAt: new Date()
          }
        });
      }

      await tx.notification.create({
        data: {
          userId: parsed.data.userId,
          type: "system",
          channel: "in_app",
          title: "คำขอสิทธิ์ได้รับการอนุมัติ",
          body:
            parsed.data.role === "doctor"
              ? "สิทธิ์แพทย์ได้รับการอนุมัติแล้ว กรุณาออกจากระบบและเข้าใหม่เพื่อเริ่มใช้งาน"
              : parsed.data.role === "pharmacist"
                ? "สิทธิ์เภสัชกรได้รับการอนุมัติแล้ว กรุณาออกจากระบบและเข้าใหม่เพื่อเริ่มใช้งาน"
                : "สิทธิ์ผู้ดูแลระบบได้รับการอนุมัติแล้ว กรุณาออกจากระบบและเข้าใหม่เพื่อเริ่มใช้งาน"
        }
      });

      await writeAuditLog(tx, {
        actorId: session.userId,
        action: "user.approve_staff_role",
        entityType: "user",
        entityId: parsed.data.userId,
        metadata: {
          role: parsed.data.role,
          status: "active"
        }
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "STAFF_FILES_REQUIRED") {
      return {
        status: "error",
        message: "ต้องมีรูปโปรไฟล์ทางการและเอกสารใบอนุญาตครบก่อนอนุมัติ"
      };
    }

    return {
      status: "error",
      message: "ไม่สามารถอนุมัติสิทธิ์ได้ กรุณาตรวจสอบฐานข้อมูลแล้วลองใหม่"
    };
  }

  revalidatePath("/admin/users");

  return {
    status: "success",
    message: "อนุมัติสิทธิ์เรียบร้อยแล้ว"
  };
}

export async function uploadStaffFileAction(
  _previousState: AdminUserActionState,
  formData: FormData
): Promise<AdminUserActionState> {
  const session = await requireAdminSession();
  assertPermission(session, "admin:access");
  const userId = formData.get("userId");
  const kind = formData.get("kind");
  const file = formData.get("file");

  if (
    typeof userId !== "string" ||
    !userId ||
    (kind !== "profilePhoto" && kind !== "licenseProof") ||
    !(file instanceof File) ||
    file.size === 0
  ) {
    return {
      status: "error",
      message: "ข้อมูลไฟล์ไม่ครบ กรุณาเลือกไฟล์แล้วลองใหม่"
    };
  }

  try {
    await uploadAdminStaffFile({
      actorId: session.userId,
      ownerId: userId,
      kind: kind as StaffFileKind,
      file
    });
  } catch (error) {
    if (error instanceof StaffFileError) {
      return {
        status: "error",
        message: getStaffFileErrorMessage(error)
      };
    }

    if (error instanceof Error && error.message === "USER_NOT_FOUND") {
      return {
        status: "error",
        message: "ไม่พบบัญชีผู้ใช้ที่ต้องการอัปโหลดเอกสาร"
      };
    }

    return {
      status: "error",
      message: "ไม่สามารถอัปโหลดไฟล์บุคลากรได้ กรุณาลองใหม่"
    };
  }

  revalidatePath("/admin/users");
  revalidatePath("/admin/customers");

  return {
    status: "success",
    message: kind === "profilePhoto" ? "อัปโหลดรูปโปรไฟล์แล้ว" : "อัปโหลดเอกสารใบอนุญาตแล้ว"
  };
}

export async function updateUserStatusAction(
  _previousState: AdminUserActionState,
  formData: FormData
): Promise<AdminUserActionState> {
  const session = await requireActiveAdminSession();
  assertPermission(session, "admin:access");
  const parsed = updateUserStatusSchema.safeParse(formDataToObject(formData));

  if (!parsed.success) {
    return {
      status: "error",
      message: "คำขออัปเดตสถานะไม่ถูกต้อง"
    };
  }

  if (parsed.data.userId === session.userId) {
    return {
      status: "error",
      message: "ผู้ดูแลไม่สามารถระงับหรือเก็บถาวรบัญชีของตนเองจากขั้นตอนนี้ได้"
    };
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (parsed.data.status === "active") {
        const target = await tx.user.findUnique({
          where: { id: parsed.data.userId },
          select: {
            role: true,
            fullName: true,
            doctorProfile: {
              select: {
                specialty: true,
                licenseNumber: true,
                status: true
              }
            }
          }
        });

        if (target?.role === "doctor") {
          const requiredFiles = await tx.fileAttachment.findMany({
            where: {
              ownerId: parsed.data.userId,
              entityId: parsed.data.userId,
              entityType: {
                in: [staffFileEntityTypes.profilePhoto, staffFileEntityTypes.licenseProof]
              },
              status: "attached"
            },
            select: { entityType: true }
          });
          const kinds = new Set(requiredFiles.map((file) => file.entityType));

          if (
            !target.fullName ||
            !target.doctorProfile?.specialty ||
            !target.doctorProfile.licenseNumber ||
            target.doctorProfile.status !== "approved" ||
            !kinds.has(staffFileEntityTypes.profilePhoto) ||
            !kinds.has(staffFileEntityTypes.licenseProof)
          ) {
            throw new Error("DOCTOR_PROFILE_REQUIRED");
          }
        }
      }

      await tx.user.update({
        where: {
          id: parsed.data.userId
        },
        data: {
          status: parsed.data.status
        }
      });

      await writeAuditLog(tx, {
        actorId: session.userId,
        action: "user.update_status",
        entityType: "user",
        entityId: parsed.data.userId,
        metadata: {
          status: parsed.data.status
        }
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === "DOCTOR_PROFILE_REQUIRED") {
      return {
        status: "error",
        message: "ต้องกรอกข้อมูลแพทย์และมีไฟล์วิชาชีพครบก่อนเปิดใช้งานบัญชีแพทย์อีกครั้ง"
      };
    }

    return {
      status: "error",
      message: "ไม่สามารถอัปเดตสถานะได้ กรุณาตรวจสอบฐานข้อมูลแล้วลองใหม่"
    };
  }

  revalidatePath("/admin/users");
  revalidatePath("/admin/customers");

  return {
    status: "success",
    message:
      parsed.data.status === "suspended"
        ? "ระงับบัญชีเรียบร้อยแล้ว"
        : parsed.data.status === "active"
          ? "เปิดใช้งานบัญชีอีกครั้งเรียบร้อยแล้ว"
          : "อัปเดตสถานะเรียบร้อยแล้ว"
  };
}

export async function updateUserRoleAction(
  _previousState: AdminUserActionState,
  formData: FormData
): Promise<AdminUserActionState> {
  return saveUserRole(formData, false);
}

export async function updateCustomerRoleAction(
  _previousState: AdminUserActionState,
  formData: FormData
): Promise<AdminUserActionState> {
  return saveUserRole(formData, true);
}

async function saveUserRole(formData: FormData, fromCustomerDetail: boolean): Promise<AdminUserActionState> {
  const session = await requireAdminSession();
  assertPermission(session, "admin:access");
  const parsed = updateUserRoleSchema.safeParse(formDataToObject(formData));

  if (!parsed.success) {
    return {
      status: "error",
      message: "คำขอเปลี่ยนสิทธิ์ไม่ถูกต้อง"
    };
  }

  if (parsed.data.role === "doctor") {
    return {
      status: "error",
      message: "การกำหนดสิทธิ์แพทย์ต้องใช้ฟอร์มข้อมูลแพทย์และตรวจเอกสารให้ครบก่อน"
    };
  }

  if (parsed.data.userId === session.userId) {
    return {
      status: "error",
      message: "ไม่สามารถเปลี่ยนสิทธิ์ของบัญชีที่กำลังใช้งานอยู่"
    };
  }

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: {
          id: parsed.data.userId
        },
        select: {
          role: true,
          status: true,
          doctorProfile: { select: { status: true } },
          pharmacistProfile: { select: { status: true } }
        }
      });

      if (!target) {
        throw new Error("USER_NOT_FOUND");
      }

      if (target.role === parsed.data.role) {
        return null;
      }

      if (target.role === "admin" && parsed.data.role !== "admin" && target.status === "active") {
        const activeAdminCount = await tx.user.count({
          where: {
            role: "admin",
            status: "active"
          }
        });

        if (activeAdminCount <= 1) {
          throw new Error("LAST_ACTIVE_ADMIN");
        }
      }

      if (parsed.data.role === "doctor" || parsed.data.role === "pharmacist") {
        const requiredFiles = await tx.fileAttachment.findMany({
          where: {
            ownerId: parsed.data.userId,
            entityId: parsed.data.userId,
            entityType: {
              in: [staffFileEntityTypes.profilePhoto, staffFileEntityTypes.licenseProof]
            },
            status: "attached"
          },
          select: {
            entityType: true
          }
        });

        const attachedKinds = new Set(requiredFiles.map((file) => file.entityType));

        if (
          !attachedKinds.has(staffFileEntityTypes.profilePhoto) ||
          !attachedKinds.has(staffFileEntityTypes.licenseProof)
        ) {
          throw new Error("STAFF_FILES_REQUIRED");
        }
      }

      if (target.role === "doctor" && parsed.data.role !== "doctor") {
        await tx.doctor.updateMany({
          where: {
            userId: parsed.data.userId
          },
          data: {
            status: "archived"
          }
        });
      }

      if (target.role === "pharmacist" && parsed.data.role !== "pharmacist") {
        await tx.pharmacist.updateMany({
          where: {
            userId: parsed.data.userId
          },
          data: {
            status: "archived"
          }
        });
      }

      await tx.user.update({
        where: {
          id: parsed.data.userId
        },
        data: {
          role: parsed.data.role
        }
      });

      if (parsed.data.role === "doctor") {
        await tx.doctor.upsert({
          where: {
            userId: parsed.data.userId
          },
          create: {
            userId: parsed.data.userId,
            status: "approved",
            approvedAt: new Date()
          },
          update: {
            status: "approved",
            approvedAt: new Date()
          }
        });
      }

      if (parsed.data.role === "pharmacist") {
        await tx.pharmacist.upsert({
          where: {
            userId: parsed.data.userId
          },
          create: {
            userId: parsed.data.userId,
            status: "approved",
            approvedAt: new Date()
          },
          update: {
            status: "approved",
            approvedAt: new Date()
          }
        });
      }

      await writeAuditLog(tx, {
        actorId: session.userId,
        action: "user.update_role",
        entityType: "user",
        entityId: parsed.data.userId,
        metadata: {
          previousRole: target.role,
          role: parsed.data.role,
          status: target.status
        }
      });

      if (target.status === "suspended" || target.status === "archived") return "inactive";
      if (target.status === "pending_review" ||
          target.doctorProfile?.status === "pending_review" ||
          (parsed.data.role !== "pharmacist" && target.pharmacistProfile?.status === "pending_review")) {
        return "pending";
      }
      return "approved";
    });
  } catch (error) {
    if (error instanceof Error && error.message === "USER_NOT_FOUND") {
      return { status: "error", message: "ไม่พบบัญชีผู้ใช้ที่ต้องการเปลี่ยนสิทธิ์" };
    }

    if (error instanceof Error && error.message === "LAST_ACTIVE_ADMIN") {
      return {
        status: "error",
        message: "ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 บัญชี"
      };
    }

    if (error instanceof Error && error.message === "STAFF_FILES_REQUIRED") {
      return {
        status: "error",
        message: "ต้องมีรูปโปรไฟล์ทางการและเอกสารใบอนุญาตครบก่อนกำหนดสิทธิ์แพทย์หรือเภสัชกร"
      };
    }

    return {
      status: "error",
      message: "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาตรวจสอบสิทธิ์ที่หน้าบุคลากรก่อนลองอีกครั้ง"
    };
  }

  if (!result) {
    return { status: "success", message: "บัญชีนี้ใช้สิทธิ์ดังกล่าวอยู่แล้ว" };
  }

  revalidatePath("/admin/users");
  revalidatePath("/admin/customers");

  // The customer form disappears on revalidation. Redirect in this response, after commit.
  if (fromCustomerDetail && (parsed.data.role === "admin" || parsed.data.role === "pharmacist")) {
    const jar = await cookies();
    jar.set("staff-role-notice", parsed.data.role, {
      path: "/admin/users", maxAge: 30, sameSite: "strict", secure: process.env.NODE_ENV === "production"
    });
    redirect(`/admin/users?status=${result}`, RedirectType.replace);
  }

  return { status: "success", message: "เปลี่ยนสิทธิ์เรียบร้อยแล้ว กรุณาให้ผู้ใช้ออกจากระบบแล้วเข้าใหม่" };
}
