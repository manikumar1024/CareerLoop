import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleProviderIds, hasOrganizationAccess } from "@/lib/authz";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const credential = await prisma.credential.findUnique({
    where: { id },
    include: {
      trainee: { select: { userId: true, user: { select: { name: true, email: true } } } },
      history: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!credential) {
    return NextResponse.json({ error: "Credential not found" }, { status: 404 });
  }

  const isOwner = credential.trainee.userId === ctx.userId;
  const isSysAdmin = ctx.role === "SYSTEM_ADMIN";
  const isAssignedProvider =
    ctx.role === "TRAINING_PROVIDER" &&
    credential.providerId !== null &&
    hasOrganizationAccess(
      ctx,
      "TRAINING_PROVIDER",
      credential.providerId,
      ["OWNER", "ADMIN", "TRAINER", "REVIEWER", "STAFF"]
    );

  if (!isOwner && !isSysAdmin && !isAssignedProvider) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({
    success: true,
    data: {
      ...credential,
      fileUrl: credential.fileStorageKey ? `/api/files/credentials/${credential.id}` : null,
    },
  });
}
