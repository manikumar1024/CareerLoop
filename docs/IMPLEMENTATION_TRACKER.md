# CareerLoop — Implementation Tracker

Last Updated: 2026-12-11
Baseline Status:
- `npx prisma validate`: PASS
- `npx tsc --noEmit`: PASS
- `npm run lint`: BLOCKED (no `.eslintrc*` config; interactive prompt)
- `npm test`: FAIL (requires live DB; `.env` points to unreachable Neon host in sandbox)
- `npm run build`: Interrupted by restart (to be re-run after P0/P1 changes)

## Verification Evidence
- 2026-12-11: `npx prisma validate` PASS
- 2026-12-11: `npm run typecheck` PASS
- 2026-12-11: `npm run lint` PASS (288 existing warnings, 0 errors)
- 2026-12-11: `npm test` PASS (13 unit tests)
- 2026-12-11: `npm audit --omit=dev` PASS (0 production vulnerabilities)
- 2026-12-11: `npm run build` PASS with Next.js 16.5.1
- 2026-12-11: `npm run test:db` PASS (26 assertions against the live PostgreSQL database)
- 2026-12-11: Existing PostgreSQL schema hardened via `prisma db execute migration.sql`; migration deployment baseline issue does not affect direct migration application.
- 2026-12-12: Independent final audit found and fixed JWT legacy-session, intervention isolation, email-verification, OAuth ID, credential detail, stale-link, analytics, Compose, migration, and HTTP-header issues.
- 2026-12-12: `npm test` PASS (14 unit tests); `npm run test:db` PASS (26 assertions); `npm run test:e2e` PASS (21 assertions); `npm run build` PASS.

---

## Phase 1 (P0): Security and Authentication
Dependencies: None

| ID | Task | Acceptance Criteria | Status |
|---|---|---|---|
| SEC-01 | Upgrade Next.js 14.2.18 -> patched 14.2.x (fix CVE-2025-29927) & audit deps | `package.json` updated, `npm audit` reviewed | COMPLETE |
| SEC-02 | Startup env validation & remove hardcoded fallback secrets/codes | Missing/weak `NEXTAUTH_SECRET` or `DATABASE_URL` fails fast in prod; no `NEXT_PUBLIC_ADMIN_CODE` | COMPLETE |
| SEC-03 | Fix `src/lib/auth.ts`: separate registration from login, enforce password hash verification, remove auto-create & fallback password | Invalid/missing credentials rejected; no auto-creation during login; OAuth linking safe | COMPLETE |
| SEC-04 | DB-authoritative JWT/session & account suspension/revocation | JWT/session refreshes role, approval, suspension, sessionVersion from DB; client `update` cannot change role/approval | COMPLETE |
| SEC-05 | Separate registration, onboarding, email verification & password recovery | `/api/auth/register`, `/api/auth/verify-email`, `/api/auth/forgot-password`, `/api/auth/reset-password`; onboarding cannot escalate to privileged roles | COMPLETE |
| SEC-06 | Centralized authorization policies & rate limiting | `src/lib/authz.ts` + `src/lib/rate-limit.ts`; every protected API route/action enforces auth + role + approval + org scope + ownership | COMPLETE |
| SEC-07 | Secure `middleware.ts`, cookies, and Docker/Compose secrets | Middleware enforces session & role routing; Docker Compose uses env vars, no hardcoded secrets | COMPLETE |

---

## Phase 2 (P0): Database Integrity, Credential Consolidation & Private Storage
Dependencies: Phase 1

| ID | Task | Acceptance Criteria | Status |
|---|---|---|---|
| DB-01 | Canonical role system, Org membership, User status (`ACTIVE`/`SUSPENDED`), & `SYSTEM_ADMIN` separation | `Role` / `Organization` / `OrganizationMembership` / `PasswordResetToken` / `EmailVerificationToken` / `Notification` / `Intervention` / `JobQueue` models | COMPLETE |
| DB-02 | Consolidate `Certificate` + `Certification` into single authoritative `Credential` model | State machine `DRAFT -> PENDING_VERIFICATION -> VERIFIED | REJECTED` (+ `EXPIRED`/`REVOKED`), verification history, external issuer support, no auto-provider creation | COMPLETE |
| DB-03 | Private file storage outside `public/` + authorized download route | `/api/files/credentials/[id]` & `/api/files/resumes/[id]`, size/MIME/magic-byte validation, path traversal protection | COMPLETE |
| DB-04 | Data-preserving migration & seed isolation | Prisma migration scripts + `prisma/seed.js` isolated from production | COMPLETE |

