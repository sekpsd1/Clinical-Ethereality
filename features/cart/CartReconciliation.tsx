"use client";

import { useActionState, useEffect, useRef } from "react";
import { reconcileCartAction } from "@/features/cart/actions";

export function CartReconciliation() {
  const started = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const [attempted, submit, pending] = useActionState(async () => {
    try {
      await reconcileCartAction();
    } catch {
      return true;
    }
    // If the refreshed cart still contains stale lines, offer a retry instead of looping.
    return true;
  }, false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    form.current?.requestSubmit();
  }, []);

  return (
    <form ref={form} action={submit} role="status" className="rounded-[18px] bg-white/80 px-4 py-3 text-sm font-semibold text-primary">
      {attempted && !pending ? (
        <button type="submit" className="min-h-11 underline">
          อัปเดตตะกร้าไม่สำเร็จ แตะเพื่อลองอีกครั้ง
        </button>
      ) : (
        <p>กำลังนำสินค้าที่ปิดขายออกจากตะกร้า…</p>
      )}
    </form>
  );
}
