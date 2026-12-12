import prisma from "@/lib/prisma";
import { cleanupOrphanFiles } from "@/lib/storage";
import { logError, logEvent } from "@/lib/logger";

export const DEFAULT_FOLLOWUP_MILESTONES = [30, 90, 180, 365];

export function getConfiguredMilestones(): number[] {
  const raw = process.env.FOLLOWUP_MILESTONES_DAYS;
  if (!raw) return DEFAULT_FOLLOWUP_MILESTONES;
  const parsed = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 1825);
  return parsed.length > 0 ? parsed : DEFAULT_FOLLOWUP_MILESTONES;
}

export async function enqueueJob({
  type,
  payload,
  idempotencyKey,
  runAt = new Date(),
}: {
  type: "SCHEDULE_FOLLOWUPS" | "FOLLOWUP_REMINDER" | "CLEANUP_ORPHAN_FILES";
  payload: Record<string, unknown>;
  idempotencyKey: string;
  runAt?: Date;
}) {
  return prisma.jobQueue.upsert({
    where: { idempotencyKey },
    update: {},
    create: {
      type,
      payload: JSON.stringify(payload),
      idempotencyKey,
      status: "PENDING",
      runAt,
    },
  });
}

export async function scheduleFollowUpsForTrainee(
  traineeId: string,
  startDate: Date = new Date(),
  lifecycleRef: string = "general"
) {
  const milestones = getConfiguredMilestones();
  const created: number[] = [];

  for (const days of milestones) {
    const scheduledDate = new Date(startDate.getTime() + days * 24 * 60 * 60 * 1000);
    await prisma.followUp.upsert({
      where: {
        traineeId_lifecycleRef_milestoneDays: { traineeId, lifecycleRef, milestoneDays: days },
      },
      update: {},
      create: {
        traineeId,
        lifecycleRef,
        milestoneDays: days,
        scheduledDate,
        isCompleted: false,
      },
    });
    created.push(days);
  }

  return created;
}

export async function processPendingJobs(limit = 20): Promise<{
  processed: number;
  failed: number;
}> {
  const now = new Date();
  const jobs = await prisma.jobQueue.findMany({
    where: {
      status: "PENDING",
      runAt: { lte: now },
      attempts: { lt: 3 },
    },
    orderBy: { runAt: "asc" },
    take: limit,
  });

  let processed = 0;
  let failed = 0;

  for (const job of jobs) {
    try {
      await prisma.jobQueue.update({
        where: { id: job.id },
        data: { status: "PROCESSING", attempts: { increment: 1 } },
      });

      const payload = JSON.parse(job.payload || "{}");

      if (job.type === "SCHEDULE_FOLLOWUPS" && payload.traineeId) {
        await scheduleFollowUpsForTrainee(
          String(payload.traineeId),
          payload.startDate ? new Date(String(payload.startDate)) : new Date()
        );
      } else if (job.type === "FOLLOWUP_REMINDER" && payload.userId && payload.followUpId) {
        await prisma.notification.upsert({
          where: { dedupeKey: `followup-reminder:${payload.followUpId}` },
          update: {},
          create: {
            userId: String(payload.userId),
            type: "FOLLOWUP",
            title: "Career Follow-Up Due",
            message: "Please complete your scheduled longitudinal career check-in.",
            link: "/trainee/followups",
            dedupeKey: `followup-reminder:${payload.followUpId}`,
          },
        });
      } else if (job.type === "CLEANUP_ORPHAN_FILES") {
        const [credentials, resumes] = await Promise.all([
          prisma.credential.findMany({
            where: { fileStorageKey: { not: null } },
            select: { fileStorageKey: true },
          }),
          prisma.traineeProfile.findMany({
            where: { resumeUrl: { not: null } },
            select: { resumeUrl: true },
          }),
        ]);
        await cleanupOrphanFiles(
          "credentials",
          new Set(credentials.map((c) => c.fileStorageKey!).filter(Boolean))
        );
        await cleanupOrphanFiles(
          "resumes",
          new Set(resumes.map((r) => r.resumeUrl!).filter(Boolean))
        );
      }

      await prisma.jobQueue.update({
        where: { id: job.id },
        data: { status: "COMPLETED", completedAt: new Date(), lastError: null },
      });
      processed++;
    } catch (err) {
      failed++;
      logError("BACKGROUND_JOB_FAILED", err, { jobId: job.id, type: job.type });
      await prisma.jobQueue.update({
        where: { id: job.id },
        data: {
          status: job.attempts + 1 >= job.maxAttempts ? "FAILED" : "PENDING",
          lastError: err instanceof Error ? err.message : String(err),
        },
      });
    }
  }

  logEvent("info", "BACKGROUND_JOBS_PROCESSED", { processed, failed });
  return { processed, failed };
}
