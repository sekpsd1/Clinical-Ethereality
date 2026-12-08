"use client";

import { useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/design-system/variants";
import { saveStaffBookingEmailAction, type BookingEmailActionState } from "@/features/admin/users/booking-email-actions";

export function AdminStaffBookingEmailForm({
  userId, role, email
}: {
  userId: string;
  role: "doctor" | "admin";
  email: string | null;
}) {
  const [state, action, pending] = useActionState<BookingEmailActionState, FormData>(saveStaffBookingEmailAction, { status: "idle", message: "" });
  const [draft, setDraft] = useState(email ?? "");
  useEffect(() => setDraft(email ?? ""), [email]);
  const selectingAdmin = role === "admin" && !email;
  return (
    <form action={action} className="mt-4 border-t border-border/70 pt-3">
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="role" value={role} />
      <label className="flex flex-col gap-1.5 text-xs font-bold text-text">
        อีเมลรับแจ้งเตือนนัด
        <input
          type="email"
          name="email"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          maxLength={254}
          autoComplete="off"
          required
          className="min-h-11 w-full rounded-control border border-border bg-white px-3 text-sm font-normal text-text outline-none focus:border-primary"
        />
      </label>
      <p className="mt-1.5 text-xs leading-5 text-muted">
        {selectingAdmin
          ? "ใช้อีเมลทำงานที่คลินิกยืนยันแล้ว การเลือกบัญชีนี้จะแทนผู้รับฝั่งแอดมินคนเดิม"
          : role === "admin"
            ? "บัญชีนี้เป็นผู้รับแจ้งเตือนนัดฝั่งแอดมิน"
            : "ใช้อีเมลทำงานที่คลินิกยืนยันแล้ว ระบบจะแจ้งเฉพาะนัดของแพทย์บัญชีนี้"}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="submit" size="md" name="intent" value="save" disabled={pending}>
          {selectingAdmin ? "เลือกเป็นผู้รับแจ้งเตือน" : "บันทึกอีเมล"}
        </Button>
        {email ? (
          <Button type="submit" size="md" variant="secondary" name="intent" value="clear" formNoValidate disabled={pending}>
            ล้างอีเมล
          </Button>
        ) : null}
      </div>
      {state.status !== "idle" ? (
        <p role="status" className={cn("mt-2 text-xs font-semibold", state.status === "error" ? "text-danger" : "text-success")}>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
