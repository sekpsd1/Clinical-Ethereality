import type { Prisma } from "@prisma/client";
import { unstable_noStore as noStore } from "next/cache";
import {
  ADMIN_STAFF_PAGE_SIZE,
  normalizeAdminStaffPage,
  normalizeAdminStaffQuery,
  normalizeAdminStaffTab
} from "@/features/admin/users/filters";
import type {
  AdminStaffTab,
  AdminUserApprovalItem,
  AdminUserApprovalsData
} from "@/features/admin/users/types";
import { prisma } from "@/lib/db/prisma";
import { isRole, type Role } from "@/lib/permissions/roles";
import { staffFileEntityTypes } from "@/features/staff-files/types";
import { bookingEmailAdminKey, bookingEmailDoctorKey } from "@/features/notifications/staff-booking-email-recipients";

const staffScopeWhere: Prisma.UserWhereInput = {
  OR: [
    {
      role: {
        in: ["doctor", "pharmacist", "admin"]
      }
    },
    {
      doctorProfile: {
        is: {
          status: "pending_review"
        }
      }
    },
    {
      pharmacistProfile: {
        is: {
          status: "pending_review"
        }
      }
    },
    {
      role: "customer",
      status: "pending_review"
    }
  ]
};

const inactiveStaffWhere: Prisma.UserWhereInput = {
  OR: [
    {
      status: {
        in: ["suspended", "archived"]
      }
    },
    {
      AND: [
        { role: "doctor" },
        {
          doctorProfile: {
            is: {
              status: {
                in: ["rejected", "suspended", "archived"]
              }
            }
          }
        }
      ]
    },
    {
      AND: [
        { role: "pharmacist" },
        {
          pharmacistProfile: {
            is: {
              status: {
                in: ["rejected", "suspended", "archived"]
              }
            }
          }
        }
      ]
    }
  ]
};

const pendingStaffRawWhere: Prisma.UserWhereInput = {
  OR: [
    {
      status: "pending_review"
    },
    {
      doctorProfile: {
        is: {
          status: "pending_review"
        }
      }
    },
    {
      pharmacistProfile: {
        is: {
          status: "pending_review"
        }
      }
    }
  ]
};

const pendingStaffWhere: Prisma.UserWhereInput = {
  AND: [
    {
      NOT: inactiveStaffWhere
    },
    pendingStaffRawWhere
  ]
};

const approvedStaffWhere: Prisma.UserWhereInput = {
  AND: [
    {
      NOT: inactiveStaffWhere
    },
    {
      NOT: pendingStaffRawWhere
    }
  ]
};

function getStatusWhere(status: AdminStaffTab): Prisma.UserWhereInput {
  if (status === "approved") {
    return approvedStaffWhere;
  }

  if (status === "inactive") {
    return inactiveStaffWhere;
  }

  return pendingStaffWhere;
}

function getSearchWhere(query: string): Prisma.UserWhereInput {
  if (!query) {
    return {};
  }

  return {
    OR: [
      {
        displayName: {
          contains: query
        }
      },
      {
        fullName: {
          contains: query
        }
      },
      {
        lineUserId: {
          contains: query
        }
      }
    ]
  };
}

function getStaffWhere(status: AdminStaffTab, query = ""): Prisma.UserWhereInput {
  return {
    AND: [staffScopeWhere, getStatusWhere(status), getSearchWhere(query)]
  };
}

async function getUsersWithStaffProfiles(where: Prisma.UserWhereInput, page: number) {
  return prisma.user.findMany({
    where,
    orderBy: {
      updatedAt: "desc"
    },
    skip: (page - 1) * ADMIN_STAFF_PAGE_SIZE,
    take: ADMIN_STAFF_PAGE_SIZE,
    include: {
      doctorProfile: true,
      pharmacistProfile: true,
      fileAttachments: {
        where: {
          status: "attached",
          entityType: {
            in: [staffFileEntityTypes.profilePhoto, staffFileEntityTypes.licenseProof]
          }
        },
        orderBy: {
          createdAt: "desc"
        },
        select: {
          id: true,
          entityType: true,
          fileName: true
        }
      }
    }
  });
}

type UserWithStaffProfiles = Awaited<ReturnType<typeof getUsersWithStaffProfiles>>[number];

function toRole(value: string): Role {
  return isRole(value) ? value : "customer";
}

function getRequestedRole(user: UserWithStaffProfiles): Role {
  const hasPendingStaffRequest =
    user.doctorProfile?.status === "pending_review" || user.pharmacistProfile?.status === "pending_review";

  if (!hasPendingStaffRequest && !(user.status === "pending_review" && user.role === "customer")) {
    return toRole(user.role);
  }

  if (user.doctorProfile?.status === "pending_review") {
    return "doctor";
  }

  if (user.pharmacistProfile?.status === "pending_review") {
    return "pharmacist";
  }

  if (user.role === "customer") {
    return "admin";
  }

  return toRole(user.role);
}

function getStaffProfileText(user: UserWithStaffProfiles): string {
  if (user.role === "doctor" && user.doctorProfile) {
    return user.doctorProfile.licenseNumber
      ? `ใบอนุญาตแพทย์ ${user.doctorProfile.licenseNumber}`
      : "โปรไฟล์แพทย์รอข้อมูลใบอนุญาต";
  }

  if (user.role === "pharmacist" && user.pharmacistProfile) {
    return user.pharmacistProfile.licenseNumber
      ? `ใบอนุญาตเภสัชกร ${user.pharmacistProfile.licenseNumber}`
      : "โปรไฟล์เภสัชกรรอข้อมูลใบอนุญาต";
  }

  if (user.status === "pending_review" && user.role === "customer") {
    return "คำขอสิทธิ์ผู้ดูแลระบบจากลิงก์เชิญ รอผู้ดูแลระบบเดิมตรวจสอบ";
  }

  return user.role === "admin" ? "บัญชีผู้ดูแลระบบที่เชื่อมต่อ LINE" : "บัญชีบุคลากรที่เชื่อมต่อ LINE";
}

