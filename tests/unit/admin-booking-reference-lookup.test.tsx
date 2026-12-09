import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminBookingReferenceLookup } from "@/features/admin/AdminBookingReferenceLookup";
import { lookupAdminBookingReference } from "@/features/admin/schedules/booking-reference-lookup";
import { getConsultationReference } from "@/features/consultations/reference";

const mocks = vi.hoisted(() => ({ requireAdmin: vi.fn(), findMany: vi.fn() }));
vi.mock("@/lib/auth/guards", () => ({ requireActiveAdminSession: mocks.requireAdmin }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { consultation: { findMany: mocks.findMany } } }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

const calendar = { dateValue: "2031-01-02", view: "day", selectedDoctorId: "" } as const;
const booking = {
  id: "private-booking-abc123",
  scheduledAt: new Date("2031-01-02T03:00:00.000Z"),
  status: "pending_payment",
  slotLock: null,
  doctor: { user: { fullName: null, displayName: "แพทย์ทดสอบหนึ่ง" } },
  payment: null
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAdmin.mockResolvedValue({ userId: "test-admin" });
  mocks.findMany.mockResolvedValue([booking]);
});

describe("Admin booking reference", () => {
  it("looks up a reserved consultation without a payment row", async () => {
    const reference = getConsultationReference(booking.id);
    const result = await lookupAdminBookingReference(` ${reference.toLowerCase()} `);
    expect(result).toMatchObject({ state: "found", reference: "CONSULT-ABC123",
      bookings: [{ doctorName: "แพทย์ทดสอบหนึ่ง", status: { label: "จองแล้ว รอชำระเงิน" } }] });
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { endsWith: "abc123" } }
    }));
    const html = renderToStaticMarkup(<AdminBookingReferenceLookup result={result} calendar={calendar} />);
    expect(html).toContain("10:00");
    expect(html).toContain("จองแล้ว รอชำระเงิน");
    expect(html).not.toContain(booking.id);
  });

  it("shows all matches and asks for context when short codes collide", async () => {
    mocks.findMany.mockResolvedValueOnce([
      booking,
      { ...booking, id: "another-booking-abc123",
        doctor: { user: { fullName: null, displayName: "แพทย์ทดสอบสอง" } } }
    ]);
    const result = await lookupAdminBookingReference("CONSULT-ABC123");
    const html = renderToStaticMarkup(<AdminBookingReferenceLookup result={result} calendar={calendar} />);
    expect(html).toContain("พบหลายรายการที่ใช้เลขเดียวกัน");
    expect(html).toContain("แพทย์ทดสอบหนึ่ง");
    expect(html).toContain("แพทย์ทดสอบสอง");
  });

  it("distinguishes an expired reservation from one waiting for payment", async () => {
    mocks.findMany.mockResolvedValueOnce([{ ...booking, slotLock: { expiresAt: new Date("2000-01-01T00:00:00Z") } }]);
    expect(await lookupAdminBookingReference("CONSULT-ABC123")).toMatchObject({
      state: "found", bookings: [{ status: { label: "หมดเวลาสำรองนัด" } }]
    });
  });

  it("requires an active Admin and rejects malformed references before querying appointments", async () => {
    mocks.requireAdmin.mockRejectedValueOnce(new Error("Denied"));
    await expect(lookupAdminBookingReference("CONSULT-ABC123")).rejects.toThrow("Denied");
    expect(await lookupAdminBookingReference("CONSULT-%ABC")).toEqual({ state: "invalid" });
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
