import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth, hasOrganizationAccess } from "@/lib/authz";
import { transitionCredentialStatus } from "@/services/credential.service";

const rejectSchema = z.object({
  reason: z.string().trim().min(3, "Rejection reason is required").max(500),
  notes: z.string().trim().max(500).optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = await requireAuth({ roles: ["TRAINING_PROVIDER"], requireApproved: true });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const credential = await prisma.credential.findUnique({
    where: { id },
    select: { id: true, providerId: true },
  });

  if (!credential) {
    return NextResponse.json({ error: "Credential not found" }, { status: 404 });
  }

  if (
    !credential.providerId ||
    !hasOrganizationAccess(ctx, "TRAINING_PROVIDER", credential.providerId, [
      "OWNER",
      "ADMIN",
      "REVIEWER",
      "TRAINER",
    ])
  ) {
    return NextResponse.json(
      { error: "Forbidden: credential belongs to another organization" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = rejectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Rejection reason is required" },
      { status: 400 }
    );
  }

  try {
    const updated = await transitionCredentialStatus({
      credentialId: credential.id,
      toStatus: "REJECTED",
      actorUserId: ctx.userId,
      actorRole: ctx.role,
      reason: parsed.data.reason,
      notes: parsed.data.notes,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Rejection failed" },
      { status: 400 }
    );
  }
}
