# CareerLoop Architecture

## Overview
CareerLoop is a modular monolith built with Next.js 14 (App Router), TypeScript, Prisma, and PostgreSQL.

## Layers
1. **HTTP / App Router (`src/app/**`)**:
   - Server Components and Client Components for five separated workspaces: Trainee (`/trainee`), Training Provider (`/provider`), Employer (`/employer`), Government (`/admin`), and System Administrator (`/sysadmin`).
   - API Route Handlers (`src/app/api/**`) that validate inputs with `zod`, enforce authorization via `requireAuth()`, and delegate business logic to domain services.
2. **Security & Policy Layer (`src/lib/auth.ts`, `src/lib/authz.ts`, `src/lib/env.ts`, `src/lib/rate-limit.ts`, `src/middleware.ts`)**:
   - Database-authoritative JWT/session validation (checking `status === "ACTIVE"`, `role`, `adminApproved`, and `sessionVersion` on every request).
   - Centralized organization-scoped RBAC (`hasOrganizationAccess`, `getAccessibleProviderIds`, `getAccessibleEmployerIds`).
   - Sliding-window rate limiting on auth endpoints.
3. **Domain Services (`src/services/**`)**:
   - `credential.service.ts`: Authoritative credential creation, state transitions, verification history, and skill evidence synchronization.
   - `recruitment.service.ts`: Explicit recruitment state machine (`APPLIED -> UNDER_REVIEW -> SHORTLISTED -> INTERVIEW -> OFFERED -> OFFER_ACCEPTED -> JOINED`) and transactional creation of `EmploymentRecord`, `CompensationHistory`, and `FollowUp` milestones upon confirmed joining.
   - `followup.service.ts`: Longitudinal check-in recording, wage observation history, and automatic `Intervention` creation on placement difficulty.
   - `job-runner.service.ts`: Idempotent `JobQueue` queue for follow-up scheduling, reminders, and orphan file cleanup.
4. **Private Storage (`src/lib/storage.ts`)**:
   - Stores credential documents and resumes outside `public/` in `FILE_STORAGE_DIR`, with magic-byte verification, size limits, and authorized download endpoints (`/api/files/credentials/[id]`, `/api/files/resumes/[traineeId]`).
5. **Analytics & AI (`src/lib/analytics.ts`, `src/lib/ai-service.ts`)**:
   - Person-based cohort metrics, matched wage progression, and milestone response rates.
   - Explainable skill-gap analysis with Zod schema validation, 8s timeout, bounded retry, and deterministic fallback.
