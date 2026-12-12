import prisma from "@/lib/prisma";
import { logAuditAction } from "@/lib/audit";
import { getConfiguredMilestones } from "@/services/job-runner.service";

export type ApplicationStatus =
  | "APPLIED"
  | "UNDER_REVIEW"
  | "SHORTLISTED"
  | "INTERVIEW"
  | "OFFERED"
  | "OFFER_ACCEPTED"
  | "JOINED"
  | "REJECTED"
  | "WITHDRAWN"
  | "OFFER_DECLINED";

const EMPLOYER_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  APPLIED: ["UNDER_REVIEW", "SHORTLISTED", "REJECTED"],
  UNDER_REVIEW: ["SHORTLISTED", "INTERVIEW", "REJECTED"],
  SHORTLISTED: ["INTERVIEW", "OFFERED", "REJECTED"],
  INTERVIEW: ["OFFERED", "REJECTED"],
  OFFERED: ["REJECTED"],
  OFFER_ACCEPTED: ["JOINED", "REJECTED"],
  JOINED: [],
  REJECTED: [],
  WITHDRAWN: [],
  OFFER_DECLINED: [],
};

const TRAINEE_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  APPLIED: ["WITHDRAWN"],
  UNDER_REVIEW: ["WITHDRAWN"],
  SHORTLISTED: ["WITHDRAWN"],
  INTERVIEW: ["WITHDRAWN"],
  OFFERED: ["OFFER_ACCEPTED", "OFFER_DECLINED"],
  OFFER_ACCEPTED: ["WITHDRAWN"],
  JOINED: [],
  REJECTED: [],
  WITHDRAWN: [],
  OFFER_DECLINED: [],
};

export function canTransitionApplication(
  from: ApplicationStatus,
  to: ApplicationStatus,
  actorType: "EMPLOYER" | "TRAINEE"
): boolean {
  const table = actorType === "EMPLOYER" ? EMPLOYER_TRANSITIONS : TRAINEE_TRANSITIONS;
  return table[from]?.includes(to) ?? false;
}

export async function submitJobApplication({
  traineeId,
  userId,
  jobId,
  notes,
}: {
  traineeId: string;
  userId: string;
  jobId: string;
  notes?: string;
}) {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: { employer: { select: { id: true, userId: true, companyName: true } } },
  });

  if (!job) {
    throw new Error("Vacancy not found.");
  }
  if (job.status !== "OPEN") {
    throw new Error("This vacancy is no longer open for applications.");
  }
  if (job.deadline && job.deadline < new Date()) {
    throw new Error("The application deadline for this vacancy has passed.");
  }

  const existing = await prisma.application.findUnique({
    where: { traineeId_jobId: { traineeId, jobId } },
    select: { id: true },
  });
  if (existing) {
    throw new Error("You have already applied to this vacancy.");
  }

  const application = await prisma.$transaction(async (tx) => {
    const created = await tx.application.create({
      data: {
        traineeId,
        jobId,
        status: "APPLIED",
        notes: notes || null,
      },
    });

    await tx.notification.create({
      data: {
        userId: job.employer.userId,
        type: "APPLICATION",
        title: "New Job Application",
        message: `A candidate applied for "${job.title}".`,
        link: "/employer/applications",
        dedupeKey: `app-submit:${created.id}`,
      },
    });

    return created;
  });

  await logAuditAction({
    userId,
    role: "TRAINEE",
    action: "APPLICATION_SUBMITTED",
    targetEntity: "Application",
    targetEntityId: application.id,
    metadata: { jobId },
  });

  return application;
}

