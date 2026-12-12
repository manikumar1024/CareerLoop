# CareerLoop

CareerLoop is a vocational training, credential verification, employment, and longitudinal career outcome intelligence platform built with Next.js 16 (App Router), TypeScript, Prisma, and PostgreSQL.

## Core Lifecycle

`Registration -> Enrollment -> Training Completion -> Verified Credential -> Job Application -> Confirmed Employment -> Follow-up -> Outcome Analytics -> Intervention`

## Portals & Roles

- **Trainee (`/trainee`)**: Profile, skills & training enrollment, credential wallet, job opportunities, longitudinal career journey, follow-ups, and privacy/consent settings.
- **Training Provider (`/provider`)**: Organization-scoped programs, cohorts/batches, trainee & trainer management, credential verification queue, and outcome reports.
- **Employer (`/employer`)**: Vacancy publishing, explicit recruitment pipeline (`APPLIED -> UNDER_REVIEW -> SHORTLISTED -> INTERVIEW -> OFFERED -> OFFER_ACCEPTED -> JOINED`), joining confirmation, and employment verification.
- **Government (`/admin`)**: Aggregate, jurisdiction-scoped outcome analytics, district intelligence, provider performance, and follow-up intervention tracking.
- **System Administrator (`/sysadmin`)**: Separated platform administration for account approvals, suspensions, organization verification, audit logs, and background job execution.

## Local Setup

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` (PostgreSQL), `NEXTAUTH_SECRET` (>= 32 random chars), `NEXTAUTH_URL`, and `FILE_STORAGE_DIR` (outside `public/`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client and apply migrations:
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```

## Verification Commands

- `npx prisma validate` — Validate Prisma schema
- `npm run typecheck` — Run TypeScript type check (`tsc --noEmit`)
- `npm run lint` — Run ESLint
- `npm test` — Run unit and domain regression tests against production modules
- `npm run test:db` — Run database integration checks (requires reachable `DATABASE_URL`)
- `npm run build` — Production build

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Permissions & RBAC](docs/PERMISSIONS.md)
- [Data Model & Migrations](docs/DATA_MODEL.md)
- [Deployment & Operations](docs/DEPLOYMENT.md)
- [Testing](docs/TESTING.md)
- [Implementation Tracker](docs/IMPLEMENTATION_TRACKER.md)
- [Implementation Report](docs/IMPLEMENTATION_REPORT.md)
