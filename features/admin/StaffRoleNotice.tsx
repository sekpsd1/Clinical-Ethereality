"use client";

import { useEffect, useState } from "react";
import type { AdminStaffTab } from "@/features/admin/users/types";

export function StaffRoleNotice({ tab }: { tab: AdminStaffTab }) {
  const [message, setMessage] = useState("");

  useEffect(() => {
    const role = document.cookie.split("; ").find((entry) => entry.startsWith("staff-role-notice="))?.split("=")[1];
    if (role !== "admin" && role !== "pharmacist") return;
    document.cookie = "staff-role-notice=; Path=/admin/users; Max-Age=0; SameSite=Strict";

    const label = role === "admin" ? "ผู้ดูแลระบบ" : "เภสัชกร";
    const hint = tab === "approved" ? "กรุณาให้ผู้ใช้ออกจากระบบแล้วเข้าใหม่"
      : tab === "inactive" ? "บัญชียังถูกระงับหรือเก็บถาวร" : "บัญชียังมีรายการรอตรวจสอบ";
    setMessage(`เปลี่ยนสิทธิ์เป็น${label}สำเร็จ ${hint}`);
  }, [tab]);

  return message ? (
    <p role="status" className="rounded-[8px] border border-success/20 bg-success/10 p-3 text-sm font-bold text-success">
      {message}
    </p>
  ) : null;
}
