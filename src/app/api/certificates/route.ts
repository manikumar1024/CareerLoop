import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ error: "Trainee profile not found" }, { status: 404 });
  }

  const credentials = await prisma.credential.findMany({
    where: { traineeId: ctx.traineeProfileId },
    include: {
      reviewer: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    success: true,
    data: credentials.map((c) => ({
      ...c,
      fileUrl: c.fileStorageKey ? `/api/files/credentials/${c.id}` : null,
    })),
  });
}

export async function POST() {
  return NextResponse.json(
    {
      error: "Deprecated endpoint. Use /api/trainee/certifications to submit credentials.",
    },
    { status: 410 }
  );
}
