-- Rollback script for 20261211000000_consolidate_credentials_and_hardening
-- Preserves legacy Certification and Certificate tables (which were not dropped by migration.sql).

BEGIN;

DROP TABLE IF EXISTS "JobQueue";
DROP TABLE IF EXISTS "Organization";
DROP TABLE IF EXISTS "Intervention";
DROP TABLE IF EXISTS "Notification";
DROP TABLE IF EXISTS "CredentialVerificationHistory";
DROP TABLE IF EXISTS "Credential";
DROP TABLE IF EXISTS "OrganizationInvitation";
DROP TABLE IF EXISTS "OrganizationMembership";
DROP TABLE IF EXISTS "PasswordResetToken";
DROP TABLE IF EXISTS "EmailVerificationToken";

ALTER TABLE "Application"
  DROP COLUMN IF EXISTS "employmentRecordId",
  DROP COLUMN IF EXISTS "joinedAt",
  DROP COLUMN IF EXISTS "offerAcceptedAt";

ALTER TABLE "User"
  DROP COLUMN IF EXISTS "deletionScheduledFor",
  DROP COLUMN IF EXISTS "deletionRequestedAt",
  DROP COLUMN IF EXISTS "suspendedReason",
  DROP COLUMN IF EXISTS "suspendedAt",
  DROP COLUMN IF EXISTS "sessionVersion",
  DROP COLUMN IF EXISTS "status";

COMMIT;
