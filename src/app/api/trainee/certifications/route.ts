import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { savePrivateFile } from "@/lib/storage";
import { createCredential } from "@/services/credential.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ error: "Trainee profile not found" }, { status: 404 });
  }

  const [credentials, providers] = await Promise.all([
    prisma.credential.findMany({
      where: { traineeId: ctx.traineeProfileId },
      include: {
        program: {
          select: {
            id: true,
            title: true,
            code: true,
            provider: { select: { id: true, institutionName: true } },
          },
        },
        provider: { select: { id: true, institutionName: true } },
        history: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            notes: true,
            reason: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.trainingProviderProfile.findMany({
      where: { isVerified: true },
      select: {
        id: true,
        institutionName: true,
        accreditationNumber: true,
        programs: {
          where: { status: "ACTIVE" },
          select: { id: true, title: true, code: true },
        },
      },
      orderBy: { institutionName: "asc" },
    }),
  ]);

  return NextResponse.json({
    certifications: credentials.map((c) => ({
      ...c,
      verificationStatus: c.status,
      credentialUrl: c.fileStorageKey ? `/api/files/credentials/${c.id}` : null,
    })),
    providers,
  });
}

export async function POST(req: Request) {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ error: "Trainee profile not found" }, { status: 404 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const title = ((formData.get("title") as string) || "").trim();
    const courseName = ((formData.get("courseName") as string) || "").trim() || title;
    const issuingAuthority =
      ((formData.get("issuingAuthority") as string) || "").trim() || "External Issuer";
    const certificateNumber =
      ((formData.get("certificateNumber") as string) || "").trim() ||
      `CERT-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const externalCredentialId =
      ((formData.get("externalCredentialId") as string) || "").trim() || null;
    const issueDateStr = formData.get("issueDate") as string | null;
    const expiryDateStr = formData.get("expiryDate") as string | null;
    const rawProviderId = ((formData.get("providerId") as string) || "").trim();
    const rawProgramId = ((formData.get("programId") as string) || "").trim();
    const description = ((formData.get("description") as string) || "").trim() || null;
    const submitForVerification = formData.get("submitForVerification") === "true";

    if (!title) {
      return NextResponse.json(
        { error: "Credential title is required" },
        { status: 400 }
      );
    }

    const isExternalIssuer = !rawProviderId || rawProviderId === "EXTERNAL";
    const providerId = isExternalIssuer ? null : rawProviderId;
    const programId =
      !rawProgramId || rawProgramId === "custom" ? null : rawProgramId;

    let fileMeta: {
      storageKey: string;
      fileName: string;
      mimeType: string;
      size: number;
    } | null = null;

    if (file && file.size > 0) {
      fileMeta = await savePrivateFile(file, "credentials", 10 * 1024 * 1024);
    }

    const credential = await createCredential({
      traineeId: ctx.traineeProfileId,
      actorUserId: ctx.userId,
      title,
      courseName,
      issuingAuthority,
      isExternalIssuer,
      providerId,
      programId,
      certificateNumber,
      externalCredentialId,
      issueDate: issueDateStr ? new Date(issueDateStr) : new Date(),
      expiryDate: expiryDateStr ? new Date(expiryDateStr) : null,
      description,
      submitForVerification,
      fileStorageKey: fileMeta?.storageKey || null,
      fileName: fileMeta?.fileName || null,
      fileMimeType: fileMeta?.mimeType || null,
      fileSize: fileMeta?.size || null,
    });

    return NextResponse.json(
      {
        success: true,
        credential: {
          ...credential,
          verificationStatus: credential.status,
          credentialUrl: credential.fileStorageKey
            ? `/api/files/credentials/${credential.id}`
            : null,
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to create credential";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
