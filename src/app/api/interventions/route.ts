import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleProviderIds } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuth({
    roles: ["GOVERNMENT_ADMIN", "SYSTEM_ADMIN", "TRAINING_PROVIDER"],
    requireApproved: true,
  });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const providerIds =
    ctx.role === "TRAINING_PROVIDER" ? getAccessibleProviderIds(ctx) : [];

  let where: Record<string, unknown> | undefined = status ? { status } : undefined;
  if (ctx.role === "TRAINING_PROVIDER") {
    if (providerIds.length === 0) {
      return NextResponse.json({ interventions: [] });
    }
    const enrolled = await prisma.enrollment.findMany({
      where: { program: { providerId: { in: providerIds } } },
      select: { traineeId: true },
      distinct: ["traineeId"],
    });
    where = {
      ...(where || {}),
      traineeId: { in: enrolled.map((item) => item.traineeId) },
    };
  }

  const interventions = await prisma.intervention.findMany({
    where,
    include: {
      trainee: {
        select: {
          id: true,
          traineeId: true,
          district: true,
          state: true,
          currentStatus: true,
        },
      },
      assignedTo: { select: { id: true, name: true, email: true } },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 100,
  });

  return NextResponse.json({ interventions });
}

const createSchema = z.object({
  traineeId: z.string().min(1),
  reason: z.string().trim().min(5).max(500),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  actionPlan: z.string().trim().max(2000).optional(),
  assignedToId: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth({
    roles: ["GOVERNMENT_ADMIN", "SYSTEM_ADMIN", "TRAINING_PROVIDER"],
    requireApproved: true,
  });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const body = await req.json().catch(() => ({}));
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid intervention payload" },
      { status: 400 }
    );
  }

  if (ctx.role === "TRAINING_PROVIDER") {
    const providerIds = getAccessibleProviderIds(ctx);
    if (providerIds.length === 0) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const enrolled = await prisma.enrollment.findFirst({
      where: {
        traineeId: parsed.data.traineeId,
        program: { providerId: { in: providerIds } },
      },
      select: { id: true },
    });
    if (!enrolled) {
      return NextResponse.json({ error: "Trainee is outside your organization" }, { status: 403 });
    }
  }

  const intervention = await prisma.intervention.create({
    data: {
      traineeId: parsed.data.traineeId,
      createdById: ctx.userId,
      assignedToId: parsed.data.assignedToId || null,
      reason: parsed.data.reason,
      priority: parsed.data.priority,
      actionPlan: parsed.data.actionPlan || null,
      status: "OPEN",
    },
  });

  await logAuditAction({
    userId: ctx.userId,
    role: ctx.role,
    action: "INTERVENTION_CREATED",
    targetEntity: "Intervention",
    targetEntityId: intervention.id,
  });

  return NextResponse.json({ success: true, intervention }, { status: 201 });
}
