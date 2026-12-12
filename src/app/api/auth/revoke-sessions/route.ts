import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;

  await prisma.user.update({
    where: { id: auth.ctx.userId },
    data: { sessionVersion: { increment: 1 } },
  });

  await logAuditAction({
    userId: auth.ctx.userId,
    role: auth.ctx.role,
    action: "SESSIONS_REVOKED",
    targetEntity: "User",
    targetEntityId: auth.ctx.userId,
    ipAddress: getClientIp(req),
  });

  return NextResponse.json({
    success: true,
    message: "All active sessions have been invalidated.",
  });
}
