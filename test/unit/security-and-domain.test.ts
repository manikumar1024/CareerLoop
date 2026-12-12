import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

// Set safe baseline env vars before importing modules
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://user:pass@localhost:5432/careerloop";
process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || "test-secret-with-more-than-32-characters-0001";

import { getEnv, resetEnvCacheForTesting } from "../../src/lib/env";
import { checkRateLimit } from "../../src/lib/rate-limit";
import { generateSecureToken, hashToken, timingSafeEqualStrings } from "../../src/lib/crypto";
import { normalizeRole, hasOrganizationAccess, type AuthContext } from "../../src/lib/authz";
import { validateMagicBytes, sanitizeFileName, resolveSafeStoragePath } from "../../src/lib/storage";
import { canTransitionCredentialStatus } from "../../src/services/credential.service";
import { canTransitionApplication } from "../../src/services/recruitment.service";
import {
  computeCohortMetrics,
  computeMatchedWageGrowth,
  computeNonPlacementDistribution,
} from "../../src/lib/analytics";
import { analyzeSkillGap } from "../../src/lib/ai-service";
import { getSafeRedirectUrl } from "../../src/lib/auth";

test("Env validation rejects weak secret in production", () => {
  const envMap = process.env as Record<string, string | undefined>;
  const prevNodeEnv = envMap.NODE_ENV;
  const prevSecret = envMap.NEXTAUTH_SECRET;
  const prevUrl = envMap.NEXTAUTH_URL;
  try {
    resetEnvCacheForTesting();
    envMap.NODE_ENV = "production";
    envMap.NEXTAUTH_SECRET = "careerloop-secure-jwt-key-production";
    envMap.NEXTAUTH_URL = "https://careerloop.example.com";
    assert.throws(() => getEnv(), /NEXTAUTH_SECRET/);
  } finally {
    if (prevNodeEnv === undefined) delete envMap.NODE_ENV;
    else envMap.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete envMap.NEXTAUTH_SECRET;
    else envMap.NEXTAUTH_SECRET = prevSecret;
    if (prevUrl === undefined) delete envMap.NEXTAUTH_URL;
    else envMap.NEXTAUTH_URL = prevUrl;
    resetEnvCacheForTesting();
  }
});

test("Env validation requires PostgreSQL and rejects placeholder database URLs", () => {
  const envMap = process.env as Record<string, string | undefined>;
  const prevNodeEnv = envMap.NODE_ENV;
  const prevDatabaseUrl = envMap.DATABASE_URL;
  const prevSecret = envMap.NEXTAUTH_SECRET;
  const prevUrl = envMap.NEXTAUTH_URL;
  try {
    resetEnvCacheForTesting();
    envMap.NODE_ENV = "production";
    envMap.NEXTAUTH_SECRET = "production-secret-with-more-than-32-characters";
    envMap.NEXTAUTH_URL = "https://careerloop.example.com";
    envMap.DATABASE_URL = "postgresql://careerloop:change-me@localhost:5432/careerloop";
    assert.throws(() => getEnv(), /placeholder/);

    resetEnvCacheForTesting();
    envMap.DATABASE_URL = "file:./dev.db";
    assert.throws(() => getEnv(), /PostgreSQL/);
  } finally {
    if (prevNodeEnv === undefined) delete envMap.NODE_ENV;
    else envMap.NODE_ENV = prevNodeEnv;
    if (prevDatabaseUrl === undefined) delete envMap.DATABASE_URL;
    else envMap.DATABASE_URL = prevDatabaseUrl;
    if (prevSecret === undefined) delete envMap.NEXTAUTH_SECRET;
    else envMap.NEXTAUTH_SECRET = prevSecret;
    if (prevUrl === undefined) delete envMap.NEXTAUTH_URL;
    else envMap.NEXTAUTH_URL = prevUrl;
    resetEnvCacheForTesting();
  }
});

test("Env validation rejects FILE_STORAGE_DIR inside public/", () => {
  const prevDir = process.env.FILE_STORAGE_DIR;
  try {
    resetEnvCacheForTesting();
    process.env.FILE_STORAGE_DIR = path.join(process.cwd(), "public", "uploads");
    assert.throws(() => getEnv(), /outside the public/);
  } finally {
    if (prevDir === undefined) delete process.env.FILE_STORAGE_DIR;
    else process.env.FILE_STORAGE_DIR = prevDir;
    resetEnvCacheForTesting();
  }
});

