import path from "path";
import { z } from "zod";

const KNOWN_WEAK_SECRETS = new Set([
  "careerloop-secure-jwt-key-production",
  "careerloop-prod-super-secret-key-replace-in-env",
  "ci-secret-for-static-analysis",
  "changeme",
  "secret",
  "nextauth-secret",
]);

const KNOWN_PLACEHOLDER_DATABASE_URLS = [
  "postgresql://placeholder:",
  "postgresql://careerloop:change-me",
];

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  NEXTAUTH_SECRET: z.string().min(1, "NEXTAUTH_SECRET is required"),
  NEXTAUTH_URL: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  ADMIN_REGISTRATION_CODE: z.string().optional(),
  FILE_STORAGE_DIR: z.string().optional(),
  EMAIL_PROVIDER: z.enum(["console", "smtp", "resend"]).default("console"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().email().optional(),
  RESEND_API_KEY: z.string().optional(),
  ENABLE_DEMO_AUTH: z.enum(["true", "false"]).optional(),
});

export type AppEnv = z.infer<typeof envSchema> & {
  RESOLVED_FILE_STORAGE_DIR: string;
};

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;

  const parsed = envSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || undefined,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || undefined,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    ADMIN_REGISTRATION_CODE: process.env.ADMIN_REGISTRATION_CODE || undefined,
    FILE_STORAGE_DIR: process.env.FILE_STORAGE_DIR || undefined,
    EMAIL_PROVIDER: process.env.EMAIL_PROVIDER || "console",
    SMTP_HOST: process.env.SMTP_HOST || undefined,
    SMTP_PORT: process.env.SMTP_PORT || undefined,
    SMTP_USER: process.env.SMTP_USER || undefined,
    SMTP_PASS: process.env.SMTP_PASS || undefined,
    EMAIL_FROM: process.env.EMAIL_FROM || undefined,
    RESEND_API_KEY: process.env.RESEND_API_KEY || undefined,
    ENABLE_DEMO_AUTH: process.env.ENABLE_DEMO_AUTH || undefined,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === "production";
  const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

  if (isProd && !isBuildPhase) {
    if (
      data.NEXTAUTH_SECRET.length < 32 ||
      KNOWN_WEAK_SECRETS.has(data.NEXTAUTH_SECRET)
    ) {
      throw new Error(
        "NEXTAUTH_SECRET must be at least 32 characters and not a default/placeholder value in production."
      );
    }
    if (!data.NEXTAUTH_URL) {
      throw new Error("NEXTAUTH_URL is required in production.");
    }
    if (!/^postgres(ql)?:\/\//i.test(data.DATABASE_URL)) {
      throw new Error("DATABASE_URL must use PostgreSQL in production.");
    }
    if (
      KNOWN_PLACEHOLDER_DATABASE_URLS.some((placeholder) =>
        data.DATABASE_URL.toLowerCase().includes(placeholder)
      )
    ) {
      throw new Error("DATABASE_URL must not use a placeholder value in production.");
    }
    if (data.ENABLE_DEMO_AUTH === "true") {
      throw new Error("ENABLE_DEMO_AUTH must not be enabled in production.");
    }
  }

  const resolvedStorageDir = data.FILE_STORAGE_DIR
    ? path.resolve(data.FILE_STORAGE_DIR)
    : path.resolve(process.cwd(), "storage");

  // Ensure storage directory is never inside public/
  const publicDir = path.resolve(process.cwd(), "public");
  if (
    resolvedStorageDir === publicDir ||
    resolvedStorageDir.startsWith(publicDir + path.sep)
  ) {
    throw new Error("FILE_STORAGE_DIR must be outside the public/ directory.");
  }

  cachedEnv = {
    ...data,
    RESOLVED_FILE_STORAGE_DIR: resolvedStorageDir,
  };

  return cachedEnv;
}

export function resetEnvCacheForTesting() {
  cachedEnv = null;
}
