import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationSlipVerification } from "@/features/consultations/payment/ConsultationSlipVerification";

describe("ConsultationSlipVerification", () => {
  it("shows a countdown without a spinner or submit button during automatic entry with a cooldown", () => {
    const html = renderToStaticMarkup(
      <ConsultationSlipVerification
        attachmentId="attachment-1"
        consultationId="consultation-1"
        retryAfterSeconds={16}
        autoVerify
      />
    );

    expect(html).toContain('role="timer">16 วินาที');
    expect(html).not.toContain("animate-spin");
    expect(html).not.toContain('type="submit"');
  });

  it("keeps the retry control for existing uploaded slips", () => {
    const html = renderToStaticMarkup(
      <ConsultationSlipVerification
        attachmentId="attachment-1"
        consultationId="consultation-1"
        retryAfterSeconds={0}
        autoVerify={false}
      />
    );

    expect(html).toContain("ตรวจสอบสลิปที่อัปโหลดแล้ว");
    expect(html).not.toContain("animate-spin");
    expect(html).toContain('name="attachmentId" value="attachment-1"');
  });
});
