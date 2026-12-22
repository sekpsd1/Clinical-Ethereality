import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminAppointmentCalendar } from "@/features/admin/AdminAppointmentCalendar";
import { AdminDateScheduleEditor } from "@/features/admin/AdminDateScheduleEditor";
import { AdminCustomerSearch } from "@/features/admin/AdminCustomerSearch";
import { searchCustomersAction } from "@/features/admin/customers/search";

const auth = vi.hoisted(() => vi.fn());
const lookup = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/guards", () => ({ requireAdminSession: auth }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { user: { findMany: lookup } } }));
vi.mock("@/features/admin/schedules/actions", () => ({
  createDoctorAvailabilityDateOverrideAction: vi.fn(),
  copyDoctorAvailabilityDateOverridesAction: vi.fn()
}));
vi.mock("@/features/admin/AdminCalendarSlotDrawer", () => ({ AdminCalendarSlotDrawer: () => null }));

function search(name: string) {
  const form = new FormData();
  form.set("name", name);
  return searchCustomersAction({ matches: [], message: "" }, form);
}

describe("admin shortcuts", () => {
  beforeEach(() => vi.resetAllMocks());

  it("guards the search before the database is queried", async () => {
    auth.mockRejectedValueOnce(new Error("forbidden"));
    await expect(search("customer")).rejects.toThrow("forbidden");
    expect(lookup).not.toHaveBeenCalled();
  });

  it("rejects blank and oversized lookups", async () => {
    for (const q of [" ", "A", "A".repeat(81)]) expect((await search(q)).matches).toEqual([]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("restricts and caps results, escapes LIKE and only returns masked identifiers", async () => {
    lookup.mockResolvedValue(Array.from({length: 21}, (_, i) => ({
      id: String(i), displayName: "A_B%", lineUserId: "private123456"
    })));
    const result = await search(" A_B% ");
    expect(lookup).toHaveBeenCalledWith(expect.objectContaining({
      where: {role:"customer", status:{in:["active","suspended","archived"]}, displayName:{contains:"A\\_B\\%"}},
      select: {id:true, displayName:true, lineUserId:true}, take:21
    }));
    expect(result.matches).toHaveLength(20);
    expect(result.matches[0].reference).toBe("LINE •••123456");
    expect(JSON.stringify(result)).not.toContain("private");
  });

  it("distinguishes no matches from lookup failure", async () => {
    lookup.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("private"));
    expect((await search("example")).message).toContain("ไม่พบ");
    expect((await search("example")).message).toContain("ชั่วคราว");
  });

  it("shows the name search and reference shortcut", () => {
    const html = renderToStaticMarkup(<AdminCustomerSearch>recent</AdminCustomerSearch>);
    expect(html).toContain("ค้นหาลูกค้าด้วยชื่อ LINE");
    expect(html).toContain("/admin/schedules");
    expect(html).toContain("recent");
  });

  it("shows the add shortcut even before a calendar is loaded", () => {
    const html = renderToStaticMarkup(<AdminAppointmentCalendar data={{
      dateLabel:"", dateValue:"2030-03-09", view:"day", doctors:[], selectedDoctorId:"", days:[]
    }} workingHoursDoctors={[]} dateOverrides={[]} />);
    expect(html).toContain("เพิ่มตารางแพทย์");
    expect(html).toContain('disabled=""');
  });

  it("limits new slots to availability and keeps the existing editor for closing days", () => {
    const render = (availableOnly:boolean) => renderToStaticMarkup(<AdminDateScheduleEditor
      selectedDate="2030-03-09" selectedDoctorId="demo" doctors={[]} overrides={[]} availableOnly={availableOnly} />);
    expect(render(true)).toContain("เพิ่มช่วงเวลาตรวจ");
    expect(render(true)).toContain('value="2030-03-09"');
    expect(render(true)).not.toContain('value="closed"');
    expect(render(false)).toContain('value="closed"');
  });
});
