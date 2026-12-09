import { getConsultationReference } from "@/features/consultations/reference";

export function ConsultationReference({ consultationId }: { consultationId: string }) {
  return (
    <div className="mt-4 border-t border-border/70 pt-3">
      <dl className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <dt className="text-xs font-semibold text-muted">เลขอ้างอิงนัดหมาย</dt>
        <dd className="select-all break-all font-mono text-sm font-bold text-primary" dir="ltr">
          {getConsultationReference(consultationId)}
        </dd>
      </dl>
      <p className="mt-1 text-xs leading-5 text-muted">ใช้เลขนี้เมื่อติดต่อแอดมินเรื่องนัดหมาย</p>
    </div>
  );
}
