"use client";

import { useActionState, useMemo, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { createDoctorAvailabilityDateOverrideAction, type AdminScheduleActionState } from "@/features/admin/schedules/actions";
import { AdminDateScheduleCopyForm } from "@/features/admin/AdminDateScheduleCopyForm";
import type { AdminDoctorAvailabilityDateOverride, AdminDoctorOption } from "@/features/admin/schedules/types";
import { NEW_CONSULTATION_DURATION_MINUTES } from "@/features/consultations/duration-policy";

const initialState: AdminScheduleActionState = { status: "idle", message: "" };
const timeOptions = Array.from({ length: 96 }, (_, index) => {
  const totalMinutes = index * NEW_CONSULTATION_DURATION_MINUTES;
  const value = `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
  return { value, label: `${value} น.` };
});

export function AdminDateScheduleEditor({ doctors, overrides, selectedDate, selectedDoctorId, selectedStartTime, selectedEndTime, availableOnly = false }: { availableOnly?: boolean; doctors: AdminDoctorOption[]; overrides: AdminDoctorAvailabilityDateOverride[]; selectedDate: string; selectedDoctorId: string; selectedStartTime?: string; selectedEndTime?: string }) {
  const [createState, createAction, isCreating] = useActionState(createDoctorAvailabilityDateOverrideAction, initialState);
  const [overrideType, setOverrideType] = useState<"available" | "blocked" | "closed">("available");
  const doctorId = selectedDoctorId;
  const selectedDayLabel = useMemo(() => new Intl.DateTimeFormat("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${selectedDate}T00:00:00.000Z`)), [selectedDate]);

  const dailyOverrides = overrides.filter((item) => item.isActive && item.scheduleDateValue === selectedDate && item.doctorId === doctorId);
  const state = createState;
  const isPending = isCreating;
  const isDisabled = doctors.length === 0 || !doctorId || isPending;

  return (
    <section id="date-schedule-form" className="scroll-mt-4 rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-primary/10 text-primary"><CalendarPlus aria-hidden="true" className="size-5" /></span>
        <div><h2 className="font-headline text-lg font-bold text-text">จัดการเวลาตรวจของวันนั้น</h2></div>
      </div>

      <div className="mt-4 rounded-[8px] bg-primary/5 px-3 py-2 text-xs font-semibold text-text">วันที่เลือก: {selectedDayLabel}</div>
      <label className="mt-3 block"><span className="text-[11px] font-bold text-muted">แพทย์</span><select defaultValue={doctorId} disabled className="mt-1 h-11 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-semibold text-text outline-none disabled:opacity-70"><option value="">กรุณาเลือกแพทย์จากตารางด้านบน</option>{doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name} / {doctor.specialty}</option>)}</select></label>

      <form action={createAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input type="hidden" name="doctorId" value={doctorId} /><input type="hidden" name="scheduleDate" value={selectedDate} />
        <label className="block sm:col-span-2"><span className="text-[11px] font-bold text-muted">สถานะ</span><select name="type" value={overrideType} onChange={(event) => setOverrideType(event.target.value as typeof overrideType)} disabled={isDisabled} className="mt-1 h-11 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-semibold text-text"><option value="available">ว่าง — เปิดช่วงเวลาเฉพาะวัน</option>{!availableOnly && <><option value="blocked">ไม่ว่าง — บล็อกเฉพาะช่วงเวลา</option><option value="closed">- — ปิดทั้งวันที่เลือก</option></>}</select></label>
        {overrideType === "closed" ? <p className="sm:col-span-2 rounded-[8px] bg-[#ba1a1a]/10 px-3 py-2 text-xs font-semibold leading-5 text-[#93000a]">สถานะ “-” จะปิดทั้งวันที่เลือก และจะไม่บันทึกช่วงเวลาเริ่ม–สิ้นสุด</p> : <><label className="block"><span className="text-[11px] font-bold text-muted">เริ่ม</span><select name="startTime" defaultValue={selectedStartTime ?? "09:00"} disabled={isDisabled} className="mt-1 h-11 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-semibold text-text">{timeOptions.map((time) => <option key={time.value} value={time.value}>{time.label}</option>)}</select></label><label className="block"><span className="text-[11px] font-bold text-muted">สิ้นสุด</span><select name="endTime" defaultValue={selectedEndTime ?? "11:00"} disabled={isDisabled} className="mt-1 h-11 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-semibold text-text">{timeOptions.map((time) => <option key={time.value} value={time.value}>{time.label}</option>)}</select></label><label className="block sm:col-span-2"><span className="text-[11px] font-bold text-muted">ระยะเวลาต่อรอบ</span><input type="hidden" name="slotMinutes" value={NEW_CONSULTATION_DURATION_MINUTES} /><span className="mt-1 flex h-11 w-full items-center rounded-[8px] border border-border bg-surface px-3 text-sm font-semibold text-text">{NEW_CONSULTATION_DURATION_MINUTES} นาที (กำหนดตายตัว)</span></label></>}
        <label className="block sm:col-span-2"><span className="text-[11px] font-bold text-muted">หมายเหตุ</span><input name="notes" disabled={isDisabled} placeholder="เช่น เปิดตรวจเพิ่ม" className="mt-1 h-11 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-semibold text-text outline-none focus:border-primary" /></label>
        {state.status !== "idle" ? <p className={`sm:col-span-2 rounded-[8px] px-3 py-2 text-xs font-semibold ${state.status === "success" ? "bg-primary/10 text-primary" : "bg-[#ba1a1a]/10 text-[#93000a]"}`}>{state.message}</p> : null}
        <div className="sm:col-span-2"><button type="submit" disabled={isDisabled} className="h-11 w-full rounded-full bg-primary-gradient text-sm font-bold text-white shadow-payment-active disabled:opacity-50">{isPending ? "กำลังบันทึก..." : overrideType === "closed" ? "ปิดทั้งวันที่เลือก" : overrideType === "blocked" ? "เพิ่มช่วงไม่ว่าง" : "เพิ่มช่วงเวลาตรวจ"}</button></div>
      </form>

      {doctorId ? <AdminDateScheduleCopyForm doctorId={doctorId} sourceDate={selectedDate} sourceOverrides={dailyOverrides} /> : null}
    </section>
  );
}
