import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAuth({ roles: ["SYSTEM_ADMIN"], requireApproved: true });
  if (!auth.ok) return auth.response;

  const [
    users,
    providers,
    employers,
    auditLogs,
    pendingJobs,
    failedJobs,
    disputedCredentials,
  ] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        adminApproved: true,
        emailVerified: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.trainingProviderProfile.findMany({
      select: {
        id: true,
        institutionName: true,
        accreditationNumber: true,
        district: true,
        state: true,
        isVerified: true,
        userId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.employerProfile.findMany({
      select: {
        id: true,
        companyName: true,
        industry: true,
        district: true,
        state: true,
        isVerified: true,
        userId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        userId: true,
        role: true,
        action: true,
        targetEntity: true,
        targetEntityId: true,
        createdAt: true,
      },
    }),
    prisma.jobQueue.count({ where: { status: "PENDING" } }),
    prisma.jobQueue.count({ where: { status: "FAILED" } }),
    prisma.credential.findMany({
      where: { status: { in: ["REJECTED", "REVOKED"] } },
      select: {
        id: true,
        title: true,
        certificateNumber: true,
        status: true,
        rejectionReason: true,
        revocationReason: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 25,
    }),
  ]);

  return NextResponse.json({
    users,
    providers,
    employers,
    auditLogs,
    disputedCredentials,
    systemHealth: {
      pendingJobs,
      failedJobs,
      timestamp: new Date().toISOString(),
    },
  });
}