---

## Phase 3 (P1): Shared Architecture & Cross-Portal Workflows
Dependencies: Phase 2

| ID | Task | Acceptance Criteria | Status |
|---|---|---|---|
| ARCH-01 | Domain service layer (`src/services/*`) & Zod validation | Separated HTTP handlers, validation, authz, services, background jobs | COMPLETE |
| ARCH-02 | Recruitment state machine & confirmed employment linkage | `APPLIED -> UNDER_REVIEW -> SHORTLISTED -> INTERVIEW -> OFFERED -> OFFER_ACCEPTED -> JOINED` (+ `REJECTED`/`WITHDRAWN`/`OFFER_DECLINED`); joining creates `EmploymentRecord` | COMPLETE |
| ARCH-03 | Lifecycle event integrations & idempotent background job runner | Program publish, enrollment, completion, credential verification, employment start -> follow-up milestones, wage observation, difficulty -> intervention | COMPLETE |

---

## Phase 4 (P1): Portal Consolidation, Analytics & Missing Core Functionality
Dependencies: Phase 3

| ID | Task | Acceptance Criteria | Status |
|---|---|---|---|
| PORT-01 | Trainee portal consolidation | Nav: Dashboard, My Profile, Skills & Training, Credentials, Opportunities, Career Journey, Settings | COMPLETE |
| PORT-02 | Training Provider portal consolidation (incl. Trainer permissions) | Nav: Dashboard, Programs & Batches, Trainees & Trainers, Certifications, Outcomes & Reports, Institution Settings | COMPLETE |
| PORT-03 | Employer portal consolidation | Nav: Dashboard, Jobs, Recruitment, Verifications, Workforce Outcomes, Company Settings | COMPLETE |
| PORT-04 | Government & System Admin separation | Gov: Overview, Regional Intelligence, Provider Performance, Employment & Outcomes, Interventions, Reports; SysAdmin: `/sysadmin` | COMPLETE |
| ANL-01 | Reconstruct `src/lib/analytics.ts` | Person-based distinct counts (0–100%), matched wage growth (allows negative), separate verified vs self-reported, metadata on reports | COMPLETE |
| CORE-01 | Notifications, Audit logs, Data export, Deletion request, Health/Readiness, Email provider | `/api/health`, `/api/ready`, `/api/notifications`, `/api/account/export`, `/api/account/delete` | COMPLETE |

---

## Phase 5 (P2): AI Optimization, Cleanup, UI/UX & Performance
Dependencies: Phase 4

| ID | Task | Acceptance Criteria | Status |
|---|---|---|---|
| AI-01 | Harden `src/lib/ai-service.ts` & remove unsupported/redundant features | Zod output validation, timeout/retry/fallback; remove vocab/comm/fake probability/unused AI models | COMPLETE |
| UI-01 | Reconstruct Landing Page & shared design system | Clean landing page ("Connecting Skills to Real Career Outcomes."), WCAG 2.2 AA components | COMPLETE |
| PERF-01 | Query pagination, selective fields, N+1 fixes, repo cleanup | Move HTML reports to `docs/`, remove dead routes/files | COMPLETE |

---

## Phase 6 (P3): Testing, Verification & Deployment Readiness
Dependencies: Phase 5

| ID | Task | Acceptance Criteria | Status |
|---|---|---|---|
| QA-01 | Comprehensive test suite importing real production modules | Unit + integration tests for auth, authz, credentials, analytics, lifecycle, AI fallback | COMPLETE |
| DOC-01 | ESLint config, CI gates, Docker/PostgreSQL & Documentation | `README.md`, `docs/ARCHITECTURE.md`, `docs/PERMISSIONS.md`, `docs/DATA_MODEL.md`, `docs/DEPLOYMENT.md`, `docs/TESTING.md`, `docs/IMPLEMENTATION_REPORT.md` | COMPLETE |
