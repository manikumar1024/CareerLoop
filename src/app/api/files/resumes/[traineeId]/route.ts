import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleEmployerIds } from "@/lib/authz";
import { readPrivateFile, sanitizeFileName } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ traineeId: string }> }
) {
  const { traineeId } = await params;
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const trainee = await prisma.traineeProfile.findUnique({
    where: { id: traineeId },
    select: {
      id: true,
      userId: true,
      resumeUrl: true,
      resumeFileName: true,
      user: { select: { consentGiven: true } },
    },
  });

  if (!trainee || !trainee.resumeUrl) {
    return NextResponse.json({ error: "Resume not found" }, { status: 404 });
  }

  const isOwner = trainee.userId === ctx.userId;
  const isSysAdmin = ctx.role === "SYSTEM_ADMIN";

  let isAuthorizedEmployer = false;
  if (ctx.role === "EMPLOYER" && ctx.adminApproved && trainee.user.consentGiven) {
    const employerIds = getAccessibleEmployerIds(ctx);
    if (employerIds.length > 0) {
      const appCount = await prisma.application.count({
        where: {
          traineeId: trainee.id,
          job: { employerId: { in: employerIds } },
        },
      });
      isAuthorizedEmployer = appCount > 0;
    }
  }

  if (!isOwner && !isSysAdmin && !isAuthorizedEmployer) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const buffer = await readPrivateFile(trainee.resumeUrl);
    const safeName = sanitizeFileName(trainee.resumeFileName || "resume.pdf");
    const contentType = safeName.endsWith(".txt") ? "text/plain; charset=utf-8" : "application/pdf";
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Stored resume unavailable" }, { status: 404 });
  }
}
