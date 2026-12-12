import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { generateSecureToken, hashToken } from "@/lib/crypto";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { logAuditAction } from "@/lib/audit";

const forgotSchema = z.object({
  email: z.string().trim().email(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`forgot-pw:${ip}`, { limit: 5, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const body = await req.json();
    const parsed = forgotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid email is required" }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, status: true },
    });

    // Always return generic success to prevent account enumeration
    if (user && user.status === "ACTIVE") {
      const token = generateSecureToken(32);
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
        },
      });

      const env = getEnv();
      const baseUrl = env.NEXTAUTH_URL || "http://localhost:3000";
      const resetUrl = `${baseUrl}/reset-password?token=${token}`;

      const emailResult = await sendEmail({
        to: user.email,
        subject: "Reset your CareerLoop password",
        text: `Use this link within 1 hour to reset your CareerLoop password: ${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
      });

      if (!emailResult.delivered) {
        // Log but do not expose delivery failure — prevents account enumeration
        console.error("Password reset email not delivered:", emailResult.error);
      }

      await logAuditAction({
        userId: user.id,
        action: "PASSWORD_RESET_REQUESTED",
        targetEntity: "User",
        targetEntityId: user.id,
        ipAddress: ip,
      });
    }

    return NextResponse.json({
      success: true,
      message: "If an active account exists for that email, a password reset link has been sent.",
    });
  } catch (err) {
    console.error("Forgot password error:", err);
    return NextResponse.json({ error: "Failed to process request" }, { status: 500 });
  }
}
