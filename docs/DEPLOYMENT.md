# CareerLoop Deployment & Operations Guide

## Prerequisites
- Node.js 20+
- PostgreSQL 15+ (or 16-alpine via `docker-compose.yml`)
- Persistent volume for `FILE_STORAGE_DIR` (outside `public/`)

## Required Environment Variables
See `.env.example`:
- `DATABASE_URL`: PostgreSQL connection string.
- `NEXTAUTH_SECRET`: Cryptographically random secret (>= 32 chars in production).
- `NEXTAUTH_URL`: Canonical public URL of the deployment.
- `FILE_STORAGE_DIR`: Private document storage path (e.g., `/app/storage`).
- `ENABLE_DEMO_AUTH`: Must remain `"false"` or unset in production.

## Migration & Startup
1. `npx prisma generate`
2. Apply migrations to PostgreSQL:
   - Fresh database: `npx prisma migrate deploy` applies the baseline migration followed by the data-preserving hardening migration.
   - Existing database with no Prisma migration history: back up the database, run the migration SQL after review, then record migrations only by a controlled Prisma baseline process.
3. `npm run build`
4. `npm start`

## Health Checks
- Liveness: `GET /api/health`
- Readiness (validates env + PostgreSQL `SELECT 1`): `GET /api/ready`

## Backup & Restoration
- **Database**: `pg_dump "$DATABASE_URL" > backup-$(date +%F).sql` and restore via `psql "$DATABASE_URL" < backup-YYYY-MM-DD.sql`.
- **Private Storage**: Back up `FILE_STORAGE_DIR` alongside the database snapshot so credential and resume `fileStorageKey` references remain consistent.
