import prisma from "@/lib/prisma";
import { logAuditAction } from "@/lib/audit";

export interface SubmitFollowUpInput {
  followUpId: string;
  traineeId: string;
  actorUserId: string;
  isEmployed: boolean;
  employmentType?: string;
  companyName?: string;
  jobTitle?: string;
  currentSalary?: number;
  sameEmployerAsPlacement?: boolean;
  skillRelevanceScore?: number;
  promotionReceived?: boolean;
  trainingRelevance?: string;
  nonPlacementReason?: string;
  nonPlacementNotes?: string;
  feedback?: string;
}

export async function submitFollowUpResponse(input: SubmitFollowUpInput) {
  const result = await prisma.$transaction(async (tx) => {
    const followUp = await tx.followUp.findUnique({
      where: { id: input.followUpId },
    });

    if (!followUp || followUp.traineeId !== input.traineeId) {
      throw new Error("Follow-up milestone not found.");
    }

    const now = new Date();

    // Calculate wage increase against initial employment record if available
    let wageIncreasePercent: number | null = null;
    if (input.currentSalary && input.currentSalary > 0) {
      const firstEmp = await tx.employmentRecord.findFirst({
        where: { traineeId: input.traineeId },
        orderBy: { startDate: "asc" },
        select: { monthlySalary: true },
      });

      if (firstEmp && firstEmp.monthlySalary > 0) {
        wageIncreasePercent =
          Math.round(
            ((input.currentSalary - firstEmp.monthlySalary) / firstEmp.monthlySalary) * 1000
          ) / 10;
      }

      // Record historical wage observation
      await tx.compensationHistory.create({
        data: {
          traineeId: input.traineeId,
          monthlySalary: input.currentSalary,
          recordedAt: now,
          source: "FOLLOWUP",
          notes: `${followUp.milestoneDays}-day follow-up check-in`,
        },
      });
    }

    const updated = await tx.followUp.update({
      where: { id: followUp.id },
      data: {
        isCompleted: true,
        completedDate: now,
        isEmployed: input.isEmployed,
        employmentType: input.employmentType || null,
        companyName: input.companyName || null,
        jobTitle: input.jobTitle || null,
        currentSalary: input.currentSalary ?? null,
        sameEmployerAsPlacement: input.sameEmployerAsPlacement ?? null,
        skillRelevanceScore: input.skillRelevanceScore ?? null,
        promotionReceived: input.promotionReceived ?? null,
        wageIncreasePercent,
        trainingRelevance: input.trainingRelevance || null,
        nonPlacementReason: !input.isEmployed ? input.nonPlacementReason || "OTHER" : null,
        nonPlacementNotes: !input.isEmployed ? input.nonPlacementNotes || null : null,
        feedback: input.feedback || null,
      },
    });

    // Trigger intervention workflow if follow-up indicates difficulty
    const needsIntervention =
      !input.isEmployed ||
      (typeof input.skillRelevanceScore === "number" && input.skillRelevanceScore <= 2);

    if (needsIntervention) {
      const reason = !input.isEmployed
        ? `Not employed at ${followUp.milestoneDays}-day check-in (${input.nonPlacementReason || "UNSPECIFIED"})`
        : `Low skill relevance (${input.skillRelevanceScore}/5) reported at ${followUp.milestoneDays}-day check-in`;

      const intervention = await tx.intervention.create({
        data: {
          traineeId: input.traineeId,
          followUpId: followUp.id,
          createdById: input.actorUserId,
          reason,
          priority: !input.isEmployed ? "HIGH" : "MEDIUM",
          status: "OPEN",
        },
      });

      await tx.notification.create({
        data: {
          userId: input.actorUserId,
          type: "INTERVENTION",
          title: "Career Support Intervention Opened",
          message:
            "Based on your follow-up response, a support intervention has been opened to connect you with placement assistance.",
          link: "/trainee/followups",
          dedupeKey: `intervention:${intervention.id}`,
        },
      });
    }

    return updated;
  });

  await logAuditAction({
    userId: input.actorUserId,
    role: "TRAINEE",
    action: "FOLLOWUP_SUBMITTED",
    targetEntity: "FollowUp",
    targetEntityId: input.followUpId,
    metadata: { isEmployed: input.isEmployed },
  });

  return result;
}
