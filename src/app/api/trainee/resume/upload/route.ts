import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { savePrivateFile, deletePrivateFile } from "@/lib/storage";
import { ResumeParserService } from "@/lib/resume-parser";
import { logAuditAction } from "@/lib/audit";
import { getClientIp } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const auth = await requireAuth({ roles: ["TRAINEE"], requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  if (!ctx.traineeProfileId) {
    return NextResponse.json({ error: "Trainee profile not found." }, { status: 404 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No resume file provided." }, { status: 400 });
    }

    const existing = await prisma.traineeProfile.findUnique({
      where: { id: ctx.traineeProfileId },
      select: { resumeUrl: true },
    });

    const saved = await savePrivateFile(file, "resumes", 5 * 1024 * 1024);
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const parser = ResumeParserService.getInstance();
    const extractedData = await parser.parse(buffer, saved.fileName, saved.mimeType);

    await prisma.traineeProfile.update({
      where: { id: ctx.traineeProfileId },
      data: {
        resumeUrl: saved.storageKey,
        resumeFileName: saved.fileName,
        resumeUploadedAt: new Date(),
        resumeParsedData: JSON.stringify(extractedData),
      },
    });

    if (existing?.resumeUrl && existing.resumeUrl !== saved.storageKey) {
      await deletePrivateFile(existing.resumeUrl);
    }

    await logAuditAction({
      userId: ctx.userId,
      role: ctx.role,
      action: "UPLOADED_RESUME",
      targetEntity: "TraineeProfile",
      targetEntityId: ctx.traineeProfileId,
      metadata: { fileName: saved.fileName, fileSize: saved.size },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({
      success: true,
      fileName: saved.fileName,
      downloadUrl: `/api/files/resumes/${ctx.traineeProfileId}`,
      extractedData,
      message: "Resume uploaded and parsed successfully.",
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to process resume upload.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
