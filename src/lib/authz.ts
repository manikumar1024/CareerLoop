import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import prisma from "@/lib/prisma";
import { authOptions } from "@/lib/auth";

export type CanonicalRole =
  | "TRAINEE"
  | "TRAINING_PROVIDER"
  | "EMPLOYER"
  | "GOVERNMENT_ADMIN"
  | "SYSTEM_ADMIN";

export type StaffRole = "OWNER" | "ADMIN" | "TRAINER" | "REVIEWER" | "RECRUITER" | "STAFF";

export const ALL_CANONICAL_ROLES: CanonicalRole[] = [
  "TRAINEE",
  "TRAINING_PROVIDER",
  "EMPLOYER",
  "GOVERNMENT_ADMIN",
  "SYSTEM_ADMIN",
];

export const PRIVILEGED_ROLES: CanonicalRole[] = [
  "TRAINING_PROVIDER",
  "EMPLOYER",
  "GOVERNMENT_ADMIN",
  "SYSTEM_ADMIN",
];

export function normalizeRole(input?: string | null): CanonicalRole | null {
  if (!input) return null;
  const upper = input.toUpperCase().trim();
  if (upper === "STUDENT" || upper === "TRAINEE") return "TRAINEE";
  if (upper === "PROVIDER" || upper === "TRAINING_PROVIDER" || upper === "TRAINER") {
    return "TRAINING_PROVIDER";
  }
  if (upper === "EMPLOYER") return "EMPLOYER";
  if (upper === "GOVERNMENT" || upper === "GOVERNMENT_ADMIN") return "GOVERNMENT_ADMIN";
  if (upper === "SYSTEM_ADMIN" || upper === "SYSADMIN") return "SYSTEM_ADMIN";
  return null;
}

export interface AuthContext {
  userId: string;
  email: string;
  name: string | null;
  role: CanonicalRole;
  status: string;
  adminApproved: boolean;
  emailVerified: Date | null;
  consentGiven: boolean;
  traineeProfileId: string | null;
  providerProfileId: string | null;
  employerProfileId: string | null;
  memberships: Array<{
    organizationType: string;
    organizationId: string;
    staffRole: string;
    status: string;
  }>;
}

export type AuthResult =
  | { ok: true; ctx: AuthContext }
  | { ok: false; response: NextResponse };

export async function requireAuth(options?: {
  roles?: CanonicalRole[];
  requireApproved?: boolean;
  requireEmailVerified?: boolean;
}): Promise<AuthResult> {
  const session = await getServerSession(authOptions);
  const sessionUser = session?.user as
    | { id?: string; sessionVersion?: number }
    | undefined;

  if (!sessionUser?.id) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      adminApproved: true,
      emailVerified: true,
      consentGiven: true,
      sessionVersion: true,
      traineeProfile: { select: { id: true } },
      providerProfile: { select: { id: true, isVerified: true } },
      employerProfile: { select: { id: true, isVerified: true } },
      organizationMemberships: {
        where: { status: "ACTIVE" },
        select: {
          organizationType: true,
          organizationId: true,
          staffRole: true,
          status: true,
        },
      },
    },
  });

  if (!dbUser) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Account not found" }, { status: 401 }),
    };
  }

  if (dbUser.status !== "ACTIVE") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Account is suspended or inactive" },
        { status: 403 }
      ),
    };
  }

  if (
    typeof sessionUser.sessionVersion !== "number" ||
    sessionUser.sessionVersion !== dbUser.sessionVersion
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Session has been invalidated. Please sign in again." },
        { status: 401 }
      ),
    };
  }

  const role = normalizeRole(dbUser.role);
  if (!role) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid account role" }, { status: 403 }),
    };
  }

  if (options?.roles && !options.roles.includes(role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden: insufficient role permissions" },
        { status: 403 }
      ),
    };
  }

  const requireApproved = options?.requireApproved ?? PRIVILEGED_ROLES.includes(role);
  if (requireApproved && !dbUser.adminApproved) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Account is pending administrative approval" },
        { status: 403 }
      ),
    };
  }

  // Email verification is mandatory only for privileged institutional roles.
  // Ordinary TRAINEE accounts may use the platform without email verification,
  // but privileged roles must have verified identity.
  const isPrivilegedRole = PRIVILEGED_ROLES.includes(role);
  const requireEmailVerified =
    options?.requireEmailVerified ?? isPrivilegedRole;
  if (requireEmailVerified && !dbUser.emailVerified) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Email verification required for this account type" },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      userId: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role,
      status: dbUser.status,
      adminApproved: dbUser.adminApproved,
      emailVerified: dbUser.emailVerified,
      consentGiven: dbUser.consentGiven,
      traineeProfileId: dbUser.traineeProfile?.id ?? null,
      providerProfileId: dbUser.providerProfile?.id ?? null,
      employerProfileId: dbUser.employerProfile?.id ?? null,
      memberships: dbUser.organizationMemberships,
    },
  };
}

export function getAccessibleProviderIds(ctx: AuthContext): string[] {
  const ids = new Set<string>();
  if (ctx.providerProfileId) ids.add(ctx.providerProfileId);
  for (const m of ctx.memberships) {
    if (m.organizationType === "TRAINING_PROVIDER" && m.status === "ACTIVE") {
      ids.add(m.organizationId);
    }
  }
  return Array.from(ids);
}

export function getAccessibleEmployerIds(ctx: AuthContext): string[] {
  const ids = new Set<string>();
  if (ctx.employerProfileId) ids.add(ctx.employerProfileId);
  for (const m of ctx.memberships) {
    if (m.organizationType === "EMPLOYER" && m.status === "ACTIVE") {
      ids.add(m.organizationId);
    }
  }
  return Array.from(ids);
}

export function hasOrganizationAccess(
  ctx: AuthContext,
  organizationType: "TRAINING_PROVIDER" | "EMPLOYER",
  organizationId: string,
  allowedStaffRoles?: StaffRole[]
): boolean {
  if (ctx.role === "SYSTEM_ADMIN") return true;

  if (organizationType === "TRAINING_PROVIDER" && ctx.providerProfileId === organizationId) {
    return true;
  }
  if (organizationType === "EMPLOYER" && ctx.employerProfileId === organizationId) {
    return true;
  }

  const membership = ctx.memberships.find(
    (m) =>
      m.organizationType === organizationType &&
      m.organizationId === organizationId &&
      m.status === "ACTIVE"
  );
  if (!membership) return false;

  if (!allowedStaffRoles || allowedStaffRoles.length === 0) return true;
  return allowedStaffRoles.includes(membership.staffRole as StaffRole);
}
