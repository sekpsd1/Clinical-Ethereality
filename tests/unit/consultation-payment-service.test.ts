import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyConsultationPaymentVerification,
  assertConsultationReadyForPaymentVerification,
  claimConsultationProviderVerification,
  getConsultationPaymentVerificationRetryAfterSeconds,
  getConsultationPaymentVerificationTransition,
  type ConsultationPaymentSnapshot
} from "@/features/consultations/payment/service";
import {
  DuplicatePaymentTransactionError,
  PaymentVerificationConflictError,
  PaymentVerificationRateLimitError,
  ProviderVerificationUnavailableError
} from "@/features/payments/service";
import type { SlipVerificationResult } from "@/lib/payments/slip-verification";

afterEach(() => vi.unstubAllEnvs());

function consultation(overrides: Partial<ConsultationPaymentSnapshot> = {}): ConsultationPaymentSnapshot {
  return {
    id: "consultation-1",
    patientId: "patient-1",
    status: "pending_payment",
    ...overrides
  };
}

function result(overrides: Partial<SlipVerificationResult> = {}): SlipVerificationResult {
  return {
    ok: true,
    provider: "easyslip",
    status: "verified",
    transRef: "transfer-1",
    amount: 900,
    receiverName: "Clinic",
    raw: {
      sensitiveQrPayload: "must-not-persist"
    },
    ...overrides
  };
}

function txMock() {
  return {
    $queryRaw: vi.fn()
      .mockResolvedValue([])
      .mockResolvedValueOnce([{ id: "doctor-1" }])
      .mockResolvedValueOnce([{ id: "consultation-1" }]),
    auditLog: {
      create: vi.fn()
    },
    consultation: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({
        patientId: "patient-1",
        doctorId: "doctor-1",
        scheduledAt: new Date("2099-01-01T02:00:00.000Z"),
        slotLockId: "lock-1",
        status: "pending_payment",
        doctor: { userId: "doctor-user-1" },
        slotLock: {
          id: "lock-1",
          doctorId: "doctor-1",
          patientId: "patient-1",
          scheduledAt: new Date("2099-01-01T02:00:00.000Z"),
          expiresAt: new Date("2099-01-01T03:00:00.000Z")
        }
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 })
    },
    consultationSlotLock: {
      deleteMany: vi.fn(),
      findMany: vi.fn().mockResolvedValue([])
    },
    doctorAvailability: { findMany: vi.fn().mockResolvedValue([]) },
    doctorAvailabilityDateOverride: { findMany: vi.fn().mockResolvedValue([]) },
    notification: {
      create: vi.fn()
    },
    payment: {
      create: vi.fn().mockResolvedValue({ id: "payment-1" }),
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 })
    }
  };
}

