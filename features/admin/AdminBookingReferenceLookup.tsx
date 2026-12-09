import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/SearchField";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { lookupAdminBookingReference } from "@/features/admin/schedules/booking-reference-lookup";
import type { AdminAppointmentCalendarData } from "@/features/admin/schedules/types";

export function AdminBookingReferenceLookup({ result, calendar }: {
  result: Awaited<ReturnType<typeof lookupAdminBookingReference>>;
  calendar: Pick<AdminAppointmentCalendarData, "dateValue" | "selectedDoctorId" | "view">;
}) {
  return (
    <section className="rounded-card border border-border bg-white/85 p-4 shadow-payment-card">
      <h2 className="font-headline text-lg font-bold text-text">ค้นหานัดด้วยเลขอ้างอิง</h2>
      <form action="/admin/schedules" method="get" className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input type="hidden" name="date" value={calendar.dateValue} />
        <input type="hidden" name="doctor" value={calendar.selectedDoctorId} />
        <input type="hidden" name="view" value={calendar.view} />
        <div className="min-w-0 flex-1">
          <SearchField
            label="เลขอ้างอิงนัดหมาย"
            name="reference"
            placeholder="เช่น CONSULT-ABC123"
            defaultValue={result && "reference" in result ? result.reference : ""}
            maxLength={24}
            autoComplete="off"
            required
          />
        </div>
        <Button type="submit">ค้นหา</Button>
      </form>

      {result?.state === "invalid" ? (
        <p role="status" className="mt-3 text-sm text-danger">ตรวจรูปแบบเลขอ้างอิง เช่น CONSULT-ABC123</p>
      ) : result?.state === "unavailable" ? (
        <p role="status" className="mt-3 text-sm text-danger">ค้นหานัดหมายไม่ได้ กรุณาลองอีกครั้ง</p>
      ) : result?.state === "found" ? (
        result.bookings.length === 0 ? (
          <p role="status" className="mt-3 text-sm text-muted">ไม่พบนัดที่ตรงกับเลขอ้างอิงนี้</p>
        ) : (
          <div className="mt-3">
            {result.bookings.length > 1 ? (
              <p role="status" className="mb-2 text-sm text-muted">
                {result.truncated ? "แสดง 10 รายการล่าสุดจากหลายรายการที่ใช้เลขเดียวกัน" : "พบหลายรายการที่ใช้เลขเดียวกัน"}
                {" "}กรุณาเทียบชื่อแพทย์และวันเวลานัดกับลูกค้า
              </p>
            ) : null}
            <ul className="divide-y divide-border">
              {result.bookings.map((booking) => (
                <li key={booking.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div>
                    <p className="text-sm font-bold text-text">{booking.doctorName}</p>
                    <p className="text-xs text-muted">{booking.scheduledTime}</p>
                  </div>
                  <StatusBadge tone={booking.status.tone}>{booking.status.label}</StatusBadge>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : null}
    </section>
  );
}
