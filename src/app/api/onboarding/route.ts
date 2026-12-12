import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { generateTraineeId } from "@/lib/utils";
import { logAuditAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

const onboardingSchema = z.object({
  role: z.enum(["TRAINEE", "EMPLOYER", "TRAINING_PROVIDER"]).optional(),
  district: z.string().trim().min(2).max(100).default("National"),
  state: z.string().trim().min(2).max(100).default("National"),
  orgName: z.string().trim().min(2).max(150).optional(),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuth({ requireApproved: false });
    if (!auth.ok) return auth.response;
    const { ctx } = auth;

    const body = await req.json();
    const parsed = onboardingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid onboarding data" },
        { status: 400 }
      );
    }

    const { district, state, orgName } = parsed.data;

    // Never allow privilege escalation to GOVERNMENT_ADMIN or SYSTEM_ADMIN via onboarding.
    // If user already has a profile, they cannot switch roles via onboarding.
    const hasExistingProfile =
      Boolean(ctx.traineeProfileId) ||
      Boolean(ctx.providerProfileId) ||
      Boolean(ctx.employerProfileId);

    let targetRole = ctx.role;
    if (!hasExistingProfile && parsed.data.role && ctx.role === "TRAINEE") {
      // Allow newly-registered OAuth trainee without a profile yet to select TRAINEE, EMPLOYER, or TRAINING_PROVIDER
      targetRole = parsed.data.role;
    }

    if (targetRole === "GOVERNMENT_ADMIN" || targetRole === "SYSTEM_ADMIN") {
      return NextResponse.json(
        { error: "Administrative roles cannot be assigned through self-onboarding." },
        { status: 403 }
      );
    }

    await prisma.$transaction(async (tx) => {
      if (targetRole !== ctx.role) {
        await tx.user.update({
          where: { id: ctx.userId },
          data: {
            role: targetRole,
            adminApproved: targetRole === "TRAINEE",
          },
        });
      }

      if (targetRole === "TRAINEE" && !ctx.traineeProfileId) {
        await tx.traineeProfile.create({
          data: {
            userId: ctx.userId,
            traineeId: generateTraineeId(),
            district,
            state,
            currentStatus: "TRAINING",
          },
        });
      } else if (targetRole === "EMPLOYER" && !ctx.employerProfileId) {
        await tx.employerProfile.create({
          data: {
            userId: ctx.userId,
            companyName: orgName || `${ctx.name || "Organization"}'s Company`,
            industry: "General",
            district,
            state,
            contactEmail: ctx.email,
            isVerified: false,
          },
        });
      } else if (targetRole === "TRAINING_PROVIDER" && !ctx.providerProfileId) {
        await tx.trainingProviderProfile.create({
          data: {
            userId: ctx.userId,
            institutionName: orgName || `${ctx.name || "Provider"} Skill Hub`,
            district,
            state,
            contactEmail: ctx.email,
            isVerified: false,
          },
        });
      }
    });

    await logAuditAction({
      userId: ctx.userId,
      role: targetRole,
      action: "COMPLETED_ONBOARDING",
      targetEntity: "User",
      targetEntityId: ctx.userId,
      metadata: { role: targetRole, district, state },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      role: targetRole,
      requiresApproval: targetRole !== "TRAINEE" && !ctx.adminApproved,
    });
  } catch (err) {
    console.error("Onboarding error:", err);
    return NextResponse.json({ error: "Failed to complete onboarding" }, { status: 500 });
  }
}