describe("consultation payment verification service", () => {
  it("marks only a newly scheduled verified payment for durable LINE dispatch", async () => {
    vi.stubEnv("ENABLE_LINE_BOOKING_ALERTS", "true");
    vi.stubEnv("ENABLE_EMAIL_BOOKING_ALERTS", "true");
    vi.stubEnv("EMAIL_BOOKING_ALERT_MODE", "all");
    vi.stubEnv("EMAIL_BOOKING_ALERT_JOB_SECRET", "test-only-secret-at-least-32-chars");
    vi.stubEnv("LINE_BOOKING_ALERT_MODE", "all");
    vi.stubEnv("LINE_BOOKING_ALERT_ADMIN_USER_ID", "admin-1");
    const tx = txMock();
    await applyConsultationPaymentVerification(tx as never, {
      actorId: "patient-1", consultation: consultation(),
      evidence: { amount: 900, qrPayload: "qr-payload" }, result: result()
    });
    const notices = tx.notification.create.mock.calls.map(([argument]) => argument.data);
    const marked = notices.filter((notice) => notice.metadataJson?.lineBookingAlert);
    expect(marked).toHaveLength(1);
    expect(notices.filter((notice) => notice.metadataJson?.emailBookingAlert)).toEqual(marked);
    expect(marked[0].userId).toBe("doctor-user-1");
    expect(marked[0].metadataJson.lineBookingAlert.recipients.map((recipient: { userId: string }) => recipient.userId))
      .toEqual(["doctor-user-1", "admin-1"]);
  });

  it("does not mark rejected or expired paid slots for LINE dispatch", async () => {
    vi.stubEnv("ENABLE_LINE_BOOKING_ALERTS", "true");
    vi.stubEnv("ENABLE_EMAIL_BOOKING_ALERTS", "true");
    vi.stubEnv("EMAIL_BOOKING_ALERT_MODE", "all");
    vi.stubEnv("EMAIL_BOOKING_ALERT_JOB_SECRET", "test-only-secret-at-least-32-chars");
    vi.stubEnv("LINE_BOOKING_ALERT_MODE", "all");
    for (const verified of [true, false]) {
      const tx = txMock();
      const current = await tx.consultation.findUnique();
      current.slotLock.expiresAt = new Date("2000-01-01T00:00:00Z");
      tx.consultation.findUnique.mockResolvedValue(current);
      await applyConsultationPaymentVerification(tx as never, {
        actorId: "patient-1", consultation: consultation(),
        evidence: { amount: 900 }, result: result({ ok: verified, status: verified ? "verified" : "rejected" })
      });
      expect(tx.notification.create.mock.calls.some(([argument]) => argument.data.metadataJson?.lineBookingAlert)).toBe(false);
      expect(tx.notification.create.mock.calls.some(([argument]) => argument.data.metadataJson?.emailBookingAlert)).toBe(false);
    }
  });
  it("maps verified slip checks to scheduled consultations", () => {
    expect(getConsultationPaymentVerificationTransition(true)).toEqual({
      auditAction: "consultation.payment_verified",
      nextStatus: "scheduled",
      shouldNotifyPatient: true
    });
  });

  it("maps rejected slip checks to audit-only rejection handling", () => {
    expect(getConsultationPaymentVerificationTransition(false)).toEqual({
      auditAction: "consultation.payment_rejected",
      nextStatus: null,
      shouldNotifyPatient: false
    });
  });

  it("allows only pending payment consultations to be verified", () => {
    expect(() => assertConsultationReadyForPaymentVerification("pending_payment")).not.toThrow();
  });

  it.each(["requested", "scheduled", "live", "completed", "cancelled"] as const)(
    "blocks verification for %s consultations",
    (status) => {
      expect(() => assertConsultationReadyForPaymentVerification(status)).toThrow(
        "Consultation is not ready for payment verification."
      );
    }
  );

  it("claims an attached private-slip verification once without creating audit or notification records", async () => {
    const tx = txMock();
    tx.payment.findUnique.mockResolvedValueOnce({
      id: "payment-1",
      status: "pending_review",
      updatedAt: new Date("2026-08-09T08:00:00.000Z"),
      verificationPayload: null
    });

    await claimConsultationProviderVerification(tx as never, {
      actorId: "patient-1",
      consultation: consultation()
    });

    expect(tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "payment-1", status: "pending_review" }),
        data: expect.objectContaining({
          verificationPayload: expect.objectContaining({
            providerAttempt: expect.objectContaining({
              attemptId: expect.any(String),
              claimedBy: "patient-1",
              status: "pending_review"
            })
          })
        })
      })
    );
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a claim when the consultation owner or state changed", async () => {
    const tx = txMock();
    tx.consultation.findUnique.mockResolvedValueOnce({ patientId: "patient-2", status: "pending_payment" });

    await expect(
      claimConsultationProviderVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation()
      })
    ).rejects.toBeInstanceOf(PaymentVerificationConflictError);

    expect(tx.payment.findUnique).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it("rate limits a repeat provider attempt without duplicate side effects", async () => {
    const tx = txMock();
    tx.payment.findUnique.mockResolvedValueOnce({
      id: "payment-1",
      status: "pending_review",
      updatedAt: new Date("2026-08-09T08:00:00.000Z"),
      verificationPayload: { providerAttempt: { claimedAt: new Date().toISOString() } }
    });

    await expect(
      claimConsultationProviderVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation()
      })
    ).rejects.toBeInstanceOf(PaymentVerificationRateLimitError);

    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("blocks provider verification claims for admin-created manual appointments", async () => {
    const tx = txMock();
    tx.payment.findUnique.mockResolvedValueOnce({
      id: "payment-1",
      status: "pending_review",
      updatedAt: new Date("2026-08-09T08:00:00.000Z"),
      verificationPayload: {
        manualAppointmentIntake: { version: 1, source: "admin_manual_appointment" }
      }
    });

    await expect(
      claimConsultationProviderVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation()
      })
    ).rejects.toBeInstanceOf(PaymentVerificationConflictError);

    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it("allows the first private-slip attempt immediately and exposes only the later retry cooldown", () => {
    expect(
      getConsultationPaymentVerificationRetryAfterSeconds({
        status: "pending_review",
        verificationPayload: null
      })
    ).toBe(0);
    expect(
      getConsultationPaymentVerificationRetryAfterSeconds({
        status: "pending_review",
        verificationPayload: { providerAttempt: { claimedAt: new Date().toISOString() } }
      })
    ).toBeGreaterThan(0);
  });

  it("serializes, normalizes, schedules, and notifies for verified consultation payments", async () => {
    const tx = txMock();

    await applyConsultationPaymentVerification(tx as never, {
      actorId: "patient-1",
      consultation: consultation(),
      evidence: {
        amount: 900,
        qrPayload: "qr-payload"
      },
      result: result()
    });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    expect(tx.consultation.updateMany).toHaveBeenCalledWith({
      where: {
        id: "consultation-1",
        status: "pending_payment"
      },
      data: {
        status: "scheduled"
      }
    });
    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          consultationId: "consultation-1",
          amount: 900,
          status: "verified",
          qrPayload: "qr-payload",
          normalizedTransactionReference: "TRANSFER1",
          verificationPayload: expect.objectContaining({
            result: expect.not.objectContaining({ raw: expect.anything() })
          })
        })
      })
    );
    expect(JSON.stringify(tx.payment.create.mock.calls[0][0])).not.toContain("must-not-persist");
    expect(tx.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "patient-1",
          type: "consultation",
          metadataJson: {
            consultationId: "consultation-1",
            href: "/consult/appointments/consultation-1"
          }
        })
      })
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "consultation.payment_verified",
          entityType: "consultation",
          entityId: "consultation-1",
          metadataJson: expect.objectContaining({
            transactionReferenceRecorded: true,
            amountMatched: true,
            receiverMatched: true
          })
        })
      })
    );
  });

  it("blocks provider verification results for admin-created manual appointments", async () => {
    const tx = txMock();
    tx.payment.findUnique.mockResolvedValueOnce({
      id: "payment-1",
      status: "pending_review",
      updatedAt: new Date("2026-08-09T08:00:00.000Z"),
      verificationPayload: {
        manualAppointmentIntake: { version: 1, source: "admin_manual_appointment" }
      }
    });

    await expect(
      applyConsultationPaymentVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation(),
        evidence: { amount: 900, qrPayload: "qr-payload" },
        result: result()
      })
    ).rejects.toBeInstanceOf(PaymentVerificationConflictError);

    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.consultation.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("rejects a late result from an older provider attempt", async () => {
    const tx = txMock();
    tx.payment.findUnique.mockResolvedValueOnce({
      id: "payment-1",
      status: "pending_review",
      updatedAt: new Date("2026-08-09T08:00:00.000Z"),
      verificationPayload: {
        providerAttempt: { attemptId: "attempt-new" }
      }
    });

    await expect(
      applyConsultationPaymentVerification(tx as never, {
        actorId: "patient-1",
        attemptId: "attempt-old",
        consultation: consultation(),
        evidence: { amount: 900, qrPayload: "qr-payload" },
        result: result()
      })
    ).rejects.toBeInstanceOf(PaymentVerificationConflictError);

    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.consultation.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
  });

  it("verifies funds but requires rescheduling when the provider responds after the slot expires", async () => {
    const tx = txMock();
    const expiredConsultation = {
      patientId: "patient-1",
      doctorId: "doctor-1",
      scheduledAt: new Date("2026-09-06T02:00:00.000Z"),
      bookedDurationMinutes: 15,
      slotLockId: "lock-1",
      status: "pending_payment",
      doctor: { userId: "doctor-user-1" },
      slotLock: {
        id: "lock-1",
        doctorId: "doctor-1",
        patientId: "patient-1",
        scheduledAt: new Date("2026-09-06T02:00:00.000Z"),
        expiresAt: new Date("2020-01-01T00:00:00.000Z")
      }
    };
    tx.consultation.findUnique
      .mockResolvedValueOnce({ doctorId: "doctor-1" })
      .mockResolvedValueOnce(expiredConsultation);

    await applyConsultationPaymentVerification(tx as never, {
      actorId: "patient-1",
      consultation: consultation(),
      evidence: { amount: 900, qrPayload: "qr-payload" },
      result: result()
    });

    expect(tx.consultation.updateMany).toHaveBeenCalledWith({
      where: { id: "consultation-1", status: "pending_payment" },
      data: { status: "reschedule_required", slotLockId: null }
    });
    expect(tx.consultationSlotLock.deleteMany).toHaveBeenCalledWith({
      where: { id: "lock-1" }
    });
    expect(tx.notification.create).toHaveBeenCalledTimes(1);
  });

  it("records provider-webhook evidence without attributing the provider event to the patient", async () => {
    const tx = txMock();

    await applyConsultationPaymentVerification(tx as never, {
      actorId: null,
      consultation: consultation(),
      evidence: {
        amount: 900,
        source: "provider_webhook"
      },
      result: result()
    });

    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          verificationPayload: expect.objectContaining({
            submittedEvidence: { type: "provider_webhook" }
          })
        })
      })
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorId: null,
          action: "consultation.payment_verified"
        })
      })
    );
  });

  it("keeps pending consultations unchanged when provider rejects the slip", async () => {
    const tx = txMock();

    await applyConsultationPaymentVerification(tx as never, {
      actorId: "patient-1",
      consultation: consultation(),
      evidence: {
        amount: 900,
        qrPayload: "qr-payload"
      },
      result: result({
        ok: false,
        status: "rejected",
        transRef: null
      })
    });

    expect(tx.consultation.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "rejected",
          normalizedTransactionReference: null
        })
      })
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "consultation.payment_rejected",
          entityType: "consultation",
          entityId: "consultation-1"
        })
      })
    );
  });

  it("does not persist payment, consultation, notification, or audit changes for a provider outage", async () => {
    const tx = txMock();

    await expect(
      applyConsultationPaymentVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation(),
        evidence: { amount: 900, qrPayload: "qr-payload" },
        result: result({ ok: false, status: "provider_error", transRef: null })
      })
    ).rejects.toBeInstanceOf(ProviderVerificationUnavailableError);

    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.consultation.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("fails closed before side effects when another payment already owns the normalized reference", async () => {
    const tx = txMock();
    tx.payment.findFirst.mockResolvedValueOnce({ id: "payment-2" });

    await expect(
      applyConsultationPaymentVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation(),
        evidence: { amount: 900, qrPayload: "qr-payload" },
        result: result()
      })
    ).rejects.toBeInstanceOf(DuplicatePaymentTransactionError);

    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.consultation.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("blocks a concurrent completed consultation payment before duplicate scheduling or side effects", async () => {
    const tx = txMock();
    tx.payment.findUnique.mockResolvedValueOnce({
      id: "payment-1",
      status: "verified",
      updatedAt: new Date("2026-08-09T08:00:00.000Z")
    });

    await expect(
      applyConsultationPaymentVerification(tx as never, {
        actorId: "patient-1",
        consultation: consultation(),
        evidence: { amount: 900, qrPayload: "qr-payload" },
        result: result()
      })
    ).rejects.toBeInstanceOf(PaymentVerificationConflictError);

    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.consultation.updateMany).not.toHaveBeenCalled();
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
