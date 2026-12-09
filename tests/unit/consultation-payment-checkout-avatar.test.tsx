import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() })
}));

import { ConsultPaymentCheckout } from "@/features/consultations/ConsultPaymentCheckout";
import type { ConsultationPaymentData } from "@/features/consultations/payment/types";

const data: ConsultationPaymentData = {
  consultation: {
    id: "consultation-abc123",
    doctorName: "Websthai",
    doctorSpecialty: "เวชศาสตร์ชะลอวัย",
    doctorAvatarUrl: "/api/staff-files/websthai-profile",
    scheduledDate: "7 ก.ย. 2569",
    scheduledTime: "09:00",
    status: "pending_payment",
    statusLabel: "รอชำระเงิน",
    paymentRecordStatus: "pending_review",
    feeAmount: 1,
    feeLabel: "1 บาท",
    appointmentHref: "/consult/appointments/consultation-abc123",
    waitingRoomHref: "/consult/waiting-room?consultation=consultation-abc123",
    manualAppointmentReviewPending: false,
    privateSlipAttachmentId: null,
    promptPay: {
      payload: null,
      qrDataUrl: null,
      promptPayIdLabel: "PromptPay ID not configured",
      accountName: null,
      isConfigured: false
    },
    verificationRetryAfterSeconds: 0
  },
  paymentStatus: "idle"
};

describe("ConsultPaymentCheckout doctor avatar", () => {
  it("uses the native DoctorAvatar instead of Next image optimization for staff-file URLs", () => {
    const html = renderToStaticMarkup(<ConsultPaymentCheckout data={data} />);

    expect(html).toContain('alt="Websthai"');
    expect(html).toContain("<img");
    expect(html).not.toContain("/_next/image");
  });

  it("keeps admin-created manual appointments in the admin review flow", () => {
    const html = renderToStaticMarkup(
      <ConsultPaymentCheckout
        data={{
          ...data,
          consultation: data.consultation
            ? { ...data.consultation, manualAppointmentReviewPending: true }
            : null
        }}
      />
    );

    expect(html).toContain("รอแอดมินตรวจรายการโอน");
    expect(html).toContain("กรุณาไม่ส่งสลิปซ้ำ");
    expect(html).toContain("ยังไม่ยืนยันนัดหมายหรือการชำระเงิน");
    expect(html).not.toContain("อัปโหลดหลักฐานการโอน");
    expect(html).not.toContain("พร้อมเพย์");
    expect(html).not.toContain("ชำระค่าปรึกษาและส่งข้อมูลสลิป");
  });

  it("keeps the ordinary pending-payment upload flow", () => {
    const html = renderToStaticMarkup(<ConsultPaymentCheckout data={data} />);

    expect(html).toContain("รอชำระเงิน");
    expect(html).toContain("ชำระค่าปรึกษาและส่งข้อมูลสลิป");
    expect(html).toContain("เลือกรูปสลิปการโอนเงิน");
    expect(html).toContain("เลขอ้างอิงนัดหมาย");
    expect(html).toContain("CONSULT-ABC123");
  });

});
