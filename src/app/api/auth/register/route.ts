import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { generateSecureToken, hashToken } from "@/lib/crypto";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { logAuditAction } from "@/lib/audit";
import { generateTraineeId } from "@/lib/utils";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().email("Please enter a valid email address").max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128)
    .regex(/[A-Za-z]/, "Password must contain at least one letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
  role: z.enum(["TRAINEE", "TRAINING_PROVIDER", "EMPLOYER"]).default("TRAINEE"),
  district: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  organizationName: z.string().trim().min(2).max(150).optional(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`register:${ip}`, { limit: 10, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid registration input" },
        { status: 400 }
      );
    }

    const { name, password, role, district, state, organizationName } = parsed.data;
    const email = parsed.data.email.toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerified: true },
    });

    if (existing) {
      if (!existing.emailVerified) {
        return NextResponse.json(
          {
            error:
              "An account with this email already exists and is awaiting verification.",
            code: "UNVERIFIED_ACCOUNT_EXISTS",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in instead." },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const isTrainee = role === "TRAINEE";
    // Trainees are auto-approved; privileged organization roles require admin approval
    const adminApproved = isTrainee;

    const verificationToken = generateSecureToken(32);
    const tokenHash = hashToken(verificationToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const createdUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          passwordHash,
          emailVerified: null,
          role,
          status: "ACTIVE",
          adminApproved,
          consentGiven: true,
          consentTimestamp: new Date(),
        },
      });

      if (role === "TRAINEE") {
        await tx.traineeProfile.create({
          data: {
            userId: user.id,
            traineeId: generateTraineeId(),
            district: district || "National",
            state: state || "National",
            currentStatus: "TRAINING",
          },
        });
      } else if (role === "EMPLOYER") {
        await tx.employerProfile.create({
          data: {
            userId: user.id,
            companyName: organizationName || `${name}'s Organization`,
            industry: "General",
            district: district || "National",
            state: state || "National",
            contactEmail: email,
            isVerified: false,
          },
        });
      } else if (role === "TRAINING_PROVIDER") {
        await tx.trainingProviderProfile.create({
          data: {
            userId: user.id,
            institutionName: organizationName || `${name} Training Center`,
            district: district || "National",
            state: state || "National",
            contactEmail: email,
            isVerified: false,
          },
        });
      }

      await tx.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      return user;
    });

    const env = getEnv();
    const baseUrl = env.NEXTAUTH_URL || "http://localhost:3000";
    const verifyUrl = `${baseUrl}/verify-email?token=${verificationToken}`;

    const emailResult = await sendEmail({
      to: email,
      subject: "Verify your CareerLoop email address",
      text: `Welcome to CareerLoop, ${name}!\n\nPlease verify your email address by visiting:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    });

    if (!emailResult.delivered) {
      // Registration succeeded but email not delivered — log for ops review
      console.error("Verification email not delivered to new user:", emailResult.error);
    }

    await logAuditAction({
      userId: createdUser.id,
      role,
      action: "USER_REGISTERED",
      targetEntity: "User",
      targetEntityId: createdUser.id,
      metadata: { role, adminApproved },
      ipAddress: ip,
    });

    return NextResponse.json(
      {
        success: true,
        userId: createdUser.id,
        role,
        adminApproved,
        requiresEmailVerification: true,
        requiresApproval: !adminApproved,
        message: adminApproved
          ? "Account created! Check your inbox for a verification link before signing in."
          : "Account created! Verify your email address and await administrator approval before signing in.",
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Registration error:", err);
    return NextResponse.json({ error: "Registration failed" }, { status: 500 });
  }
}
