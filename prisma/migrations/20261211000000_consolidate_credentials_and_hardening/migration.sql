-- CareerLoop Data-Preserving Migration: Consolidate Credentials & Security Hardening
-- Target: PostgreSQL
-- NOTE: Run inside a transaction. Preserves all existing Certification and Certificate rows.

BEGIN;

-- 1. User security & lifecycle columns
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "suspendedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "deletionRequestedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletionScheduledFor" TIMESTAMP(3);

UPDATE "User" SET "role" = 'TRAINEE' WHERE "role" = 'STUDENT';

-- 2. Auth token & organization membership tables
CREATE TABLE IF NOT EXISTS "EmailVerificationToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "PasswordResetToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "OrganizationMembership" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "organizationType" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "staffRole" TEXT NOT NULL DEFAULT 'STAFF',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "invitedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("userId", "organizationType", "organizationId")
);

CREATE TABLE IF NOT EXISTS "OrganizationInvitation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL,
  "organizationType" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "staffRole" TEXT NOT NULL DEFAULT 'STAFF',
  "tokenHash" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "invitedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. Authoritative Credential table & history
CREATE TABLE IF NOT EXISTS "Credential" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "traineeId" TEXT NOT NULL REFERENCES "TraineeProfile"("id") ON DELETE CASCADE,
  "programId" TEXT REFERENCES "TrainingProgram"("id") ON DELETE SET NULL,
  "providerId" TEXT REFERENCES "TrainingProviderProfile"("id") ON DELETE SET NULL,
  "title" TEXT NOT NULL,
  "courseName" TEXT,
  "issuingAuthority" TEXT NOT NULL,
  "isExternalIssuer" BOOLEAN NOT NULL DEFAULT false,
  "certificateNumber" TEXT NOT NULL UNIQUE,
  "externalCredentialId" TEXT,
  "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiryDate" TIMESTAMP(3),
  "fileStorageKey" TEXT,
  "fileName" TEXT,
  "fileMimeType" TEXT,
  "fileSize" INTEGER,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "reviewerId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "verificationNotes" TEXT,
  "rejectionReason" TEXT,
  "revocationReason" TEXT,
  "submittedAt" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "CredentialVerificationHistory" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "credentialId" TEXT NOT NULL REFERENCES "Credential"("id") ON DELETE CASCADE,
  "fromStatus" TEXT,
  "toStatus" TEXT NOT NULL,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "notes" TEXT,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. Migrate existing Certification rows preserving original identifiers & status
DO $legacy_certification$
BEGIN
  IF to_regclass('"Certification"') IS NOT NULL THEN
    EXECUTE $migration$
INSERT INTO "Credential" (
  "id", "traineeId", "programId", "providerId", "title", "courseName",
  "issuingAuthority", "isExternalIssuer", "certificateNumber",
  "issueDate", "expiryDate", "fileStorageKey", "status",
  "verificationNotes", "verifiedAt", "createdAt", "updatedAt"
)
SELECT
  c."id",
  c."traineeId",
  c."programId",
  tp."providerId",
  COALESCE(tp."title", 'Training Credential'),
  tp."title",
  c."issuingAuthority",
  false,
  CASE
    WHEN EXISTS (
      SELECT 1 FROM "Credential" existing
      WHERE existing."certificateNumber" = c."certificateNumber"
    ) THEN c."certificateNumber" || '-LEGACY-' || c."id"
    ELSE c."certificateNumber"
  END,
  c."issueDate",
  c."expiryDate",
  c."credentialUrl",
  CASE
    WHEN c."verificationStatus" IN ('VERIFIED', 'PROVIDER_VERIFIED') THEN 'VERIFIED'
    WHEN c."verificationStatus" = 'PENDING_VERIFICATION' THEN 'PENDING_VERIFICATION'
    WHEN c."verificationStatus" = 'REJECTED' THEN 'REJECTED'
    WHEN c."verificationStatus" = 'EXPIRED' THEN 'EXPIRED'
    ELSE 'DRAFT'
  END,
  c."verificationNotes",
  c."verifiedAt",
  c."createdAt",
  c."createdAt"
FROM "Certification" c
LEFT JOIN "TrainingProgram" tp ON tp."id" = c."programId"
ON CONFLICT ("certificateNumber") DO NOTHING
$migration$;
  END IF;
