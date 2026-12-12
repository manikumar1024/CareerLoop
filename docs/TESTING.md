# CareerLoop Testing Guide

## Test Suites
1. **Unit & Domain Regression Tests (`npm test`)**:
   - Compiles `test/unit/security-and-domain.test.ts` against actual production modules in `src/lib/*` and `src/services/*` using `test/tsconfig.json`, then executes via `node --test`.
   - Covers: environment validation, rate limiting, token crypto, cross-organization RBAC, private storage path traversal & magic-byte validation, credential state machine, recruitment state machine, person-based analytics & negative wage growth, and AI deterministic fallback.
2. **Database Integration Tests (`npm run test:db`)**:
   - Executes `test/runner.js` against a live database configured via `DATABASE_URL`.

## Quality Gates
- `npx prisma validate`
- `npm run typecheck` (`tsc --noEmit`)
- `npm run lint` (`eslint .`)
- `npm test`
- `npm run build`
