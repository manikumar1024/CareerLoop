import { NextAuthOptions, getServerSession } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { getEnv } from "@/lib/env";
import { normalizeRole } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";
import { logEvent } from "@/lib/logger";

const env = getEnv();

export const isGoogleOAuthConfigured = Boolean(
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
);

export type UserRole =
  | "TRAINEE"
  | "TRAINING_PROVIDER"
  | "EMPLOYER"
  | "GOVERNMENT_ADMIN"
  | "SYSTEM_ADMIN";

export function getSafeRedirectUrl(url: string, baseUrl: string): string {
  if (url.startsWith("/") && !url.startsWith("//")) {
    return `${baseUrl}${url}`;
  }
  try {
    const parsed = new URL(url);
    if (parsed.origin === baseUrl) {
      return parsed.toString();
    }
  } catch {
    // Fall through to baseUrl
  }
  return baseUrl;
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: 24 * 60 * 60, // 24 hours; DB-backed refresh validates active status & sessionVersion
    updateAge: 15 * 60,
  },
  cookies: {
    sessionToken: {
      name:
        env.NODE_ENV === "production"
          ? "__Secure-next-auth.session-token"
          : "next-auth.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: env.NODE_ENV === "production",
      },
    },
  },
  pages: {
    signIn: "/signin",
    newUser: "/onboarding",
    error: "/signin",
  },
  providers: [
    ...(isGoogleOAuthConfigured
      ? [
          GoogleProvider({
            clientId: env.GOOGLE_CLIENT_ID!,
            clientSecret: env.GOOGLE_CLIENT_SECRET!,
            checks: ["pkce", "state"],
            allowDangerousEmailAccountLinking: false,
            authorization: {
              params: {
                prompt: "select_account",
                scope: "openid email profile",
              },
            },
          }),
        ]
      : []),
    CredentialsProvider({
      name: "CareerLoop Account",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "you@example.com" },
        password: { label: "Password", type: "password" },
        expectedRole: { label: "Expected Role", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error("Please enter both your email address and password.");
        }

        const email = credentials.email.toLowerCase().trim();
        const password = credentials.password;

        const user = await prisma.user.findUnique({
          where: { email },
          select: {
            id: true,
            email: true,
            name: true,
            image: true,
            passwordHash: true,
            role: true,
            status: true,
            adminApproved: true,
            sessionVersion: true,
            emailVerified: true,
          },
        });

        if (!user || !user.passwordHash) {
          logEvent("warn", "AUTH_INVALID_CREDENTIALS", {
            emailDomain: email.split("@")[1],
          });
          throw new Error("Invalid email address or password.");
        }

        const isValid = await bcrypt.compare(password, user.passwordHash);
        if (!isValid) {
          logEvent("warn", "AUTH_INVALID_PASSWORD", { userId: user.id });
          throw new Error("Invalid email address or password.");
        }

        if (user.status !== "ACTIVE") {
          logEvent("warn", "AUTH_SUSPENDED_LOGIN_ATTEMPT", {
            userId: user.id,
            status: user.status,
          });
          throw new Error("This account has been suspended or deactivated.");
        }

        // Email verification is optional for ordinary TRAINEE accounts.
        // Privileged roles (TRAINING_PROVIDER, EMPLOYER, GOVERNMENT_ADMIN, SYSTEM_ADMIN)
        // require verified identity before accessing restricted institutional workflows.
        const isPrivilegedRole = !["TRAINEE"].includes(user.role);
        if (isPrivilegedRole && !user.emailVerified) {
          throw new Error("EMAIL_NOT_VERIFIED");
        }

        const canonicalRole = normalizeRole(user.role);
        if (!canonicalRole) {
          throw new Error("Account role is invalid. Please contact support.");
        }

        if (credentials.expectedRole) {
          const expected = normalizeRole(credentials.expectedRole);
          if (!expected || expected !== canonicalRole) {
            throw new Error(
              `This account is registered under a different portal (${canonicalRole.replace(/_/g, " ").toLowerCase()}). Please sign in through the matching portal.`
            );
          }
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          role: canonicalRole,
          adminApproved: user.adminApproved,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],
  callbacks: {
    async redirect({ url, baseUrl }) {
      return getSafeRedirectUrl(url, baseUrl);
    },
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        const googleProfile = profile as
          | { email_verified?: boolean; email?: string; name?: string; picture?: string }
          | undefined;

        const verifiedEmail = (googleProfile?.email || user.email || "").toLowerCase().trim();
        if (!verifiedEmail) {
          return "/signin?error=OAuthEmailMissing";
        }

        // Require server-validated Google email_verified claim
        if (googleProfile?.email_verified !== true) {
          logEvent("warn", "GOOGLE_OAUTH_UNVERIFIED_EMAIL", {
            emailDomain: verifiedEmail.split("@")[1],
          });
          return "/signin?error=OAuthEmailNotVerified";
        }

        // 1. Check for existing linked Google account by provider + providerAccountId
        const existingAccount = await prisma.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: "google",
              providerAccountId: account.providerAccountId,
            },
          },
          include: {
            user: {
              select: { id: true, status: true, role: true },
            },
          },
        });

        if (existingAccount) {
          if (existingAccount.user.status !== "ACTIVE") {
            logEvent("warn", "GOOGLE_OAUTH_SUSPENDED_USER", {
              userId: existingAccount.user.id,
            });
            return "/signin?error=AccountSuspended";
          }

          await logAuditAction({
            userId: existingAccount.user.id,
            role: existingAccount.user.role,
            action: "GOOGLE_OAUTH_SIGNIN",
            targetEntity: "User",
            targetEntityId: existingAccount.user.id,
          });
          return true;
        }

        // 2. No linked Account yet — check if a User with the same email already exists
        const existingUser = await prisma.user.findUnique({
          where: { email: verifiedEmail },
          select: { id: true, status: true },
        });

        if (existingUser) {
          // Never auto-link solely by matching email address (prevents account takeover)
          logEvent("warn", "GOOGLE_OAUTH_LINK_REQUIRED", {
            userId: existingUser.id,
          });
          return "/signin?error=OAuthAccountNotLinked";
        }

        // 3. First-time Google registration: create TRAINEE user with verified email & no dummy password
        const createdUser = await prisma.user.create({
          data: {
            email: verifiedEmail,
            name: googleProfile?.name || user.name || verifiedEmail.split("@")[0],
            image: googleProfile?.picture || user.image || null,
            passwordHash: null,
            emailVerified: new Date(),
            role: "TRAINEE",
            status: "ACTIVE",
            adminApproved: true,
            consentGiven: false,
            accounts: {
              create: {
                type: account.type,
                provider: account.provider,
                providerAccountId: account.providerAccountId,
                // Store only the providerAccountId link — do not persist access/refresh/identity tokens
                // that are not required for any supported CareerLoop functionality.
                access_token: null,
                refresh_token: null,
                expires_at: null,
                token_type: account.token_type,
                scope: "openid email profile",
                id_token: null,
              },
            },
          },
        });

        await logAuditAction({
          userId: createdUser.id,
          role: createdUser.role,
          action: "GOOGLE_OAUTH_REGISTERED",
          targetEntity: "User",
          targetEntityId: createdUser.id,
        });
      }

      return true;
    },
    async jwt({ token, user, account }) {
      // Map Google OAuth provider account to the canonical Prisma User.id (not Google's sub)
      if (account?.provider === "google" && account.providerAccountId) {
        const linked = await prisma.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: "google",
              providerAccountId: account.providerAccountId,
            },
          },
          select: { userId: true },
        });
        if (linked) {
          token.id = linked.userId;
        }
      } else if (user) {
        token.id = user.id;
      }

      // Always treat DB as authoritative for role, approval, status, and sessionVersion
      if (token.id) {
        const dbUser = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: {
            role: true,
            status: true,
            adminApproved: true,
            sessionVersion: true,
            traineeProfile: { select: { id: true } },
            providerProfile: { select: { id: true } },
            employerProfile: { select: { id: true } },
          },
        });

        if (
          !dbUser ||
          dbUser.status !== "ACTIVE" ||
          (typeof token.sessionVersion === "number" &&
            !user &&
            !account &&
            dbUser.sessionVersion !== token.sessionVersion)
        ) {
          return {
            ...token,
            revoked: true,
            role: "REVOKED",
            adminApproved: false,
          };
        }

        token.role = normalizeRole(dbUser.role) || "TRAINEE";
        token.adminApproved = dbUser.adminApproved;
        token.sessionVersion = dbUser.sessionVersion;
        token.hasProfile = Boolean(
          dbUser.traineeProfile ||
            dbUser.providerProfile ||
            dbUser.employerProfile ||
            token.role === "GOVERNMENT_ADMIN" ||
            token.role === "SYSTEM_ADMIN"
        );
        token.revoked = false;
      }

      return token;
    },
    async session({ session, token }) {
      if (token.revoked) {
        return {
          ...session,
          user: undefined,
          expires: new Date(0).toISOString(),
        };
      }

      if (session.user) {
        const u = session.user as Record<string, unknown>;
        u.id = token.id as string;
        u.role = token.role as UserRole;
        u.adminApproved = Boolean(token.adminApproved);
        u.sessionVersion = Number(token.sessionVersion ?? 1);
        u.hasProfile = Boolean(token.hasProfile);
      }
      return session;
    },
  },
  secret: env.NEXTAUTH_SECRET,
};

export async function getCurrentUser() {
  const session = await getServerSession(authOptions);
  const user = session?.user as
    | {
        id: string;
        email: string;
        name?: string;
        image?: string;
        role: UserRole;
        adminApproved: boolean;
        sessionVersion?: number;
        hasProfile?: boolean;
      }
    | undefined;
  if (!user?.id || (user.role as string) === "REVOKED") return null;
  return user;
}
