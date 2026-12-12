import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleProviderIds } from "@/lib/authz";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ roles: ["TRAINING_PROVIDER"], requireApproved: true });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const providerIds = getAccessibleProviderIds(ctx);
  if (providerIds.length === 0) {
    return NextResponse.json({ error: "Provider organization not found" }, { status: 404 });
  }

  const credentials = await prisma.credential.findMany({
    where: {
      providerId: { in: providerIds },
      status: { in: ["PENDING_VERIFICATION", "VERIFIED", "REJECTED"] },
    },
    include: {
      trainee: {
        select: {
          id: true,
          traineeId: true,
          district: true,
          user: { select: { name: true, email: true } },
        },
      },
      program: { select: { id: true, title: true, code: true } },
    },
    orderBy: [{ status: "asc" }, { submittedAt: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

  return NextResponse.json({
    success: true,
    data: credentials.map((c) => ({
      ...c,
      fileUrl: c.fileStorageKey ? `/api/files/credentials/${c.id}` : null,
    })),
  });
}
