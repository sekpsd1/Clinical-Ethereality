import { z } from "zod";

const consultationReferenceSchema = z.string().trim().toUpperCase().regex(/^CONSULT-[A-Z0-9]{6}$/);

export function getConsultationReference(consultationId: string) {
  return `CONSULT-${consultationId.slice(-6).toUpperCase()}`;
}

export function parseConsultationReference(value: unknown) {
  const result = consultationReferenceSchema.safeParse(value);
  return result.success ? result.data : null;
}
