"use client";

import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { verifyConsultationSlipAction } from "@/features/consultations/payment/actions";

type ConsultationSlipVerificationProps = {
  attachmentId: string;
  consultationId: string;
  retryAfterSeconds: number;
  autoVerify: boolean;
};

export function ConsultationSlipVerification({
  attachmentId,
  consultationId,
  retryAfterSeconds,
  autoVerify
}: ConsultationSlipVerificationProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const handledAutoVerify = useRef(false);
  const submitting = useRef(false);
  const [secondsLeft, setSecondsLeft] = useState(retryAfterSeconds);

  useEffect(() => {
    setSecondsLeft(retryAfterSeconds);
    if (retryAfterSeconds <= 0) return;

    const deadline = Date.now() + retryAfterSeconds * 1000;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);

  useEffect(() => {
    if (!autoVerify || handledAutoVerify.current) {
      return;
    }

    handledAutoVerify.current = true;
    // A reload or notification opens the status page without replaying the upload's auto trigger.
    const url = new URL(window.location.href);
    url.searchParams.delete("verify");
    window.history.replaceState(window.history.state, "", url);
    if (retryAfterSeconds <= 0) formRef.current?.requestSubmit();
  }, [autoVerify, retryAfterSeconds]);

  function guardSubmit(event: FormEvent<HTMLFormElement>) {
    if (secondsLeft > 0 || submitting.current) {
      event.preventDefault();
      return;
    }
    submitting.current = true;
  }

  return (
    <form ref={formRef} action={verifyConsultationSlipAction} onSubmit={guardSubmit} className="mt-6 rounded-[22px] border border-teal-200/80 bg-white/80 p-5 shadow-[0_10px_26px_rgba(0,96,103,0.05)]">
      <input name="consultationId" type="hidden" value={consultationId} />
      <input name="attachmentId" type="hidden" value={attachmentId} />
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-primary">
          <ShieldAlert aria-hidden="true" className="size-5" />
        </span>
        <div>
          <p className="text-sm font-extrabold text-primary">อัปโหลดสลิปแล้ว</p>
          <p className="mt-1 text-xs leading-5 text-[#3e494a]">
            ระบบจะส่งไฟล์ส่วนตัวให้ SlipOK ตรวจสอบโดยตรง โดยไม่ใช้ลิงก์สาธารณะ
          </p>
        </div>
      </div>
      <VerificationControls consultationId={consultationId} secondsLeft={secondsLeft} submitting={submitting} />
    </form>
  );
}

function VerificationControls({ consultationId, secondsLeft, submitting }: {
  consultationId: string;
  secondsLeft: number;
  submitting: RefObject<boolean>;
}) {
  const { pending } = useFormStatus();

  useEffect(() => {
    if (!pending) submitting.current = false;
  }, [pending, submitting]);

  if (pending) {
    return (
      <div className="mt-5 flex flex-col items-center gap-2 rounded-[18px] bg-teal-50/70 px-4 py-5 text-center text-primary">
        <Loader2 aria-hidden="true" className="size-7 animate-spin" />
        <p role="status" className="text-sm font-extrabold">กำลังตรวจสอบสลิป</p>
        <p className="text-xs leading-5 text-[#3e494a]">หากรอนาน สามารถกลับมาดูสถานะได้จากการแจ้งเตือนของรายการนี้</p>
        <Link className="text-xs font-bold underline" prefetch={false} href={`/consult/payment?consultation=${encodeURIComponent(consultationId)}`}>
          ดูสถานะการชำระเงิน
        </Link>
      </div>
    );
  }

  if (secondsLeft > 0) {
    return (
      <p className="mt-4 text-xs font-semibold leading-5 text-[#3e494a]">
        รออีก <span role="timer">{secondsLeft} วินาที</span> แล้วกดตรวจสอบสลิปที่อัปโหลดแล้ว
      </p>
    );
  }

  return (
    <button
      className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary-gradient text-sm font-extrabold text-white shadow-[0_12px_24px_-8px_rgba(0,96,103,0.4)] disabled:cursor-not-allowed disabled:opacity-60"
      type="submit"
    >
      <CheckCircle2 aria-hidden="true" className="size-4" strokeWidth={2.25} />
      ตรวจสอบสลิปที่อัปโหลดแล้ว
    </button>
  );
}