END
$legacy_certification$;

-- 5. Migrate existing Certificate rows (external student certificates)
DO $legacy_certificate$
BEGIN
  IF to_regclass('"Certificate"') IS NOT NULL THEN
    EXECUTE $migration$
INSERT INTO "TraineeProfile" (
  "id", "userId", "traineeId", "district", "state", "currentStatus", "createdAt", "updatedAt"
)
SELECT
  'LEGACY-TRAINEE-' || cert."studentId",
  cert."studentId",
  'CLP-LEGACY-' || cert."studentId",
  'National',
  'National',
  'CERTIFIED',
  NOW(),
  NOW()
FROM "Certificate" cert
WHERE NOT EXISTS (
  SELECT 1 FROM "TraineeProfile" tp
  WHERE tp."userId" = cert."studentId"
)
ON CONFLICT ("userId") DO NOTHING;

INSERT INTO "Credential" (
  "id", "traineeId", "programId", "providerId", "title", "courseName",
  "issuingAuthority", "isExternalIssuer", "certificateNumber", "externalCredentialId",
  "issueDate", "expiryDate", "fileStorageKey", "fileName", "fileSize",
  "status", "reviewerId", "verificationNotes", "verifiedAt", "description",
  "createdAt", "updatedAt"
)
SELECT
  cert."id",
  t."id",
  NULL,
  NULL,
  cert."certificateName",
  cert."courseName",
  cert."issuingOrganization",
  true,
  CASE
    WHEN EXISTS (
      SELECT 1 FROM "Credential" existing
      WHERE existing."certificateNumber" =
        COALESCE(cert."certificateExternalId", 'EXT-' || cert."id")
    ) THEN COALESCE(cert."certificateExternalId", 'EXT-' || cert."id") || '-LEGACY-' || cert."id"
    ELSE COALESCE(cert."certificateExternalId", 'EXT-' || cert."id")
  END,
  cert."certificateExternalId",
  cert."issueDate",
  cert."expiryDate",
  cert."fileUrl",
  cert."fileName",
  cert."fileSize",
  CASE
    WHEN cert."status" = 'APPROVED' THEN 'VERIFIED'
    WHEN cert."status" = 'PENDING' THEN 'PENDING_VERIFICATION'
    WHEN cert."status" IN ('REJECTED', 'RESUBMIT') THEN 'REJECTED'
    ELSE 'DRAFT'
  END,
  cert."reviewerId",
  cert."reviewerComments",
  cert."reviewedAt",
  cert."description",
  cert."uploadedAt",
  COALESCE(cert."reviewedAt", cert."uploadedAt")
FROM "Certificate" cert
INNER JOIN "TraineeProfile" t ON t."userId" = cert."studentId"
ON CONFLICT ("certificateNumber") DO NOTHING
$migration$;
  END IF;
END
$legacy_certificate$;

-- 6. Application linkage columns
ALTER TABLE "Application"
  ADD COLUMN IF NOT EXISTS "offerAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "joinedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "employmentRecordId" TEXT;

-- 7. Organizations, Notifications, Interventions & JobQueue tables
CREATE TABLE IF NOT EXISTS "Organization" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "district" TEXT,
  "state" TEXT NOT NULL DEFAULT 'National',
  "isVerified" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "Organization_type_status_idx" ON "Organization"("type", "status");

CREATE TABLE IF NOT EXISTS "Notification" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "link" TEXT,
  "isRead" BOOLEAN NOT NULL DEFAULT false,
  "readAt" TIMESTAMP(3),
  "dedupeKey" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "Intervention" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "traineeId" TEXT NOT NULL REFERENCES "TraineeProfile"("id") ON DELETE CASCADE,
  "followUpId" TEXT,
  "createdById" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "assignedToId" TEXT REFERENCES "User"("id") ON DELETE SET NULL,
  "reason" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "actionPlan" TEXT,
  "resolutionNotes" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

DO $$
BEGIN
  IF to_regclass('"BackgroundJob"') IS NOT NULL AND to_regclass('"JobQueue"') IS NULL THEN
    ALTER TABLE "BackgroundJob" RENAME TO "JobQueue";
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "JobQueue" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "type" TEXT NOT NULL,
  "payload" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
