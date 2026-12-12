import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";

const deleteSchema = z.object({
  confirmEmail: z.string().email(),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const body = await req.json().catch(() => ({}));
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success || parsed.data.confirmEmail.toLowerCase() !== ctx.email.toLowerCase()) {
    return NextResponse.json(
      { error: "Please confirm your exact account email to request deletion." },
      { status: 400 }
    );
  }

  const now = new Date();
  // 30-day retention grace period before permanent purge
  const scheduledFor = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  await prisma.user.update({
    where: { id: ctx.userId },
    data: {
      status: "PENDING_DELETION",
      deletionRequestedAt: now,
      deletionScheduledFor: scheduledFor,
      sessionVersion: { increment: 1 },
    },
  });

  await logAuditAction({
    userId: ctx.userId,
    role: ctx.role,
    action: "ACCOUNT_DELETION_REQUESTED",
    targetEntity: "User",
    targetEntityId: ctx.userId,
    metadata: { scheduledFor: scheduledFor.toISOString(), reason: parsed.data.reason },
  });

  return NextResponse.json({
    success: true,
    scheduledFor: scheduledFor.toISOString(),
    message:
      "Your account is scheduled for deletion after a 30-day retention window and your sessions have been revoked.",
  });
}
