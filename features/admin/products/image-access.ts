import type { PublicSession } from "@/lib/auth/types";
import { prisma } from "@/lib/db/prisma";

export async function hasActiveProductImageAdminSession(session: PublicSession | null) {
  if (!session || session.role !== "admin" || !session.sessionId || session.userId.startsWith("dev:")) return false;
  return Boolean(await prisma.user.findFirst({
    where: {
      id: session.userId,
      role: "admin",
      status: "active",
      authSessions: { some: { id: session.sessionId, status: "active", revokedAt: null, expiresAt: { gt: new Date() } } }
    },
    select: { id: true }
  }));
}
