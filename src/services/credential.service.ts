import prisma from "@/lib/prisma";
import { logAuditAction } from "@/lib/audit";

export type CredentialStatus =
  | "DRAFT"
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "REJECTED"
  | "EXPIRED"
  | "REVOKED";

const ALLOWED_TRANSITIONS: Record<CredentialStatus, CredentialStatus[]> = {
  DRAFT: ["PENDING_VERIFICATION"],
  PENDING_VERIFICATION: ["VERIFIED", "REJECTED"],
  REJECTED: ["PENDING_VERIFICATION", "DRAFT"],
  VERIFIED: ["EXPIRED", "REVOKED"],
  EXPIRED: ["PENDING_VERIFICATION"],
  REVOKED: [],
};

export function canTransitionCredentialStatus(
  from: CredentialStatus,
  to: CredentialStatus
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export interface CreateCredentialInput {
  traineeId: string;
  actorUserId: string;
  title: string;
  courseName?: string;
  issuingAuthority: string;
  isExternalIssuer: boolean;
  providerId?: string | null;
  programId?: string | null;
  certificateNumber: string;
  externalCredentialId?: string | null;
  issueDate?: Date;
  expiryDate?: Date | null;
  description?: string | null;
  submitForVerification: boolean;
  fileStorageKey?: string | null;
  fileName?: string | null;
  fileMimeType?: string | null;
  fileSize?: number | null;
}

export async function createCredential(input: CreateCredentialInput) {
  if (input.providerId) {
    const provider = await prisma.trainingProviderProfile.findUnique({
      where: { id: input.providerId },
      select: { id: true, isVerified: true },
    });
    if (!provider) {
      throw new Error("Selected training provider does not exist.");
    }
  }

  if (input.programId) {
    const program = await prisma.trainingProgram.findUnique({
      where: { id: input.programId },
      select: { id: true, providerId: true },
    });
    if (!program) {
      throw new Error("Selected training program does not exist.");
    }
    if (input.providerId && program.providerId !== input.providerId) {
      throw new Error("Training program does not belong to the selected provider.");
    }
  }

  const existingNumber = await prisma.credential.findUnique({
    where: { certificateNumber: input.certificateNumber },
    select: { id: true },
  });
  if (existingNumber) {
    throw new Error("A credential with this certificate number already exists.");
  }

  const initialStatus: CredentialStatus = input.submitForVerification
    ? "PENDING_VERIFICATION"
    : "DRAFT";

  const created = await prisma.$transaction(async (tx) => {
    const credential = await tx.credential.create({
      data: {
        traineeId: input.traineeId,
        programId: input.programId || null,
        providerId: input.providerId || null,
        title: input.title,
        courseName: input.courseName || input.title,
        issuingAuthority: input.issuingAuthority,
        isExternalIssuer: input.isExternalIssuer,
        certificateNumber: input.certificateNumber,
        externalCredentialId: input.externalCredentialId || null,
        issueDate: input.issueDate || new Date(),
        expiryDate: input.expiryDate || null,
        description: input.description || null,
        fileStorageKey: input.fileStorageKey || null,
        fileName: input.fileName || null,
        fileMimeType: input.fileMimeType || null,
        fileSize: input.fileSize || null,
        status: initialStatus,
        submittedAt: input.submitForVerification ? new Date() : null,
      },
    });

    await tx.credentialVerificationHistory.create({
      data: {
        credentialId: credential.id,
        fromStatus: null,
        toStatus: initialStatus,
        actorId: input.actorUserId,
        notes: input.submitForVerification
          ? "Submitted for verification"
          : "Saved as draft",
      },
    });

    if (initialStatus === "PENDING_VERIFICATION" && input.providerId) {
      const provider = await tx.trainingProviderProfile.findUnique({
        where: { id: input.providerId },
        select: { userId: true },
      });
      if (provider) {
        await tx.notification.create({
          data: {
            userId: provider.userId,
            type: "CREDENTIAL",
            title: "Credential Verification Requested",
            message: `A trainee submitted "${input.title}" (${input.certificateNumber}) for verification.`,
            link: "/provider/certificates",
            dedupeKey: `cred-submit:${credential.id}`,
          },
        });
      }
    }

    return credential;
  });

  await logAuditAction({
    userId: input.actorUserId,
    action: "CREDENTIAL_CREATED",
    targetEntity: "Credential",
    targetEntityId: created.id,
    metadata: { status: initialStatus, isExternalIssuer: input.isExternalIssuer },
  });

  return created;
}

export async function transitionCredentialStatus({
  credentialId,
  toStatus,
  actorUserId,
  actorRole,
  notes,
  reason,
}: {
  credentialId: string;
  toStatus: CredentialStatus;
  actorUserId: string;
  actorRole: string;
  notes?: string;
  reason?: string;
}) {
  const updated = await prisma.$transaction(async (tx) => {
    const credential = await tx.credential.findUnique({
      where: { id: credentialId },
      include: {
        trainee: { select: { id: true, userId: true } },
        program: { select: { id: true, skillsOffered: true } },
      },
    });

    if (!credential) {
      throw new Error("Credential not found.");
    }

    const fromStatus = credential.status as CredentialStatus;
    if (!canTransitionCredentialStatus(fromStatus, toStatus)) {
      throw new Error(
        `Invalid credential status transition from ${fromStatus} to ${toStatus}.`
      );
    }

    const now = new Date();
    const result = await tx.credential.update({
      where: { id: credentialId },
      data: {
        status: toStatus,
        reviewerId: actorUserId,
        verificationNotes: notes ?? credential.verificationNotes,
        rejectionReason: toStatus === "REJECTED" ? reason || notes || "Rejected" : credential.rejectionReason,
        revocationReason: toStatus === "REVOKED" ? reason || notes || "Revoked" : credential.revocationReason,
        submittedAt: toStatus === "PENDING_VERIFICATION" ? now : credential.submittedAt,
        verifiedAt: toStatus === "VERIFIED" ? now : credential.verifiedAt,
        revokedAt: toStatus === "REVOKED" ? now : credential.revokedAt,
      },
    });

    await tx.credentialVerificationHistory.create({
      data: {
        credentialId,
        fromStatus,
        toStatus,
        actorId: actorUserId,
        notes: notes || null,
        reason: reason || null,
      },
    });

    // When verified, sync authorized skill evidence & notify trainee
    if (toStatus === "VERIFIED" && credential.program?.skillsOffered) {
      const skillNames = credential.program.skillsOffered
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      for (const skillName of skillNames) {
        let skill = await tx.skill.findUnique({ where: { name: skillName } });
        if (!skill) {
          skill = await tx.skill.create({
            data: { name: skillName, category: "Technical" },
          });
        }

        await tx.traineeSkill.upsert({
          where: {
            traineeId_skillId: {
              traineeId: credential.trainee.id,
              skillId: skill.id,
            },
          },
          update: {
            verificationStatus: "VERIFIED",
          },
          create: {
            traineeId: credential.trainee.id,
            skillId: skill.id,
            proficiencyLevel: "INTERMEDIATE",
            verificationStatus: "VERIFIED",
          },
        });

        await tx.skillEvidence.create({
          data: {
            traineeId: credential.trainee.id,
            skillId: skill.id,
            sourceType: "CERTIFICATION",
            sourceId: credential.id,
            verificationStatus: "VERIFIED",
            confidenceLevel: "HIGH",
            verifiedBy: actorUserId,
            verifiedAt: now,
            description: `Verified via credential ${credential.certificateNumber}`,
          },
        });
      }
    }

    await tx.notification.create({
      data: {
        userId: credential.trainee.userId,
        type: "CREDENTIAL",
        title: `Credential ${toStatus.replace(/_/g, " ")}`,
        message: `Your credential "${credential.title}" is now ${toStatus.replace(/_/g, " ").toLowerCase()}.`,
        link: "/trainee/certifications",
        dedupeKey: `cred-transition:${credential.id}:${toStatus}:${now.getTime()}`,
      },
    });

    return result;
  });

  await logAuditAction({
    userId: actorUserId,
    role: actorRole,
    action: `CREDENTIAL_${toStatus}`,
    targetEntity: "Credential",
    targetEntityId: credentialId,
    metadata: { toStatus, reason, notes },
  });

  return updated;
}
