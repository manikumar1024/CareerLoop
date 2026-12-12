import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { generateTraineeId } from "@/lib/utils";
import { logAuditAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

// ── Canonical employment/work-mode values ──────────────────────────────────────
const VALID_EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACT", "INTERNSHIP", "FREELANCE"] as const;
const VALID_WORK_MODES = ["ON_SITE", "REMOTE", "HYBRID"] as const;

// ── Role-specific schemas ─────────────────────────────────────────────────────
const traineeOnboardingSchema = z.object({
  role: z.literal("TRAINEE"),
  district: z.string().trim().min(1).max(100).optional(),
  state: z.string().trim().min(1).max(100).optional(),
  educationLevel: z.string().trim().max(100).optional(),
  currentStatus: z.string().trim().max(100).optional(),
  targetRole: z.string().trim().max(200).optional(),
  targetIndustry: z.string().trim().max(100).optional(),
  employmentType: z.enum(VALID_EMPLOYMENT_TYPES).optional(),
  workMode: z.enum(VALID_WORK_MODES).optional(),
});

const orgOnboardingSchema = z.object({
  role: z.enum(["EMPLOYER", "TRAINING_PROVIDER"]),
  orgName: z.string().trim().min(2, "Organization name must be at least 2 characters.").max(150),
  district: z.string().trim().min(1).max(100).optional(),
  state: z.string().trim().min(1).max(100).optional(),
});

const onboardingBodySchema = z.discriminatedUnion("role", [
  traineeOnboardingSchema,
  orgOnboardingSchema,
]);

export async function POST(req: Request) {
  try {
    const auth = await requireAuth({ requireApproved: false, requireEmailVerified: false });
    if (!auth.ok) return auth.response;
    const { ctx } = auth;

    const rawBody = await req.json().catch(() => null);
    if (!rawBody) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const parsed = onboardingBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: firstIssue?.message || "Invalid onboarding data",
            field: firstIssue?.path?.join(".") || undefined,
          },
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // ── Guard: prevent privilege escalation ────────────────────────────────
    if (ctx.role === "GOVERNMENT_ADMIN" || ctx.role === "SYSTEM_ADMIN") {
      return NextResponse.json(
        { error: "Administrative roles cannot be modified through self-onboarding." },
        { status: 403 }
      );
    }

    const hasExistingProfile =
      Boolean(ctx.traineeProfileId) ||
      Boolean(ctx.providerProfileId) ||
      Boolean(ctx.employerProfileId);

    // Determine the role being onboarded (data.role is typed as TRAINEE | EMPLOYER | TRAINING_PROVIDER)
    const targetRole: string = hasExistingProfile ? ctx.role : (data.role ?? ctx.role);

    // ── Atomic profile creation ────────────────────────────────────────────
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
        const traineeData = data as z.infer<typeof traineeOnboardingSchema>;
        // Never invent a default location or status
        await tx.traineeProfile.create({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          data: {
            userId: ctx.userId,
            traineeId: generateTraineeId(),
            ...(traineeData.district ? { district: traineeData.district } : {}),
            ...(traineeData.state ? { state: traineeData.state } : {}),
            ...(traineeData.educationLevel ? { educationLevel: traineeData.educationLevel } : {}),
            // Derive status from actual context — do not assign TRAINING automatically
            currentStatus: traineeData.currentStatus || "REGISTERED",
          } as Parameters<typeof tx.traineeProfile.create>[0]["data"],
        });

        // Atomically save career target if provided
        if (traineeData.targetRole) {
          const traineeProfile = await tx.traineeProfile.findUnique({
            where: { userId: ctx.userId },
            select: { id: true },
          });
          if (traineeProfile) {
            await tx.careerTarget.upsert({
              where: { traineeId: traineeProfile.id },
              update: {
                targetRole: traineeData.targetRole,
                industry: traineeData.targetIndustry || null,
                employmentType: traineeData.employmentType || "FULL_TIME",
                workMode: traineeData.workMode || "ON_SITE",
              },
              create: {
                traineeId: traineeProfile.id,
                targetRole: traineeData.targetRole,
                industry: traineeData.targetIndustry || null,
                employmentType: traineeData.employmentType || "FULL_TIME",
                workMode: traineeData.workMode || "ON_SITE",
                priority: "HIGH",
              },
            });
          }
        }
      } else if (targetRole === "EMPLOYER" && !ctx.employerProfileId) {
        const orgData = data as z.infer<typeof orgOnboardingSchema>;
        await tx.employerProfile.create({
          data: {
            userId: ctx.userId,
            companyName: orgData.orgName,
            industry: "General",
            ...(orgData.district ? { district: orgData.district } : {}),
            ...(orgData.state ? { state: orgData.state } : {}),
            contactEmail: ctx.email,
            isVerified: false,
          } as Parameters<typeof tx.employerProfile.create>[0]["data"],
        });
      } else if (targetRole === "TRAINING_PROVIDER" && !ctx.providerProfileId) {
        const orgData = data as z.infer<typeof orgOnboardingSchema>;
        await tx.trainingProviderProfile.create({
          data: {
            userId: ctx.userId,
            institutionName: orgData.orgName,
            ...(orgData.district ? { district: orgData.district } : {}),
            ...(orgData.state ? { state: orgData.state } : {}),
            contactEmail: ctx.email,
            isVerified: false,
          } as Parameters<typeof tx.trainingProviderProfile.create>[0]["data"],
        });
      }
    });

    // Re-read the updated user to return authoritative approval state
    const updatedUser = await prisma.user.findUnique({
      where: { id: ctx.userId },
      select: { role: true, adminApproved: true },
    });

    await logAuditAction({
      userId: ctx.userId,
      role: targetRole,
      action: "COMPLETED_ONBOARDING",
      targetEntity: "User",
      targetEntityId: ctx.userId,
      metadata: { role: targetRole },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      role: updatedUser?.role ?? targetRole,
      requiresApproval:
        targetRole !== "TRAINEE" && !(updatedUser?.adminApproved ?? false),
    });
  } catch (err: unknown) {
    console.error("Onboarding error:", err);
    return NextResponse.json(
      { error: "Failed to complete onboarding. Please try again." },
      { status: 500 }
    );
  }
}
