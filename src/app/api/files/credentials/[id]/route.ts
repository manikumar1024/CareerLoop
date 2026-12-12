import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth, hasOrganizationAccess } from "@/lib/authz";
import { readPrivateFile, sanitizeFileName } from "@/lib/storage";

export const dynamic = "force-dynamic";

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
    select: {
      id: true,
      traineeId: true,
      providerId: true,
      fileStorageKey: true,
      fileName: true,
      fileMimeType: true,
      trainee: { select: { userId: true } },
    },
  });

  if (!credential || !credential.fileStorageKey) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const isOwner = credential.trainee.userId === ctx.userId;
  const isSysAdmin = ctx.role === "SYSTEM_ADMIN";
  const isAuthorizedProvider =
    credential.providerId !== null &&
    ctx.role === "TRAINING_PROVIDER" &&
    ctx.adminApproved &&
    hasOrganizationAccess(ctx, "TRAINING_PROVIDER", credential.providerId);

  if (!isOwner && !isSysAdmin && !isAuthorizedProvider) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    if (
      credential.fileStorageKey.startsWith("http://") ||
      credential.fileStorageKey.startsWith("https://")
    ) {
      return NextResponse.redirect(credential.fileStorageKey);
    }
    if (credential.fileStorageKey.startsWith("/")) {
      return NextResponse.redirect(credential.fileStorageKey);
    }
    const buffer = await readPrivateFile(credential.fileStorageKey);
    const safeName = sanitizeFileName(credential.fileName || "credential.pdf");
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": credential.fileMimeType || "application/pdf",
        "Content-Disposition": `inline; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Stored file unavailable" }, { status: 404 });
  }
}
