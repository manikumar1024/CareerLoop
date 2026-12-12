import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth, hasOrganizationAccess } from "@/lib/authz";
import {
  transitionApplicationStatus,
  type ApplicationStatus,
} from "@/services/recruitment.service";

const patchSchema = z.object({
  status: z.enum([
    "UNDER_REVIEW",
    "SHORTLISTED",
    "INTERVIEW",
    "OFFERED",
    "OFFER_ACCEPTED",
    "JOINED",
    "REJECTED",
    "WITHDRAWN",
    "OFFER_DECLINED",
  ]),
  notes: z.string().trim().max(1000).optional(),
  monthlySalary: z.number().int().positive().optional(),
  startDate: z.string().datetime().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({
    roles: ["EMPLOYER", "TRAINEE"],
    requireApproved: false,
  });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const app = await prisma.application.findUnique({
    where: { id },
    include: { job: { select: { employerId: true } } },
  });

  if (!app) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  if (ctx.role === "TRAINEE") {
    if (app.traineeId !== ctx.traineeProfileId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  } else {
    if (
      !ctx.adminApproved ||
      !hasOrganizationAccess(ctx, "EMPLOYER", app.job.employerId, [
        "OWNER",
        "ADMIN",
        "RECRUITER",
      ])
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const body = await req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid status update" },
      { status: 400 }
    );
  }

  try {
    const updated = await transitionApplicationStatus({
      applicationId: app.id,
      toStatus: parsed.data.status as ApplicationStatus,
      actorUserId: ctx.userId,
      actorType: ctx.role === "TRAINEE" ? "TRAINEE" : "EMPLOYER",
      notes: parsed.data.notes,
      joiningDetails:
        parsed.data.status === "JOINED"
          ? {
              monthlySalary: parsed.data.monthlySalary,
              startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : undefined,
            }
          : undefined,
    });

    return NextResponse.json({ success: true, application: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Status update failed" },
      { status: 400 }
    );
  }
}