test("Rate limiter enforces limit and returns retryAfterSeconds", () => {
  const key = `test-rl-${Date.now()}`;
  const r1 = checkRateLimit(key, { limit: 2, windowMs: 60_000 });
  const r2 = checkRateLimit(key, { limit: 2, windowMs: 60_000 });
  const r3 = checkRateLimit(key, { limit: 2, windowMs: 60_000 });
  assert.equal(r1.allowed, true);
  assert.equal(r2.allowed, true);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSeconds >= 1);
});

test("Crypto tokens hash deterministically and compare timing-safely", () => {
  const token = generateSecureToken(32);
  assert.equal(token.length, 64);
  const h1 = hashToken(token);
  const h2 = hashToken(token);
  assert.equal(h1, h2);
  assert.equal(timingSafeEqualStrings(h1, h2), true);
  assert.equal(timingSafeEqualStrings(h1, "wrong"), false);
});

test("Authorization prevents cross-organization access", () => {
  assert.equal(normalizeRole("STUDENT"), "TRAINEE");
  assert.equal(normalizeRole("SYSTEM_ADMIN"), "SYSTEM_ADMIN");

  const providerCtx: AuthContext = {
    userId: "u1",
    email: "p1@example.org",
    name: "Provider 1",
    role: "TRAINING_PROVIDER",
    status: "ACTIVE",
    adminApproved: true,
    emailVerified: new Date(),
    consentGiven: true,
    traineeProfileId: null,
    providerProfileId: "prov-A",
    employerProfileId: null,
    memberships: [
      {
        organizationType: "TRAINING_PROVIDER",
        organizationId: "prov-B",
        staffRole: "TRAINER",
        status: "ACTIVE",
      },
    ],
  };

  assert.equal(hasOrganizationAccess(providerCtx, "TRAINING_PROVIDER", "prov-A"), true);
  assert.equal(hasOrganizationAccess(providerCtx, "TRAINING_PROVIDER", "prov-B", ["TRAINER"]), true);
  assert.equal(hasOrganizationAccess(providerCtx, "TRAINING_PROVIDER", "prov-B", ["OWNER"]), false);
  assert.equal(hasOrganizationAccess(providerCtx, "TRAINING_PROVIDER", "prov-OTHER"), false);
});

test("Private storage blocks path traversal and validates magic bytes", () => {
  assert.throws(() => resolveSafeStoragePath("../etc/passwd"), /path traversal/);
  assert.equal(sanitizeFileName("../../evil<script>.pdf"), "evil_script_.pdf");

  const validPdf = Buffer.from("%PDF-1.7\n...");
  const spoofedPdf = Buffer.from("<html><script>alert(1)</script></html>");
  assert.equal(validateMagicBytes(validPdf, ".pdf"), true);
  assert.equal(validateMagicBytes(spoofedPdf, ".pdf"), false);
});

test("Credential state machine enforces valid transitions only", () => {
  assert.equal(canTransitionCredentialStatus("DRAFT", "PENDING_VERIFICATION"), true);
  assert.equal(canTransitionCredentialStatus("DRAFT", "VERIFIED"), false);
  assert.equal(canTransitionCredentialStatus("PENDING_VERIFICATION", "VERIFIED"), true);
  assert.equal(canTransitionCredentialStatus("PENDING_VERIFICATION", "REJECTED"), true);
  assert.equal(canTransitionCredentialStatus("REJECTED", "PENDING_VERIFICATION"), true);
  assert.equal(canTransitionCredentialStatus("VERIFIED", "REVOKED"), true);
  assert.equal(canTransitionCredentialStatus("REVOKED", "VERIFIED"), false);
});

test("Recruitment state machine separates offer acceptance from confirmed joining", () => {
  assert.equal(canTransitionApplication("APPLIED", "UNDER_REVIEW", "EMPLOYER"), true);
  assert.equal(canTransitionApplication("APPLIED", "JOINED", "EMPLOYER"), false);
  assert.equal(canTransitionApplication("OFFERED", "OFFER_ACCEPTED", "TRAINEE"), true);
  assert.equal(canTransitionApplication("OFFERED", "JOINED", "EMPLOYER"), false);
  assert.equal(canTransitionApplication("OFFER_ACCEPTED", "JOINED", "EMPLOYER"), true);
  assert.equal(canTransitionApplication("APPLIED", "WITHDRAWN", "TRAINEE"), true);
  assert.equal(canTransitionApplication("APPLIED", "WITHDRAWN", "EMPLOYER"), false);
});