function formatSubmittedAt(date: Date): string {
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

function mapUser(user: UserWithStaffProfiles): AdminUserApprovalItem {
  const profilePhoto = user.fileAttachments.find(
    (attachment) => attachment.entityType === staffFileEntityTypes.profilePhoto
  );
  const licenseProof = user.fileAttachments.find(
    (attachment) => attachment.entityType === staffFileEntityTypes.licenseProof
  );

  return {
    id: user.id,
    name: user.fullName ?? user.displayName ?? "ผู้ใช้ LINE ยังไม่ระบุชื่อ",
    fullName: user.fullName,
    displayName: user.displayName,
    lineId: user.lineUserId,
    currentRole: toRole(user.role),
    requestedRole: getRequestedRole(user),
    status: user.status,
    staffStatus:
      user.role === "doctor"
        ? user.doctorProfile?.status
        : user.role === "pharmacist"
          ? user.pharmacistProfile?.status
          : user.doctorProfile?.status ?? user.pharmacistProfile?.status,
    profile: getStaffProfileText(user),
    profilePhotoUrl: profilePhoto ? `/api/admin/staff-files/${profilePhoto.id}` : null,
    profilePhotoName: profilePhoto?.fileName ?? null,
    licenseProofUrl: licenseProof ? `/api/admin/staff-files/${licenseProof.id}` : null,
    licenseProofName: licenseProof?.fileName ?? null,
    doctorSpecialty: user.doctorProfile?.specialty ?? null,
    doctorLicenseNumber: user.doctorProfile?.licenseNumber ?? null,
    doctorBio: user.doctorProfile?.bio ?? null,
    submittedAt: formatSubmittedAt(user.createdAt)
  };
}

async function getDoctorAccountCandidates(query: string): Promise<AdminUserApprovalItem[]> {
  if (!query) {
    return [];
  }

  const users = await getUsersWithStaffProfiles(
    {
      AND: [
        {
          status: "active",
          OR: [
            { role: "doctor" },
            {
              role: "customer",
              doctorProfile: { is: { status: "pending_review" } }
            }
          ]
        },
        getSearchWhere(query)
      ]
    },
    1
  );

  return users.slice(0, 10).map(mapUser);
}

export async function getAdminUserApprovals(
  input: {
    page?: number;
    query?: string;
    status?: AdminStaffTab;
    doctorQuery?: string;
  } = {}
): Promise<AdminUserApprovalsData> {
  noStore();

  const requestedPage = normalizeAdminStaffPage(String(input.page ?? 1));
  const query = normalizeAdminStaffQuery(input.query);
  const doctorQuery = normalizeAdminStaffQuery(input.doctorQuery);
  const status = normalizeAdminStaffTab(input.status);

  try {
    const selectedWhere = getStaffWhere(status, query);
    const [total, pendingReview, approvedStaff, suspended, doctorCandidates] = await Promise.all([
      prisma.user.count({
        where: selectedWhere
      }),
      prisma.user.count({
        where: getStaffWhere("pending")
      }),
      prisma.user.count({
        where: getStaffWhere("approved")
      }),
      prisma.user.count({
        where: getStaffWhere("inactive")
      }),
      getDoctorAccountCandidates(doctorQuery)
    ]);
    const totalPages = Math.max(1, Math.ceil(total / ADMIN_STAFF_PAGE_SIZE));
    const page = Math.min(requestedPage, totalPages);
    const users = await getUsersWithStaffProfiles(selectedWhere, page);

    const staff = users.map(mapUser);
    const eligible = staff.filter((user) => user.status === "active" &&
      (user.currentRole === "admin" || (user.currentRole === "doctor" && user.staffStatus === "approved")));
    const entries = !eligible.length ? [] : await prisma.staffBookingEmailRecipient.findMany({
      where: { OR: eligible.map(({ id, currentRole }) => ({
        userId: id, key: currentRole === "admin" ? bookingEmailAdminKey : bookingEmailDoctorKey(id)
      })) },
      select: { userId: true, email: true }
    }).catch(() => null);
    const emails = new Map(entries?.map(({ userId, email }) => [userId, email]));

    return {
      users: staff.map((user) => eligible.includes(user) && entries
        ? { ...user, bookingAlertEmail: emails.get(user.id) ?? null }
        : user),
      bookingEmailUnavailable: entries === null,
      doctorCandidates,
      summary: {
        pendingReview,
        approvedStaff,
        suspended
      },
      filters: {
        status,
        query,
        doctorQuery
      },
      pagination: {
        page,
        pageSize: ADMIN_STAFF_PAGE_SIZE,
        total,
        totalPages
      }
    };
  } catch {
    return {
      users: [],
      doctorCandidates: [],
      summary: {
        pendingReview: 0,
        approvedStaff: 0,
        suspended: 0
      },
      filters: {
        status,
        query,
        doctorQuery
      },
      pagination: {
        page: 1,
        pageSize: ADMIN_STAFF_PAGE_SIZE,
        total: 0,
        totalPages: 1
      },
      unavailable: true
    };
  }
}
