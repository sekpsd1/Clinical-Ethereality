"use client";

import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import { searchCustomersAction } from "./customers/search";

export function AdminCustomerSearch({ children }: { children: ReactNode }) {
  const [name, setName] = useState("");
  const [showResults, setShowResults] = useState(false);
  const [result, action, pending] = useActionState(searchCustomersAction, { matches: [], message: "" });

  function changeName(value: string) {
    setName(value);
    setShowResults(false);
  }

  return (
    <>
      <form action={action} onSubmit={() => setShowResults(true)} className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-xs font-bold text-text">
          ค้นหาลูกค้าด้วยชื่อ LINE
          <input name="name" type="search" required minLength={2} maxLength={80} autoComplete="off"
            value={name} onChange={(event) => changeName(event.target.value)} readOnly={pending}
            className="mt-1 block h-11 w-full rounded-[8px] border border-border bg-white px-3 text-sm" />
        </label>
        <button disabled={pending} className="h-11 rounded-[8px] bg-primary px-4 text-sm font-bold text-white">
          {pending ? "กำลังค้นหา…" : "ค้นหา"}
        </button>
        {name && <button type="button" disabled={pending} onClick={() => changeName("")}
          className="h-11 px-2 text-sm font-bold text-primary">ล้าง</button>}
      </form>
      <p className="text-xs leading-5 text-muted">
        ถ้ามีเลขนัด CONSULT ให้ไปที่ <Link className="font-bold text-primary" href="/admin/schedules">ตาราง → ค้นหานัดด้วยเลขอ้างอิง</Link>
      </p>
      {showResults ? (
        <div aria-live="polite">
          {!pending && <>
            <p className="text-xs font-semibold text-muted">{result.message}</p>
            {result.matches.map((customer) => (
              <Link key={customer.id} href={`/admin/customers/${customer.id}`} prefetch={false}
                className="mt-2 flex items-center justify-between gap-3 rounded-[8px] border border-border bg-white p-4 text-sm font-bold">
                <span className="min-w-0 break-words">{customer.name}
                  <span className="block text-xs text-muted">{customer.reference}</span>
                </span>
                <span className="shrink-0 text-primary">ดูรายละเอียด</span>
              </Link>
            ))}
          </>}
        </div>
      ) : children}
    </>
  );
}
