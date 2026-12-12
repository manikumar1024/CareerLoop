# CareerLoop Permissions & Authorization Model

## Canonical Roles
- `TRAINEE`: Individual learner/job-seeker. Auto-approved upon registration; manages own profile, skills, enrollments, credentials, applications, employment records, and follow-ups.
- `TRAINING_PROVIDER`: Training institution owner or staff (`OrganizationMembership` with `OWNER`, `ADMIN`, `TRAINER`, `REVIEWER`). Requires administrative approval (`adminApproved: true`). Scoped strictly to their own organization's programs, batches, enrollments, and submitted credentials.
- `EMPLOYER`: Hiring organization owner or staff (`OrganizationMembership` with `OWNER`, `ADMIN`, `RECRUITER`). Requires administrative approval. Scoped strictly to their own vacancies, applications, and verified employment records.
- `GOVERNMENT_ADMIN`: Public-sector outcome monitoring role. Requires administrative approval. Views aggregate/de-identified regional analytics, provider performance, and manages interventions. Cannot perform system administration actions.
- `SYSTEM_ADMIN`: Platform operations role. Separated from `GOVERNMENT_ADMIN`. Manages user approvals, account suspension/restoration, organization verification, role assignments, audit logs, and background jobs at `/sysadmin`.

## Enforcement Rules
Every protected API route and Server Action enforces:
1. Authenticated session (`getServerSession` + DB lookup via `requireAuth()`).
2. `User.status === "ACTIVE"` and `sessionVersion` match.
3. Role check (`options.roles`).
4. Administrative approval (`adminApproved === true`) for privileged roles.
5. Organization scope (`hasOrganizationAccess`) and/or resource ownership (`traineeId`, `userId`).
6. Consent checks (`consentGiven`) before sharing trainee resumes with employers.
