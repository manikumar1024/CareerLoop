import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const userData = await prisma.user.findUnique({
    where: { id: ctx.userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      emailVerified: true,
      consentGiven: true,
      consentTimestamp: true,
      createdAt: true,
      consentRecords: true,
      traineeProfile: {
        include: {
          skills: { include: { skill: true } },
          enrollments: { include: { program: { select: { title: true, code: true } } } },
          credentials: {
            select: {
              id: true,
              title: true,
              issuingAuthority: true,
              certificateNumber: true,
              status: true,
              issueDate: true,
              verifiedAt: true,
            },
          },
          employmentRecords: true,
          compensationHistory: true,
          selfEmployments: true,
          apprenticeships: true,
          followUps: true,
          applications: { include: { job: { select: { title: true } } } },
        },
      },
      employerProfile: true,
      providerProfile: true,
    },
  });

  await logAuditAction({
    userId: ctx.userId,
    role: ctx.role,
    action: "ACCOUNT_DATA_EXPORTED",
    targetEntity: "User",
    targetEntityId: ctx.userId,
  });

  return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), user: userData }, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="careerloop-data-export-${ctx.userId}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
