"use client";

import { AdminDateScheduleEditor } from "./AdminDateScheduleEditor";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarDays, Plus, Stethoscope } from "lucide-react";
import { AdminCalendarSlotDrawer } from "@/features/admin/AdminCalendarSlotDrawer";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { buildAdminCalendarTimeRows } from "@/features/admin/schedules/calendar-grid";
import { moveCalendarDate } from "@/features/admin/schedules/calendar-navigation";
import type { AdminAppointmentCalendarData, AdminAppointmentCalendarSlot, AdminDoctorAvailabilityDateOverride, AdminDoctorOption } from "@/features/admin/schedules/types";
import { NEW_CONSULTATION_DURATION_MINUTES } from "@/features/consultations/duration-policy";

const statusPresentation = {
  available: { label: "ว่าง", tone: "success", className: "border-success/25 bg-success/10 text-success" },
  blocked: { label: "ไม่ว่าง", tone: "danger", className: "border-danger/25 bg-danger/10 text-danger" },
  pending_payment: { label: "ไม่ว่าง", tone: "danger", className: "border-danger/25 bg-danger/10 text-danger" },
  scheduled: { label: "ไม่ว่าง", tone: "danger", className: "border-danger/25 bg-danger/10 text-danger" },
  live: { label: "ไม่ว่าง", tone: "danger", className: "border-danger/25 bg-danger/10 text-danger" },
  closed: { label: "-", tone: "neutral", className: "border-border bg-surface text-muted" }
} as const;

export function AdminAppointmentCalendar({ data, workingHoursDoctors, dateOverrides }: { data: AdminAppointmentCalendarData; workingHoursDoctors: AdminDoctorOption[]; dateOverrides: AdminDoctorAvailabilityDateOverride[] }) {
  const [doctorId, setDoctorId] = useState(data.selectedDoctorId);
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(data.dateValue);
  const target = workingHoursDoctors.find((doctor) => doctor.id === doctorId && data.doctors.some((entry) => entry.id === doctorId));
  const [selectedSlot, setSelectedSlot] = useState<{ dateValue: string; slot: AdminAppointmentCalendarSlot } | null>(null);
  const calendarHref = (date: string, view = data.view) => ({ pathname: "/admin/schedules", query: { doctor: data.selectedDoctorId, date, view }, hash: "doctor-schedule" });
  const timeRows = useMemo(() => buildAdminCalendarTimeRows(data.days.flatMap((day) => day.slots.map((slot) => slot.timeLabel))), [data.days]);
  const gridDays = data.view === "day" ? data.days.slice(0, 1) : data.days;
  const selectedDoctor = data.doctors.find((doctor) => doctor.id === data.selectedDoctorId);
  const gridTemplateColumns = `72px repeat(${Math.max(gridDays.length, 1)}, minmax(128px, 1fr))`;

  return <section id="doctor-schedule" className="scroll-mt-4 rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
    <div className="flex items-start justify-between gap-3"><div><h2 className="font-headline text-lg font-bold text-text">ปฏิทินนัดหมายแพทย์</h2><p className="mt-1 text-xs leading-5 text-muted">เลือกแพทย์ก่อนดูช่วงเวลานัดหมาย โดยปฏิทินไม่แสดงข้อมูลผู้ป่วย</p></div><CalendarDays aria-hidden="true" className="size-5 shrink-0 text-primary" /></div>
    <form action="/admin/schedules#doctor-schedule" method="get" className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]"><input type="hidden" name="date" value={data.dateValue} /><input type="hidden" name="view" value={data.view} /><label className="text-xs font-bold text-text">เลือกแพทย์<select required name="doctor" value={doctorId} onChange={(event) => { setDoctorId(event.target.value); setAdding(false); }} className="mt-1 h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-semibold text-text"><option value="">เลือกแพทย์เพื่อดูปฏิทิน</option>{data.doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}</select></label><button type="submit" className="mt-5 inline-flex min-h-10 items-center justify-center gap-2 rounded-[8px] bg-primary px-4 text-sm font-bold text-white"><Stethoscope aria-hidden="true" className="size-4" />แสดงปฏิทิน</button></form>
    <button type="button" disabled={!target} aria-expanded={adding}
      onClick={() => setAdding(!adding)}
      className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-[8px] bg-primary px-4 text-sm font-bold text-white disabled:opacity-50">
      <Plus aria-hidden="true" className="size-4" />{adding ? "ปิดแบบฟอร์ม" : "เพิ่มตารางแพทย์"}
    </button>
    {adding && target ? (
      <div className="mt-4 space-y-3">
        <label className="block text-sm font-bold text-text">
          วันที่เปิดรับนัด
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)}
            className="mt-1 block h-11 w-full rounded-[8px] border border-border bg-white px-3 sm:w-auto" />
        </label>
        {/^\d{4}-\d{2}-\d{2}$/.test(date) && <>
          <AdminDateScheduleEditor key={target.id + ":" + date} doctors={[target]} overrides={dateOverrides}
            availableOnly selectedDate={date} selectedDoctorId={target.id} />
          <Link className="inline-flex min-h-11 items-center text-sm font-bold text-primary"
            href={{ pathname: "/admin/schedules", query: { doctor: target.id, date, view: "day" }, hash: "doctor-schedule" }}
            onClick={() => setAdding(false)}>ดูปฏิทินวันที่เลือก</Link>
        </>}
      </div>
    ) : null}
    {adding ? null : !data.selectedDoctorId || doctorId !== data.selectedDoctorId ? <p className="mt-4 rounded-[8px] border border-dashed border-border bg-white/65 p-4 text-center text-xs font-semibold leading-5 text-muted">เลือกแพทย์ แล้วกดเพิ่มตารางแพทย์เพื่อเปิดเวลารับนัด หรือแสดงปฏิทินเพื่อดูตารางเดิม</p> : <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3"><div className="flex gap-1">{(["day", "week", "month"] as const).map((view) => <Link key={view} href={calendarHref(data.dateValue, view)} className={`rounded-[8px] px-3 py-2 text-xs font-bold ${data.view === view ? "bg-primary text-white" : "bg-surface text-primary"}`}>{view === "day" ? "วัน" : view === "week" ? "สัปดาห์" : "เดือน"}</Link>)}</div><div className="flex items-center gap-2 text-xs font-bold text-text"><Link href={calendarHref(moveCalendarDate(data.dateValue, data.view, -1))} className="rounded-[8px] border border-border px-2 py-1">ก่อนหน้า</Link><span>{data.dateLabel}</span><Link href={calendarHref(moveCalendarDate(data.dateValue, data.view, 1))} className="rounded-[8px] border border-border px-2 py-1">ถัดไป</Link></div></div>
      {data.view === "month" ? <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">{data.days.map((day) => { const availableCount = day.slots.filter((slot) => slot.status === "available").length; return <Link key={day.dateValue} href={calendarHref(day.dateValue, "day")} className="rounded-[8px] border border-border bg-white p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-text">{day.dateLabel}</p><StatusBadge tone={availableCount ? "success" : "neutral"}>{availableCount} ช่วงว่าง</StatusBadge></div><p className="mt-2 text-xs text-muted">{availableCount ? "มีเวลารับนัด" : "-"}</p></Link>; })}</div> : selectedDoctor ? <ScheduleGrid days={gridDays} doctor={selectedDoctor} timeRows={timeRows} gridTemplateColumns={gridTemplateColumns} onSelect={(dateValue, slot) => setSelectedSlot({ dateValue, slot })} /> : null}
    </>}
    {selectedSlot ? <AdminCalendarSlotDrawer dateValue={selectedSlot.dateValue} slot={selectedSlot.slot} doctors={workingHoursDoctors} overrides={dateOverrides} onClose={() => setSelectedSlot(null)} /> : null}
  </section>;
}

