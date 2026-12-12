import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { generateSecureToken, hashToken } from "@/lib/crypto";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { logAuditAction } from "@/lib/audit";

const resendSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`resend-verify:${ip}`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many verification email requests. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parsed = resendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Valid email is required." },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, emailVerified: true, status: true },
    });

    if (user && user.status === "ACTIVE" && !user.emailVerified) {
      const token = generateSecureToken(32);
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      await prisma.$transaction([
        // Invalidate previous unused tokens for this user
        prisma.emailVerificationToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        }),
        prisma.emailVerificationToken.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt,
          },
        }),
      ]);

      const env = getEnv();
      const baseUrl = env.NEXTAUTH_URL || "http://localhost:3000";
      const verifyUrl = `${baseUrl}/verify-email?token=${token}`;

      const emailResult = await sendEmail({
        to: user.email,
        subject: "Verify your CareerLoop email address",
        text: `Hello ${user.name || "there"},\n\nPlease verify your CareerLoop email address by visiting:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
      });

      if (!emailResult.delivered) {
        console.error("Resend verification email not delivered:", emailResult.error);
      }

      await logAuditAction({
        userId: user.id,
        action: "VERIFICATION_EMAIL_RESENT",
        targetEntity: "User",
        targetEntityId: user.id,
        ipAddress: ip,
      });
    }

    // Generic message prevents account enumeration
    return NextResponse.json({
      success: true,
      message:
        "If an unverified account exists for that email, a new verification link has been sent.",
    });
  } catch (err) {
    console.error("Resend verification error:", err);
    return NextResponse.json(
      { error: "Unable to send verification email right now." },
      { status: 500 }
    );
  }
}
