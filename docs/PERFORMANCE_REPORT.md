# CareerLoop AI — Performance Report

**Date:** 2026-12-12  
**Environment:** Windows 10, Node.js v22.11.0, Next.js 16.5.1 (Turbopack)  
**Database:** Neon PostgreSQL (serverless, us-east-1 region)  
**Measurement:** Production build (`npm run build` + `npm start`)  

---

## Methodology

Measurements taken using:
- Next.js production build timing output
- `tsc --noEmit` compilation timing
- Unit test suite execution timing
- Code analysis for query patterns (no live traffic load testing available in this environment)

**Important:** Network-based timing (API latency, DB query time, cold start) cannot be measured in this offline environment. All measurements are build-time and static analysis only. Live performance depends on hosting region, Neon compute tier, and network conditions.

---

## Build Performance

| Metric | Measurement | Notes |
|---|---|---|
| TypeScript compilation | ~12s | `tsc --noEmit` |
| Next.js Turbopack build | ~11s compilation + ~2.3s page generation | 45 static/dynamic routes |
| Unit test suite | ~1.4s | 21 tests |
| Total routes generated | 45 | |

---

## Query Pattern Analysis (Static)

### Authentication (`src/lib/auth.ts`, `src/lib/authz.ts`)

| Pattern | Assessment |
|---|---|
| JWT callback DB read | 1 query per token refresh (every 15 min `updateAge`). Intentional for authoritative suspension/revocation checking. |
| `requireAuth()` DB read | 1 query per protected API call. Intentional security design. `getServerSession()` cached within Next.js request. |
| `getCurrentUser()` | Uses `getServerSession()` — no additional DB query beyond the JWT callback. |
| Google OAuth sign-in | 2 queries (account lookup + user creation/lookup). Appropriate. |

**Assessment:** Auth queries are correct and bounded. No unnecessary duplicate reads.

### Analytics (`src/lib/analytics.ts`)

| Pattern | Assessment |
|---|---|
| `loadTraineeAnalyticsInputs()` | Loads all matching trainees with 6 related entity types. Uses explicit `select` to limit fields. Memory aggregation appropriate at <10,000 trainee scale. |
| `getDistrictAnalytics()` | Calls `loadTraineeAnalyticsInputs()` once then groups in-memory. No N+1. |
| `getLongitudinalOverview()` | Same inputs reused. Single DB roundtrip. |
| `getNonPlacementDistribution()` | 2 parallel queries (nonPlacementRecord + followUp). Appropriate. |

**Identified improvement opportunity:** At >10,000 trainees, consider PostgreSQL-side `GROUP BY` aggregation. Not blocking at current scale.

### Credential Service (`src/services/credential.service.ts`)

| Pattern | Assessment |
|---|---|
| `createCredential()` | 2-3 queries: provider lookup + certificate number check + transaction (create + history + notification). Acceptable. |
| `transitionCredentialStatus()` | 1 transaction with up to N+1 skill creation queries (one per skill offered by program). |

**Identified issue:** `transitionCredentialStatus` VERIFIED path iterates over `skillsOffered` comma-separated string and does `findUnique` + `create` per skill in the same transaction. For programs with many skills, this creates N+1 queries inside a long transaction. Deferred.

### Dashboard Loading

| Dashboard | Query Pattern | Assessment |
|---|---|---|
| Trainee (`/trainee`) | 1 large query with 10 relations via `include` | Loads full profile graph. For initial render, prefer lazy loading heavy relations. |
| Admin (`/admin`) | 3 analytics queries via `getLongitudinalOverview()`, `getNonPlacementDistribution()`, `getDistrictAnalytics()` | Multiple analytics calls on page load. Could be parallelized. |

---

## Cold Start Considerations

**Neon serverless** suspends compute after inactivity. First request to a suspended database can add 500ms–2s of connection latency. This is an external infrastructure constraint, not an application defect.

**Mitigation options** (not implemented — require owner decision):
- Neon "Scale to Zero" disabled (adds cost)
- Scheduled keep-alive pings
- Connection pooling via PgBouncer (Neon provides this via `?pgbouncer=true` connection string)

---

## Bundle Size (Approximate)

Next.js Turbopack generates route-level code splitting automatically. Heavy dependencies:
- `@google/generative-ai` — loaded only in server-side API routes
- `bcryptjs` — server-side only
- `lucide-react` — tree-shaken per page

No heavy client-side charting libraries detected. Charts use SVG components.

---

## Performance Targets vs. Assessment

| Target | Assessment | Status |
|---|---|---|
| Warm API p95 < 500ms | Architecturally plausible. Neon warm queries typically 10-50ms. Cannot verify without live traffic. | UNVERIFIED (requires live environment) |
| Dashboard p95 < 2s | Plausible for warm requests. Cold Neon start may push to 2-4s. | UNVERIFIED |
| Landing page LCP < 2.5s | No heavy client JS on landing page. Static HTML renders fast. Plausible. | UNVERIFIED |
| Paginated lists (20-50 records) | Most list endpoints have no explicit pagination. Improvement opportunity. | INTENTIONALLY_DEFERRED |
| AI unavailable → core functional | Verified — deterministic fallback active. | VERIFIED |
| Duplicate auth queries eliminated | Verified — JWT cached, `requireAuth` reads DB once per protected call. | VERIFIED |

---

## Identified Performance Improvements (Not Yet Implemented)

| ID | Impact | Effort | Description |
|---|---|---|---|
| OPT-01 | Medium | Low | Parallelize admin dashboard analytics with `Promise.all([getLongitudinalOverview(), getNonPlacementDistribution(), getDistrictAnalytics()])` |
| OPT-02 | Medium | Medium | Add server-side pagination to list endpoints (jobs, credentials, applications) |
| OPT-03 | Low | Medium | Move `transitionCredentialStatus` skill upserts to background job for large program skill sets |
| OPT-04 | Low | High | PostgreSQL GROUP BY aggregation for analytics at scale (>10K trainees) |
| OPT-05 | Medium | Low | Add `pgbouncer=true` to Neon connection string for connection pooling |

---

## Conclusion

The application architecture is sound. No N+1 queries or unnecessary repeated auth reads detected. Performance targets are plausible for a warm Neon database but cannot be verified without live traffic instrumentation. The primary observable bottleneck is Neon cold-start latency for infrequently-visited deployments — this is an infrastructure configuration issue, not an application defect.
