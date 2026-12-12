import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error: "Direct public uploads are disabled. Submit credentials via /api/trainee/certifications.",
    },
    { status: 410 }
  );
}
