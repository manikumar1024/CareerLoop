# CareerLoop Data Model

## Core Entities (`prisma/schema.prisma`)
- **Identity & Access**: `User` (`role`, `status`, `adminApproved`, `sessionVersion`), `Account`, `Session`, `EmailVerificationToken`, `PasswordResetToken`, `OrganizationMembership`, `OrganizationInvitation`.
- **Profiles**: `TraineeProfile`, `TrainingProviderProfile`, `TrainerProfile`, `EmployerProfile`.
- **Training**: `TrainingProgram`, `Course`, `Batch`, `Enrollment` (`@@unique([traineeId, programId])`), `Assessment`.
- **Authoritative Credentials**: `Credential` (consolidates legacy `Certification` and `Certificate` models; states: `DRAFT`, `PENDING_VERIFICATION`, `VERIFIED`, `REJECTED`, `EXPIRED`, `REVOKED`), `CredentialVerificationHistory`.
- **Skills & Career**: `Skill`, `TraineeSkill`, `SkillEvidence`, `CareerTarget`, `CareerPath`, `CareerRequirement`, `UserRoadmap`, `RoadmapItem`, `Project`.
- **Recruitment & Employment**: `Job`, `JobSkillRequirement`, `Application` (`APPLIED -> UNDER_REVIEW -> SHORTLISTED -> INTERVIEW -> OFFERED -> OFFER_ACCEPTED -> JOINED` + `REJECTED`/`WITHDRAWN`/`OFFER_DECLINED`), `EmploymentRecord`, `CompensationHistory`, `SelfEmploymentRecord`, `ApprenticeshipRecord`.
- **Longitudinal Tracking & Governance**: `FollowUp` (`@@unique([traineeId, milestoneDays])`), `NonPlacementRecord`, `Intervention`, `Notification` (`dedupeKey`), `JobQueue` (`idempotencyKey`), `ConsentRecord`, `AuditLog`.

## Migrations
- `prisma/migrations/20261211000000_consolidate_credentials_and_hardening/migration.sql` migrates existing `Certification` and `Certificate` records into `Credential` without discarding data.
- `rollback.sql` in the same directory reverts the additive tables/columns while preserving legacy tables.
