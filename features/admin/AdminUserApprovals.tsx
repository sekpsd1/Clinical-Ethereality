import type { Route } from "next";
import { Clock3, ShieldAlert, Stethoscope, UserRound } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { InfoTile } from "@/components/ui/InfoTile";
import { SearchField } from "@/components/ui/SearchField";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { cn } from "@/lib/design-system/variants";
import { AdminUserActionButtons } from "@/features/admin/AdminUserActionButtons";
import { StaffRoleNotice } from "@/features/admin/StaffRoleNotice";
import { AdminStaffFileControls } from "@/features/admin/AdminStaffFileControls";
import { AdminStaffBookingEmailForm } from "@/features/admin/AdminStaffBookingEmailForm";
import { AdminDoctorProfileForm } from "@/features/admin/AdminDoctorProfileForm";
import { AdminDoctorInviteControls } from "@/features/admin/AdminDoctorInviteControls";
import type { AdminDoctorInvitationItem } from "@/features/admin/users/doctor-invite-queries";
import type {
  AdminStaffTab,
  AdminUserApprovalItem,
  AdminUserApprovalsData
} from "@/features/admin/users/types";

const auditItems = [
  "การเปลี่ยนสิทธิ์ต้องมีเซสชันผู้ดูแลและบันทึกตรวจสอบ",
  "การอนุมัติแพทย์ต้องมีข้อมูลวิชาชีพ รูปทางการ และเอกสารใบอนุญาตครบ",
  "การระงับบัญชีควรไม่ลบข้อมูลและต้องเก็บประวัติไว้"
] as const;

const roleIcons = {
  admin: ShieldAlert,
  customer: UserRound,
  doctor: Stethoscope,
  pharmacist: ShieldAlert
} as const;

const roleLabels: Record<string, string> = {
  admin: "ผู้ดูแลระบบ",
  customer: "ลูกค้า",
  doctor: "แพทย์",
  pharmacist: "เภสัชกร"
};

const inviteLinks = [
  {
    label: "เชิญเภสัชกร",
    href: "/staff-invite/pharmacist",
    detail: "ให้เภสัชกรเปิดลิงก์นี้ผ่าน LINE แล้วส่งข้อมูลใบอนุญาต"
  },
  {
    label: "เชิญผู้ดูแลระบบ",
    href: "/staff-invite/admin",
    detail: "ใช้สำหรับทีมปฏิบัติการที่ต้องให้ผู้ดูแลระบบเดิมอนุมัติ"
  }
] as const;

const statusLabels: Record<string, string> = {
  active: "ใช้งานอยู่",
  approved: "อนุมัติแล้ว",
  archived: "เก็บถาวร",
  pending_review: "รอตรวจสอบ",
  rejected: "ปฏิเสธแล้ว",
  suspended: "ระงับใช้งาน"
};

const staffTabs: Array<{
  label: string;
  status: AdminStaffTab;
  summaryKey: keyof AdminUserApprovalsData["summary"];
}> = [
  {
    label: "รออนุมัติ",
    status: "pending",
    summaryKey: "pendingReview"
  },
  {
    label: "อนุมัติแล้ว",
    status: "approved",
    summaryKey: "approvedStaff"
  },
  {
    label: "ปฏิเสธ / ระงับ",
    status: "inactive",
    summaryKey: "suspended"
  }
];

function formatRole(role: string): string {
  return roleLabels[role] ?? role;
}

function getStatusTone(user: AdminUserApprovalItem): "neutral" | "success" | "warning" | "danger" {
  if (user.status === "suspended" || user.status === "archived" || user.staffStatus === "rejected" || user.staffStatus === "suspended") {
    return "danger";
  }

  if (user.status === "pending_review" || user.staffStatus === "pending_review") {
    return "warning";
  }

  if (user.staffStatus === "approved" || user.status === "active") {
    return "success";
  }

  return "neutral";
}

function formatStatus(user: AdminUserApprovalItem): string {
  const status = user.staffStatus ?? user.status;

  return statusLabels[status] ?? status;
}