test("Analytics computes person-based rates <= 100%, negative wage growth, and missing follow-up response rates", () => {
  const metrics = computeCohortMetrics([
    {
      id: "t1",
      district: "Pune",
      hasVerifiedCredential: true,
      hasVerifiedEmployment: true,
      hasAnyCurrentEmployment: true,
      hasActiveSelfEmployment: true, // Same trainee has multiple positive outcomes
      hasActiveApprenticeship: true,
      initialSalary: 20000,
      latestMatchedSalary: 18000, // -10% wage change
      skillRelevanceScores: [4],
      followUps: [
        { milestoneDays: 90, isCompleted: true, isEmployed: true },
        { milestoneDays: 180, isCompleted: false, isEmployed: null }, // Missing response
      ],
    },
    {
      id: "t2",
      district: "Pune",
      hasVerifiedCredential: false,
      hasVerifiedEmployment: false,
      hasAnyCurrentEmployment: false,
      hasActiveSelfEmployment: false,
      hasActiveApprenticeship: false,
      initialSalary: null,
      latestMatchedSalary: null,
      skillRelevanceScores: [],
      followUps: [
        { milestoneDays: 90, isCompleted: true, isEmployed: false },
      ],
    },
  ]);

  assert.equal(metrics.totalTrainees, 2);
  assert.equal(metrics.distinctPositiveOutcomeTrainees, 1);
  assert.equal(metrics.overallEmploymentRate, 50); // Never > 100%
  assert.equal(metrics.totalCertified, 1);
  assert.equal(metrics.avgWageGrowthPercent, -10); // Negative wage progression preserved
  assert.equal(metrics.retention90Days, 50);
  assert.equal(metrics.responseRate90Days, 100);
  assert.equal(metrics.responseRate180Days, 0);
});

test("Matched wage growth handles empty and negative cohorts", () => {
  const empty = computeMatchedWageGrowth([]);
  assert.equal(empty.sampleSize, 0);
  assert.equal(empty.avgWageGrowthPercent, 0);

  const neg = computeMatchedWageGrowth([
    { initialSalary: 25000, latestSalary: 20000 },
  ]);
  assert.equal(neg.avgWageGrowthPercent, -20);
});

test("Future follow-ups do not reduce due response rates", () => {
  const future = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000);
  const metrics = computeCohortMetrics([
    {
      id: "future-t1",
      district: "Pune",
      hasVerifiedCredential: false,
      hasVerifiedEmployment: false,
      hasAnyCurrentEmployment: false,
      hasActiveSelfEmployment: false,
      hasActiveApprenticeship: false,
      initialSalary: null,
      latestMatchedSalary: null,
      skillRelevanceScores: [],
      followUps: [
        {
          milestoneDays: 365,
          isCompleted: false,
          isEmployed: null,
          scheduledDate: future,
        },
      ],
    },
  ]);

  assert.equal(metrics.responseRate365Days, 0);
});

test("Non-placement distribution deduplicates repeated trainee observations", () => {
  const dist = computeNonPlacementDistribution([
    { traineeId: "t1", reason: "SKILL_GAP" },
    { traineeId: "t1", reason: "SKILL_GAP" },
    { traineeId: "t2", reason: "LACK_OF_LOCAL_JOBS" },
  ]);
  assert.equal(dist.length, 2);
  assert.equal(dist[0].count, 1);
  assert.equal(dist[0].percentage, 50);
});

test("OAuth redirect validation blocks open redirects and allows same-origin paths", () => {
  const base = "https://careerloop.example.com";
  assert.equal(getSafeRedirectUrl("/dashboard", base), "https://careerloop.example.com/dashboard");
  assert.equal(getSafeRedirectUrl("https://careerloop.example.com/trainee", base), "https://careerloop.example.com/trainee");
  assert.equal(getSafeRedirectUrl("https://evil.example.com/phish", base), base);
  assert.equal(getSafeRedirectUrl("//evil.example.com/phish", base), base);
});

