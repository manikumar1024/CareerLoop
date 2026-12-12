import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { deletePrivateFile } from "@/lib/storage";
import { transitionCredentialStatus } from "@/services/credential.service";

const patchSchema = z.object({
  action: z.enum(["SUBMIT", "RESUBMIT"]),
  notes: z.string().trim().max(500).optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const existing = await prisma.credential.findUnique({
    where: { id },
    select: { id: true, traineeId: true },
  });

  if (!existing || existing.traineeId !== ctx.traineeProfileId) {
    return NextResponse.json({ error: "Credential not found" }, { status: 404 });
  }

  try {
    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const updated = await transitionCredentialStatus({
      credentialId: existing.id,
      toStatus: "PENDING_VERIFICATION",
      actorUserId: ctx.userId,
      actorRole: ctx.role,
      notes: parsed.data.notes || "Submitted for verification by trainee",
    });

    return NextResponse.json({ success: true, credential: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Transition failed" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const existing = await prisma.credential.findUnique({
    where: { id },
    select: { id: true, traineeId: true, status: true, fileStorageKey: true },
  });

  if (!existing || existing.traineeId !== ctx.traineeProfileId) {
    return NextResponse.json({ error: "Credential not found" }, { status: 404 });
  }

  if (existing.status === "VERIFIED") {
    return NextResponse.json(
      { error: "Verified credentials cannot be deleted." },
      { status: 403 }
    );
  }

  await prisma.credential.delete({ where: { id: existing.id } });
  if (existing.fileStorageKey) {
    await deletePrivateFile(existing.fileStorageKey);
  }

  return NextResponse.json({ success: true });
}
