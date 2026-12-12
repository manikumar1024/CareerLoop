import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";

const patchUserSchema = z.object({
  adminApproved: z.boolean().optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  role: z
    .enum([
      "TRAINEE",
      "TRAINING_PROVIDER",
      "EMPLOYER",
      "GOVERNMENT_ADMIN",
      "SYSTEM_ADMIN",
    ])
    .optional(),
  suspendedReason: z.string().trim().max(500).optional(),
  verifyOrganization: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({ roles: ["SYSTEM_ADMIN"], requireApproved: true });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const body = await req.json().catch(() => ({}));
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid user update payload" }, { status: 400 });
  }

  const target = await prisma.user.findUnique({
    where: { id },
    include: {
      providerProfile: { select: { id: true } },
      employerProfile: { select: { id: true } },
    },
  });

  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (target.id === ctx.userId && parsed.data.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "Administrators cannot suspend their own account." },
      { status: 400 }
    );
  }

  const shouldBumpSession =
    parsed.data.status === "SUSPENDED" ||
    (parsed.data.role && parsed.data.role !== target.role);

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: target.id },
      data: {
        ...(parsed.data.adminApproved !== undefined
          ? { adminApproved: parsed.data.adminApproved }
          : {}),
        ...(parsed.data.status
          ? {
              status: parsed.data.status,
              suspendedAt: parsed.data.status === "SUSPENDED" ? new Date() : null,
              suspendedReason:
                parsed.data.status === "SUSPENDED"
                  ? parsed.data.suspendedReason || "Suspended by administrator"
                  : null,
            }
          : {}),
        ...(parsed.data.role ? { role: parsed.data.role } : {}),
        ...(shouldBumpSession ? { sessionVersion: { increment: 1 } } : {}),
      },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        adminApproved: true,
      },
    });

    if (parsed.data.verifyOrganization !== undefined) {
      if (target.providerProfile) {
        await tx.trainingProviderProfile.update({
          where: { id: target.providerProfile.id },
          data: { isVerified: parsed.data.verifyOrganization },
        });
      }
      if (target.employerProfile) {
        await tx.employerProfile.update({
          where: { id: target.employerProfile.id },
          data: { isVerified: parsed.data.verifyOrganization },
        });
      }
    }

    return u;
  });

  await logAuditAction({
    userId: ctx.userId,
    role: ctx.role,
    action: "SYSADMIN_USER_UPDATED",
    targetEntity: "User",
    targetEntityId: target.id,
    metadata: parsed.data,
  });

  return NextResponse.json({ success: true, user: updated });
}