export async function transitionApplicationStatus({
  applicationId,
  toStatus,
  actorUserId,
  actorType,
  notes,
  joiningDetails,
}: {
  applicationId: string;
  toStatus: ApplicationStatus;
  actorUserId: string;
  actorType: "EMPLOYER" | "TRAINEE";
  notes?: string;
  joiningDetails?: {
    monthlySalary?: number;
    startDate?: Date;
  };
}) {
  const updated = await prisma.$transaction(async (tx) => {
    const app = await tx.application.findUnique({
      where: { id: applicationId },
      include: {
        trainee: { select: { id: true, userId: true } },
        job: {
          include: {
            employer: { select: { id: true, userId: true, companyName: true } },
          },
        },
      },
    });

    if (!app) {
      throw new Error("Application not found.");
    }

    const fromStatus = app.status as ApplicationStatus;
    if (!canTransitionApplication(fromStatus, toStatus, actorType)) {
      throw new Error(
        `Invalid application transition from ${fromStatus} to ${toStatus} for ${actorType}.`
      );
    }

    const now = new Date();
    let employmentRecordId = app.employmentRecordId;

    // Only confirmed joining creates an EmploymentRecord + CompensationHistory + FollowUp milestones
    if (toStatus === "JOINED") {
      const startDate = joiningDetails?.startDate || now;
      const monthlySalary =
        joiningDetails?.monthlySalary ?? app.job.salaryMin ?? 15000;

      const employment = await tx.employmentRecord.create({
        data: {
          traineeId: app.traineeId,
          employerId: app.job.employerId,
          companyName: app.job.employer.companyName,
          jobTitle: app.job.title,
          locationDistrict: app.job.locationDistrict,
          locationState: app.job.locationState,
          monthlySalary,
          employmentType: app.job.employmentType,
          startDate,
          isCurrent: true,
          verificationStatus: "EMPLOYER_VERIFIED",
          verifiedAt: now,
        },
      });
      employmentRecordId = employment.id;

      await tx.compensationHistory.create({
        data: {
          traineeId: app.traineeId,
          monthlySalary,
          recordedAt: startDate,
          source: "EMPLOYER_VERIFIED",
          notes: `Initial compensation upon joining ${app.job.employer.companyName}`,
        },
      });

      await tx.traineeProfile.update({
        where: { id: app.traineeId },
        data: { currentStatus: "EMPLOYED" },
      });

      // Use lifecycleRef scoped to this employment record so re-employment creates fresh milestones
      const lifecycleRef = `employment:${employment.id}`;
      const milestones = getConfiguredMilestones();
      for (const days of milestones) {
        const scheduledDate = new Date(startDate.getTime() + days * 24 * 60 * 60 * 1000);
        await tx.followUp.upsert({
          where: {
            traineeId_lifecycleRef_milestoneDays: {
              traineeId: app.traineeId,
              lifecycleRef,
              milestoneDays: days,
            },
          },
          update: {},
          create: {
            traineeId: app.traineeId,
            lifecycleRef,
            milestoneDays: days,
            scheduledDate,
            isCompleted: false,
          },
        });
      }
    }

    const result = await tx.application.update({
      where: { id: applicationId },
      data: {
        status: toStatus,
        notes: notes ?? app.notes,
        offerAcceptedAt: toStatus === "OFFER_ACCEPTED" ? now : app.offerAcceptedAt,
        joinedAt: toStatus === "JOINED" ? now : app.joinedAt,
        employmentRecordId,
      },
    });

    const recipientUserId =
      actorType === "EMPLOYER" ? app.trainee.userId : app.job.employer.userId;

    await tx.notification.create({
      data: {
        userId: recipientUserId,
        type: toStatus === "JOINED" ? "EMPLOYMENT" : "APPLICATION",
        title: `Application ${toStatus.replace(/_/g, " ")}`,
        message: `Application for "${app.job.title}" at ${app.job.employer.companyName} is now ${toStatus.replace(/_/g, " ").toLowerCase()}.`,
        link: actorType === "EMPLOYER" ? "/trainee/jobs" : "/employer/applications",
        dedupeKey: `app-status:${app.id}:${toStatus}:${now.getTime()}`,
      },
    });

    return result;
  });

  await logAuditAction({
    userId: actorUserId,
    role: actorType,
    action: `APPLICATION_${toStatus}`,
    targetEntity: "Application",
    targetEntityId: applicationId,
    metadata: { toStatus },
  });

  return updated;
}
