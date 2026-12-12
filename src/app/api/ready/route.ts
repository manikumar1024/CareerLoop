import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    getEnv();
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ready",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "not_ready",
        database: "unreachable",
        error: err instanceof Error ? err.message : "Readiness check failed",
      },
      { status: 503 }
    );
  }
}
