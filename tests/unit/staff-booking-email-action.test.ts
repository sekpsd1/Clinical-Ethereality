import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveStaffBookingEmailAction } from "@/features/admin/users/booking-email-actions";

const mocks = vi.hoisted(() => {
  const tx = {
    user: { findFirst: vi.fn(), findUnique: vi.fn() },
    staffBookingEmailRecipient: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() }
  };
  return { tx, transaction: vi.fn(), requireActiveAdminSession: vi.fn(), revalidatePath: vi.fn() };
});
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/auth/guards", () => ({ requireActiveAdminSession: mocks.requireActiveAdminSession }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

const workAddress = "staff@example.invalid";

function submit(role = "doctor", intent = "save", email = workAddress) {
  const form = new FormData();
  form.set("userId", "staff-user");
  form.set("role", role);
  form.set("intent", intent);
  form.set("email", email);
  return saveStaffBookingEmailAction({ status: "idle", message: "" }, form);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireActiveAdminSession.mockResolvedValue({ userId: "actor" });
  mocks.transaction.mockImplementation(async (run) => run(mocks.tx));
  mocks.tx.user.findFirst.mockResolvedValue({ id: "actor" });
  mocks.tx.user.findUnique.mockResolvedValue({ role: "doctor", status: "active", doctorProfile: { status: "approved" } });
});

describe("staff booking email settings", () => {
  it("saves the approved doctor's work mailbox and audits without the address", async () => {
    expect(await submit()).toMatchObject({ status: "success" });
    expect(mocks.tx.staffBookingEmailRecipient.upsert).toHaveBeenCalledWith({
      where: { key: "doctor:staff-user" },
      create: { key: "doctor:staff-user", userId: "staff-user", email: workAddress },
      update: { userId: "staff-user", email: workAddress }
    });
    expect(mocks.tx.auditLog.create).toHaveBeenCalledOnce();
    expect(JSON.stringify(mocks.tx.auditLog.create.mock.calls)).not.toContain(workAddress);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/users");
  });

  it("replaces the selection on the singleton Admin row", async () => {
    mocks.tx.user.findUnique.mockResolvedValue({ role: "admin", status: "active" });
    mocks.tx.staffBookingEmailRecipient.findUnique.mockResolvedValue({ userId: "prior-admin", email: "prior@example.invalid" });
    expect(await submit("admin")).toMatchObject({ status: "success" });
    expect(mocks.tx.staffBookingEmailRecipient.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: "admin" }, update: { userId: "staff-user", email: workAddress }
    }));
  });

  it("prevents clearing the current Admin selection from a stale form", async () => {
    mocks.tx.user.findUnique.mockResolvedValue({ role: "admin", status: "active" });
    mocks.tx.staffBookingEmailRecipient.deleteMany.mockResolvedValue({ count: 0 });
    expect(await submit("admin", "clear")).toMatchObject({ status: "error" });
    expect(mocks.tx.staffBookingEmailRecipient.deleteMany).toHaveBeenCalledWith({ where: { key: "admin", userId: "staff-user" } });
    expect(mocks.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("clears a doctor's mailbox and audits the removal", async () => {
    mocks.tx.staffBookingEmailRecipient.deleteMany.mockResolvedValue({ count: 1 });
    expect(await submit("doctor", "clear")).toMatchObject({ status: "success" });
    expect(mocks.tx.staffBookingEmailRecipient.deleteMany).toHaveBeenCalledWith({ where: { key: "doctor:staff-user", userId: "staff-user" } });
    expect(mocks.tx.auditLog.create).toHaveBeenCalledOnce();
  });

  it("requires an active Admin and rejects a forged role, unapproved doctor or invalid address", async () => {
    mocks.requireActiveAdminSession.mockRejectedValueOnce(new Error("Denied"));
    await expect(submit()).rejects.toThrow("Denied");
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(await submit("doctor", "save", "invalid")).toMatchObject({ status: "error" });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(await submit("admin")).toMatchObject({ status: "error" });
    mocks.tx.user.findUnique.mockResolvedValue({ role: "doctor", status: "active", doctorProfile: { status: "pending_review" } });
    expect(await submit()).toMatchObject({ status: "error" });
    expect(mocks.tx.staffBookingEmailRecipient.upsert).not.toHaveBeenCalled();
  });
});
