import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/authz";
import { processPendingJobs } from "@/services/job-runner.service";

export async function POST() {
  const auth = await requireAuth({ roles: ["SYSTEM_ADMIN"], requireApproved: true });
  if (!auth.ok) return auth.response;

  const result = await processPendingJobs(50);
  return NextResponse.json({ success: true, ...result });
}
