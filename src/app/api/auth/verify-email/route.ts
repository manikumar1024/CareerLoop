import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { hashToken } from "@/lib/crypto";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { logAuditAction } from "@/lib/audit";

const verifySchema = z.object({
  token: z.string().min(16, "Invalid verification token"),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`verify-email:${ip}`, { limit: 20, windowMs: 15 * 60 * 1000 });
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    const body = await req.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification token" }, { status: 400 });
    }

    const tokenHash = hashToken(parsed.data.token);
    const record = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      return NextResponse.json(
        { error: "Verification token is invalid or has expired." },
        { status: 400 }
      );
    }

    await prisma.$transaction([
      prisma.emailVerificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      prisma.user.update({
        where: { id: record.userId },
        data: { emailVerified: new Date() },
      }),
    ]);

    await logAuditAction({
      userId: record.userId,
      action: "EMAIL_VERIFIED",
      targetEntity: "User",
      targetEntityId: record.userId,
      ipAddress: ip,
    });

    return NextResponse.json({ success: true, message: "Email verified successfully." });
  } catch (err) {
    console.error("Verify email error:", err);
    return NextResponse.json({ error: "Failed to verify email" }, { status: 500 });
  }
}
