import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { submitFollowUpResponse } from "@/services/followup.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ followUps: [] });
  }

  const followUps = await prisma.followUp.findMany({
    where: { traineeId: ctx.traineeProfileId },
    orderBy: { milestoneDays: "asc" },
  });

  return NextResponse.json({ followUps });
}

const submitSchema = z.object({
  followUpId: z.string().min(1),
  isEmployed: z.boolean(),
  employmentType: z.string().trim().max(50).optional(),
  companyName: z.string().trim().max(150).optional(),
  jobTitle: z.string().trim().max(150).optional(),
  currentSalary: z.number().int().nonnegative().optional(),
  sameEmployerAsPlacement: z.boolean().optional(),
  skillRelevanceScore: z.number().int().min(1).max(5).optional(),
  promotionReceived: z.boolean().optional(),
  trainingRelevance: z
    .enum(["VERY_RELEVANT", "RELEVANT", "PARTIALLY_RELEVANT", "NOT_RELEVANT"])
    .optional(),
  nonPlacementReason: z.string().trim().max(100).optional(),
  nonPlacementNotes: z.string().trim().max(1000).optional(),
  feedback: z.string().trim().max(1000).optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ error: "Trainee profile not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid follow-up response" },
      { status: 400 }
    );
  }

  try {
    const updated = await submitFollowUpResponse({
      ...parsed.data,
      traineeId: ctx.traineeProfileId,
      actorUserId: ctx.userId,
    });
    return NextResponse.json({ success: true, followUp: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to submit follow-up" },
      { status: 400 }
    );
  }
}
