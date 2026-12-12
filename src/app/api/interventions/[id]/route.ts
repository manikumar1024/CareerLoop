import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleProviderIds } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";

const patchSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]),
  actionPlan: z.string().trim().max(2000).optional(),
  resolutionNotes: z.string().trim().max(2000).optional(),
  assignedToId: z.string().nullable().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({
    roles: ["GOVERNMENT_ADMIN", "SYSTEM_ADMIN", "TRAINING_PROVIDER"],
    requireApproved: true,
  });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const body = await req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const existing = await prisma.intervention.findUnique({
    where: { id },
    include: {
      trainee: {
        include: {
          enrollments: { select: { program: { select: { providerId: true } } } },
        },
      },
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "Intervention not found" }, { status: 404 });
  }

  if (ctx.role === "TRAINING_PROVIDER") {
    const providerIds = getAccessibleProviderIds(ctx);
    const isAccessible = existing.trainee.enrollments.some((enrollment) =>
      providerIds.includes(enrollment.program.providerId)
    );
    if (!isAccessible) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const isResolved = parsed.data.status === "RESOLVED" || parsed.data.status === "CLOSED";
  const updated = await prisma.intervention.update({
    where: { id },
    data: {
      status: parsed.data.status,
      actionPlan: parsed.data.actionPlan ?? existing.actionPlan,
      resolutionNotes: parsed.data.resolutionNotes ?? existing.resolutionNotes,
      assignedToId:
        parsed.data.assignedToId !== undefined
          ? parsed.data.assignedToId
          : existing.assignedToId,
      resolvedAt: isResolved ? new Date() : existing.resolvedAt,
    },
  });

  await logAuditAction({
    userId: ctx.userId,
    role: ctx.role,
    action: `INTERVENTION_${parsed.data.status}`,
    targetEntity: "Intervention",
    targetEntityId: updated.id,
  });

  return NextResponse.json({ success: true, intervention: updated });
}
