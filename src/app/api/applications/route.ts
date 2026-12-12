import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleEmployerIds } from "@/lib/authz";
import { submitJobApplication } from "@/services/recruitment.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({
    roles: ["TRAINEE", "EMPLOYER"],
    requireApproved: false,
  });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (ctx.role === "TRAINEE") {
    if (!ctx.traineeProfileId) {
      return NextResponse.json({ applications: [] });
    }
    const applications = await prisma.application.findMany({
      where: { traineeId: ctx.traineeProfileId },
      include: {
        job: {
          include: {
            employer: { select: { companyName: true, isVerified: true } },
          },
        },
      },
      orderBy: { appliedAt: "desc" },
    });
    return NextResponse.json({ applications });
  }

  if (!ctx.adminApproved) {
    return NextResponse.json({ error: "Account pending approval" }, { status: 403 });
  }

  const employerIds = getAccessibleEmployerIds(ctx);
  if (employerIds.length === 0) {
    return NextResponse.json({ applications: [] });
  }

  const applications = await prisma.application.findMany({
    where: { job: { employerId: { in: employerIds } } },
    include: {
      job: { select: { id: true, title: true, locationDistrict: true } },
      trainee: {
        select: {
          id: true,
          traineeId: true,
          district: true,
          currentStatus: true,
          user: { select: { name: true, email: true, consentGiven: true } },
        },
      },
    },
    orderBy: { appliedAt: "desc" },
    take: 100,
  });

  return NextResponse.json({ applications });
}

const applySchema = z.object({
  jobId: z.string().min(1),
  notes: z.string().trim().max(1000).optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ error: "Trainee profile not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = applySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid jobId is required" }, { status: 400 });
  }

  try {
    const application = await submitJobApplication({
      traineeId: ctx.traineeProfileId,
      userId: ctx.userId,
      jobId: parsed.data.jobId,
      notes: parsed.data.notes,
    });
    return NextResponse.json({ success: true, application }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Application failed" },
      { status: 400 }
    );
  }
}
