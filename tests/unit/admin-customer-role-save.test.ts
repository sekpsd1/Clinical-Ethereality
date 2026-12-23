import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), set: vi.fn(), redirect: vi.fn(), update: vi.fn(),
  findUnique: vi.fn(), audit: vi.fn(), refresh: vi.fn()
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, RedirectType: { replace: "replace" } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: mocks.set }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));
vi.mock("@/lib/auth/guards", () => ({ requireAdminSession: async () => ({ userId: "actor", role: "admin" }) }));
vi.mock("@/lib/permissions", () => ({ assertPermission: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/features/admin/users/staff-files", () => ({ uploadAdminStaffFile: vi.fn() }));

import { updateCustomerRoleAction, updateUserRoleAction } from "@/features/admin/users/actions";

const idle = { status: "idle", message: "" } as const;
function form(role = "admin", id = "customer") {
  const data = new FormData();
  data.set("role", role);
  data.set("userId", id);
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUnique.mockResolvedValue({ role: "customer", status: "active" });
  mocks.transaction.mockImplementation((work) => work({
    user: { findUnique: mocks.findUnique, update: mocks.update },
    auditLog: { create: mocks.audit },
    fileAttachment: { findMany: async () => [] }
  }));
  mocks.redirect.mockImplementation(() => { throw new Error("NEXT_REDIRECT"); });
});

it.each([
  ["active", "approved"], ["suspended", "inactive"], ["archived", "inactive"], ["pending_review", "pending"]
])("replaces customer detail after an audited change for %s", async (status, tab) => {
  mocks.findUnique.mockResolvedValue({ role: "customer", status });
  await expect(updateCustomerRoleAction(idle, form())).rejects.toThrow("NEXT_REDIRECT");
  expect(mocks.update).toHaveBeenCalledWith({ where: { id: "customer" }, data: { role: "admin" } });
  expect(mocks.audit).toHaveBeenCalledOnce();
  expect(mocks.set).toHaveBeenCalledWith("staff-role-notice", "admin", expect.objectContaining({ path: "/admin/users", maxAge: 30 }));
  expect(mocks.redirect).toHaveBeenCalledWith("/admin/users?status=" + tab, "replace");
});

it("does not announce success on rollback, missing accounts or prohibited changes", async () => {
  mocks.audit.mockRejectedValueOnce(new Error("private"));
  const failed = await updateCustomerRoleAction(idle, form());
  expect(failed.status).toBe("error");
  expect(failed.message).not.toContain("private");
  mocks.findUnique.mockResolvedValueOnce(null);
  expect((await updateCustomerRoleAction(idle, form())).message).toContain("ไม่พบบัญชี");
  for (const data of [form("admin", "actor"), form("doctor"), form("pharmacist")]) {
    expect((await updateCustomerRoleAction(idle, data)).status).toBe("error");
  }
  expect(mocks.set).not.toHaveBeenCalled();
  expect(mocks.redirect).not.toHaveBeenCalled();
});

it("keeps unchanged customer and staff list responses inline", async () => {
  expect((await updateCustomerRoleAction(idle, form("customer"))).message).toContain("อยู่แล้ว");
  expect(mocks.update).not.toHaveBeenCalled();
  expect((await updateUserRoleAction(idle, form())).status).toBe("success");
  expect(mocks.redirect).not.toHaveBeenCalled();
  expect(mocks.set).not.toHaveBeenCalled();
});