function ScheduleGrid({ days, doctor, timeRows, gridTemplateColumns, onSelect }: { days: AdminAppointmentCalendarData["days"]; doctor: Pick<AdminDoctorOption, "id" | "name">; timeRows: string[]; gridTemplateColumns: string; onSelect: (dateValue: string, slot: AdminAppointmentCalendarSlot) => void }) {
  return <div className="mt-3 overflow-x-auto rounded-[8px] border border-border"><div style={{ minWidth: days.length > 1 ? "960px" : "320px" }}><div className="grid border-b border-border bg-surface/70" style={{ gridTemplateColumns }}><div className="px-3 py-2 text-[11px] font-bold text-muted">เวลา</div>{days.map((day) => <div key={day.dateValue} className="border-l border-border px-3 py-2 text-xs font-bold text-text">{day.dateLabel}</div>)}</div>{timeRows.map((timeLabel) => <div key={timeLabel} className="grid border-b border-border last:border-b-0" style={{ gridTemplateColumns }}><div className="px-3 py-3 text-xs font-bold text-text">{timeLabel}</div>{days.map((day) => { const slot = day.slots.find((item) => item.timeLabel === timeLabel) ?? createClosedSlot(day.dateValue, timeLabel, doctor); return <div key={day.dateValue} className="border-l border-border p-2"><CalendarCell slot={slot} onOpen={() => onSelect(day.dateValue, slot)} /></div>; })}</div>)}</div></div>;
}

function createClosedSlot(dateValue: string, timeLabel: string, doctor: Pick<AdminDoctorOption, "id" | "name">): AdminAppointmentCalendarSlot {
  return { id: `closed:${doctor.id}:${dateValue}:${timeLabel}`, doctorId: doctor.id, doctorName: doctor.name, availabilityId: "", scheduledAtIso: new Date(`${dateValue}T${timeLabel}:00+07:00`).toISOString(), timeLabel, status: "closed", statusLabel: "-", slotMinutes: NEW_CONSULTATION_DURATION_MINUTES, lockExpiresAt: null };
}

function CalendarCell({ slot, onOpen }: { slot: AdminAppointmentCalendarSlot; onOpen: () => void }) {
  const presentation = statusPresentation[slot.status];
  return <button type="button" onClick={onOpen} aria-label={`จัดการช่วงเวลา ${slot.timeLabel}: ${presentation.label}`} className={`min-h-16 w-full rounded-[8px] border p-2 text-left ${presentation.className}`}><span className="flex items-start justify-between gap-2"><span className="text-xs font-bold">{presentation.label}</span><span className="rounded-[6px] bg-white/75 p-1 text-primary shadow-sm"><Plus className="size-3.5" /></span></span>{slot.status === "pending_payment" || slot.status === "scheduled" || slot.status === "live" ? <span className="mt-1 block text-[10px] font-semibold">{slot.statusLabel}</span> : null}{slot.lockExpiresAt ? <span className="mt-1 block text-[10px] font-semibold text-warning">ล็อกถึง {slot.lockExpiresAt}</span> : null}</button>;
}