export function AdminUserApprovals({
  data,
  currentUserId,
  doctorInvitations,
  doctorInviteIdempotencyKey
}: {
  data: AdminUserApprovalsData;
  currentUserId: string;
  doctorInvitations: AdminDoctorInvitationItem[];
  doctorInviteIdempotencyKey: string;
}) {
  const approvalSummary = [
    {
      label: "รอตรวจสอบ",
      value: String(data.summary.pendingReview),
      tone: "warning"
    },
    {
      label: "บุคลากรอนุมัติแล้ว",
      value: String(data.summary.approvedStaff),
      tone: "success"
    },
    {
      label: "ระงับใช้งาน",
      value: String(data.summary.suspended),
      tone: "danger"
    }
  ] as const;

  return (
    <div className="flex flex-col gap-5">
      <section className="-mx-4 bg-primary-gradient px-4 py-5 text-white shadow-booking">
        <p className="text-label font-bold uppercase text-white/75">ควบคุมการเข้าถึง</p>
        <h2 className="mt-1 font-headline text-2xl font-bold">ผู้ใช้และการอนุมัติสิทธิ์</h2>
        <p className="mt-2 max-w-[340px] text-sm leading-6 text-white/80">
          ตรวจสอบผู้ใช้ที่เชื่อมต่อ LINE ก่อนให้สิทธิ์แพทย์ เภสัชกร หรือผู้ดูแลระบบ
        </p>
      </section>

      <StaffRoleNotice tab={data.filters.status} />
      <section className="grid grid-cols-3 gap-2">
        {approvalSummary.map((item) => (
          <div key={item.label} className="rounded-[8px] border border-border bg-white/85 p-3 shadow-payment-card">
            <p className="font-headline text-2xl font-bold text-text">{item.value}</p>
            <p className="mt-1 min-h-8 text-[10px] font-semibold leading-4 text-muted">{item.label}</p>
            <div className="mt-2">
              <StatusBadge tone={item.tone}>{item.tone === "warning" ? "คิว" : item.tone === "success" ? "ผ่าน" : "พักไว้"}</StatusBadge>
            </div>
          </div>
        ))}
      </section>

      <AdminDoctorInviteControls
        invitations={doctorInvitations}
        initialIdempotencyKey={doctorInviteIdempotencyKey}
      />

      <section className="rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-label font-bold uppercase text-primary">บัญชีบุคลากร</p>
            <h2 className="mt-1 font-headline text-lg font-bold text-text">ลิงก์สำหรับบุคลากรประเภทอื่น</h2>
          </div>
          <StatusBadge>LINE</StatusBadge>
        </div>
        <p className="mt-3 rounded-[8px] bg-primary/5 px-3 py-2 text-xs font-semibold leading-5 text-primary">
          เภสัชกรและผู้ดูแลระบบยังใช้ขั้นตอนส่งคำขอเดิม ส่วนแพทย์ต้องเริ่มจากลิงก์เชิญแบบใช้ครั้งเดียวด้านบน
        </p>
        <div className="mt-4 flex flex-col gap-2">
          {inviteLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-[8px] border border-border/80 bg-primary/5 px-3 py-3 text-sm font-bold text-primary"
            >
              <span className="block">{item.label}</span>
              <span className="mt-1 block text-xs font-semibold leading-5 text-muted">{item.detail}</span>
              <span className="mt-2 block truncate text-[11px] font-semibold text-primary/70">{item.href}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
        <p className="text-label font-bold uppercase text-primary">ข้อมูลและการอนุมัติแพทย์</p>
        <h2 className="mt-1 font-headline text-lg font-bold text-text">จัดการบัญชีที่รับคำเชิญแล้ว</h2>
        <p className="mt-2 text-xs font-semibold leading-5 text-muted">
          ค้นหาเฉพาะบัญชีที่เชื่อมผ่านลิงก์เชิญหรือเป็นแพทย์อยู่แล้ว จากนั้นกรอกข้อมูลวิชาชีพ อัปโหลดเอกสาร และอนุมัติผ่านฟอร์มเดิม
        </p>
        <form action="/admin/users" method="get" className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input type="hidden" name="status" value={data.filters.status} />
          {data.filters.query ? <input type="hidden" name="q" value={data.filters.query} /> : null}
          <div className="min-w-0 flex-1">
            <SearchField
              name="doctorQ"
              label="ค้นหาบัญชี LINE สำหรับแพทย์"
              placeholder="ชื่อ หรือ LINE user ID"
              defaultValue={data.filters.doctorQuery}
            />
          </div>
          <Button type="submit" size="md">ค้นหาบัญชี</Button>
        </form>

        {data.filters.doctorQuery && data.doctorCandidates.length === 0 ? (
          <p className="mt-3 rounded-[8px] border border-dashed border-border p-4 text-center text-xs font-semibold text-muted">
            ไม่พบบัญชีที่รับคำเชิญหรือแพทย์ที่เปิดใช้งานและตรงกับคำค้น
          </p>
        ) : null}

        <div className="mt-3 flex flex-col gap-3">
          {data.doctorCandidates.map((user) => (
            <article key={`doctor-candidate-${user.id}`} className="rounded-[8px] border border-border bg-white p-3">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-text">{user.name}</h3>
                  <p className="truncate text-[11px] font-semibold text-muted">LINE: {user.displayName ?? "ไม่ระบุชื่อ"} · {user.lineId}</p>
                </div>
                <StatusBadge tone={user.currentRole === "doctor" ? "success" : "neutral"}>
                  {user.currentRole === "doctor" ? "แพทย์ปัจจุบัน" : "บัญชีลูกค้า"}
                </StatusBadge>
              </div>
              <AdminDoctorProfileForm
                userId={user.id}
                accountName={user.displayName ?? user.lineId}
                fullName={user.fullName}
                specialty={user.doctorSpecialty}
                licenseNumber={user.doctorLicenseNumber}
                bio={user.doctorBio}
                approved={user.currentRole === "doctor" && user.staffStatus === "approved"}
              />
              <AdminStaffFileControls
                userId={user.id}
                userName={user.name}
                profilePhotoUrl={user.profilePhotoUrl}
                profilePhotoName={user.profilePhotoName}
                licenseProofUrl={user.licenseProofUrl}
                licenseProofName={user.licenseProofName}
              />
            </article>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-lg font-bold text-text">รายการบุคลากร</h2>
          <StatusBadge tone={data.unavailable ? "danger" : "success"}>{data.unavailable ? "ฐานข้อมูลออฟไลน์" : "พร้อมใช้งาน"}</StatusBadge>
        </div>

        <div className="rounded-[8px] border border-border bg-white/85 p-3 shadow-payment-card">
          <nav aria-label="สถานะบุคลากร" className="grid grid-cols-3 gap-2">
            {staffTabs.map((tab) => {
              const active = data.filters.status === tab.status;

              return (
                <Link
                  key={tab.status}
                  href={getAdminUsersHref(tab.status, 1, data.filters.query, data.filters.doctorQuery)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-10 items-center justify-center rounded-[8px] border px-2 text-center text-[11px] font-bold leading-4 transition",
                    active
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-white text-muted hover:bg-primary/5 hover:text-primary"
                  )}
                >
                  {tab.label} ({data.summary[tab.summaryKey]})
                </Link>
              );
            })}
          </nav>

          <form action="/admin/users" method="get" className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input type="hidden" name="status" value={data.filters.status} />
            {data.filters.doctorQuery ? <input type="hidden" name="doctorQ" value={data.filters.doctorQuery} /> : null}
            <div className="min-w-0 flex-1">
              <SearchField
                name="q"
                label="ค้นหาบุคลากร"
                placeholder="ค้นหาชื่อหรือ LINE ID"
                defaultValue={data.filters.query}
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" size="md" className="flex-1 sm:flex-none">
                ค้นหา
              </Button>
              {data.filters.query ? (
                <Link
                  href={getAdminUsersHref(data.filters.status, 1, "", data.filters.doctorQuery)}
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-control border border-border bg-white px-4 text-sm font-semibold text-primary sm:flex-none"
                >
                  ล้าง
                </Link>
              ) : null}
            </div>
          </form>

          <p className="mt-2 text-[11px] font-semibold text-muted">
            พบ {data.pagination.total} รายการ · แสดงสูงสุด {data.pagination.pageSize} รายการต่อหน้า
          </p>
        </div>

        {data.unavailable ? (
          <EmptyQueue
            title="ยังไม่ได้เชื่อมต่อฐานข้อมูล"
            body="ตั้งค่าฐานข้อมูลและเตรียมโครงสร้างข้อมูลก่อนใช้คิวอนุมัติจริงของผู้ดูแล"
          />
        ) : data.users.length === 0 ? (
          <EmptyQueue
            title={data.filters.query ? "ไม่พบบุคลากรที่ค้นหา" : "ไม่มีบุคลากรในสถานะนี้"}
            body={
              data.filters.query
                ? "ลองตรวจสอบชื่อหรือ LINE ID แล้วค้นหาอีกครั้ง"
                : "เมื่อมีข้อมูลบุคลากรในสถานะนี้ ระบบจะแสดงรายการที่นี่"
            }
          />
        ) : null}

        {data.bookingEmailUnavailable ? (
          <p role="status" className="text-xs font-semibold text-muted">การตั้งค่าอีเมลรับแจ้งเตือนนัดยังไม่พร้อมใช้งาน</p>
        ) : null}

        {data.users.map((user) => {
          const Icon = roleIcons[user.requestedRole];
          const tone = getStatusTone(user);

          return (
            <article key={user.lineId} className="rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
              <div className="flex gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-[8px] bg-primary/10 text-primary">
                  <Icon aria-hidden="true" className="size-5" strokeWidth={2.1} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-text">{user.name}</h3>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-muted">{user.lineId}</p>
                    </div>
                    <StatusBadge tone={tone}>{formatStatus(user)}</StatusBadge>
                  </div>
                  <p className="mt-3 text-xs leading-5 text-muted">{user.profile}</p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                <InfoTile label="ปัจจุบัน" value={formatRole(user.currentRole)} />
                <InfoTile label="สิทธิ์ที่ขอ" value={formatRole(user.requestedRole)} />
              </div>

              {user.requestedRole !== "customer" || user.currentRole !== "customer" ? (
                <>
                  {user.requestedRole === "doctor" || user.currentRole === "doctor" ? (
                    <AdminDoctorProfileForm
                      userId={user.id}
                      accountName={user.displayName ?? user.lineId}
                      fullName={user.fullName}
                      specialty={user.doctorSpecialty}
                      licenseNumber={user.doctorLicenseNumber}
                      bio={user.doctorBio}
                      approved={user.currentRole === "doctor" && user.staffStatus === "approved"}
                    />
                  ) : null}
                  <AdminStaffFileControls
                    userId={user.id}
                    userName={user.name}
                    profilePhotoUrl={user.profilePhotoUrl}
                    profilePhotoName={user.profilePhotoName}
                    licenseProofUrl={user.licenseProofUrl}
                    licenseProofName={user.licenseProofName}
                  />
                </>
              ) : null}

              {user.bookingAlertEmail !== undefined && (user.currentRole === "doctor" || user.currentRole === "admin") ? (
                <AdminStaffBookingEmailForm userId={user.id} role={user.currentRole} email={user.bookingAlertEmail} />
              ) : null}

              <div className="mt-4 flex flex-col gap-3 border-t border-border/70 pt-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-muted">
                  <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">{user.submittedAt}</span>
                </div>
                <AdminUserActionButtons
                  allowReactivation
                  user={user}
                  isCurrentUser={user.id === currentUserId}
                />
              </div>
            </article>
          );
        })}

        {!data.unavailable && data.pagination.total > 0 ? (
          <nav
            aria-label="หน้ารายการบุคลากร"
            className="flex items-center justify-between gap-3 rounded-[8px] border border-border bg-white/85 p-3 text-xs shadow-payment-card"
          >
            <StaffPaginationLink
              href={getAdminUsersHref(
                data.filters.status,
                data.pagination.page - 1,
                data.filters.query,
                data.filters.doctorQuery
              )}
              disabled={data.pagination.page <= 1}
            >
              ก่อนหน้า
            </StaffPaginationLink>
            <p className="text-center font-semibold text-muted">
              หน้า {data.pagination.page} จาก {data.pagination.totalPages}
            </p>
            <StaffPaginationLink
              href={getAdminUsersHref(
                data.filters.status,
                data.pagination.page + 1,
                data.filters.query,
                data.filters.doctorQuery
              )}
              disabled={data.pagination.page >= data.pagination.totalPages}
            >
              ถัดไป
            </StaffPaginationLink>
          </nav>
        ) : null}
      </section>

      <section className="rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
        <h2 className="font-headline text-lg font-bold text-text">มาตรการคุมการอนุมัติ</h2>
        <div className="mt-3 flex flex-col">
          {auditItems.map((item, index) => (
            <div key={item} className={cn("flex gap-3 py-3", index !== auditItems.length - 1 && "border-b border-border/70")}>
              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />
              <p className="text-sm leading-5 text-muted">{item}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function StaffPaginationLink({
  children,
  disabled,
  href
}: {
  children: string;
  disabled: boolean;
  href: Route;
}) {
  const className =
    "inline-flex h-9 min-w-20 items-center justify-center rounded-[8px] border border-border px-3 font-bold";

  if (disabled) {
    return <span className={`${className} cursor-not-allowed text-muted/50`}>{children}</span>;
  }

  return (
    <Link href={href} className={`${className} bg-white text-primary`}>
      {children}
    </Link>
  );
}

function getAdminUsersHref(status: AdminStaffTab, page = 1, query = "", doctorQuery = ""): Route {
  const params = new URLSearchParams({
    status
  });

  if (page > 1) {
    params.set("page", String(page));
  }

  if (query) {
    params.set("q", query);
  }

  if (doctorQuery) {
    params.set("doctorQ", doctorQuery);
  }

  return `/admin/users?${params.toString()}` as Route;
}

function EmptyQueue({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[8px] border border-dashed border-border bg-white/65 p-5 text-center">
      <h3 className="text-sm font-bold text-text">{title}</h3>
      <p className="mt-2 text-xs leading-5 text-muted">{body}</p>
    </div>
  );
}