test("AI skill gap falls back deterministically when GEMINI_API_KEY is absent", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    const res = await analyzeSkillGap({
      targetRole: "Full Stack Web Developer",
      traineeSkills: [{ name: "JavaScript", proficiency: "INTERMEDIATE" }],
    });
    assert.equal(res.targetRole, "Full Stack Web Developer");
    assert.ok(res.matchedSkills.includes("JavaScript"));
    assert.ok(res.missingCriticalSkills.length > 0);
    assert.ok(res.recommendedLearningPath.length >= 1);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

test("AI occupation mapping: Data Analyst maps correctly and not to Full Stack Developer", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    const res = await analyzeSkillGap({
      targetRole: "Data Analyst",
      traineeSkills: [{ name: "Python", proficiency: "INTERMEDIATE" }, { name: "SQL", proficiency: "INTERMEDIATE" }],
    });
    // Must map to "Data Analyst", not "Full Stack Web Developer"
    assert.equal(res.targetRole, "Data Analyst");
    // Data Analyst core includes Python, SQL — both should match
    assert.ok(res.matchedSkills.includes("Python"), "Python should match for Data Analyst");
    assert.ok(res.matchedSkills.includes("SQL"), "SQL should match for Data Analyst");
    // React is NOT a Data Analyst requirement — should not appear in missing
    assert.ok(!res.missingCriticalSkills.includes("React"), "React must not be in Data Analyst missing skills");
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

test("AI skill matching: Java does not match JavaScript", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    const res = await analyzeSkillGap({
      targetRole: "Full Stack Web Developer",
      // trainee lists "Java" — must NOT match "JavaScript" core requirement
      traineeSkills: [{ name: "Java", proficiency: "INTERMEDIATE" }],
    });
    assert.ok(!res.matchedSkills.includes("JavaScript"),
      "Java must not match JavaScript core requirement");
    assert.ok(res.missingCriticalSkills.includes("JavaScript"),
      "JavaScript should be in missing skills when only Java is listed");
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

test("AI skill matching: empty skill list matches nothing", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    const res = await analyzeSkillGap({
      targetRole: "Data Analyst",
      traineeSkills: [],
    });
    assert.equal(res.matchedSkills.length, 0, "Empty skills must match nothing");
    assert.ok(res.missingCriticalSkills.length > 0, "All core skills must be missing");
    assert.equal(res.matchedScore, 0, "Match score must be 0 with no skills");
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

test("AI occupation mapping: unsupported occupation returns no-match without substituting unrelated role", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    const res = await analyzeSkillGap({
      targetRole: "Quantum Computing Researcher",
      traineeSkills: [{ name: "Python", proficiency: "ADVANCED" }],
    });
    // Must not silently return Full Stack Developer requirements
    assert.ok(res.targetRole !== "Full Stack Web Developer",
      "Unsupported role must not substitute Full Stack Developer");
    // Must not recommend React or Node.js skills to a quantum researcher
    assert.ok(!res.missingCriticalSkills.includes("React"),
      "React must not be in missing skills for unsupported occupation");
    // Should explicitly communicate the limitation
    assert.ok(res.explainableRationale.length > 0, "Must provide explanation");
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

test("AI skill matching: SQL and PostgreSQL are distinct competencies", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    // Trainee has PostgreSQL but not SQL — these are separate skills
    const resWithPostgres = await analyzeSkillGap({
      targetRole: "Data Analyst",
      traineeSkills: [{ name: "PostgreSQL", proficiency: "INTERMEDIATE" }],
    });
    // Data Analyst requires "SQL" — PostgreSQL is an elective, not a SQL substitute
    assert.ok(resWithPostgres.missingCriticalSkills.includes("SQL"),
      "SQL should be missing even when PostgreSQL is listed (they are distinct competencies)");
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

test("AI legacy taxonomy: 'Data Analyst & BI Specialist' maps to canonical Data Analyst", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    resetEnvCacheForTesting();
    // The old taxonomy used "Data Analyst & BI Specialist" — must now map to DATA_ANALYST
    const res = await analyzeSkillGap({
      targetRole: "Data Analyst & BI Specialist",
      traineeSkills: [{ name: "SQL", proficiency: "INTERMEDIATE" }],
    });
    assert.equal(res.targetRole, "Data Analyst",
      "Legacy 'Data Analyst & BI Specialist' must map to canonical 'Data Analyst'");
    // Should NOT be treated as unsupported
    assert.ok(!res.explainableRationale.includes("not yet in CareerLoop"),
      "Legacy label should resolve, not be reported as unsupported");
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    resetEnvCacheForTesting();
  }
});

