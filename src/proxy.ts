import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const PORTAL_ROLE_MAP: Array<{ prefix: string; role: string }> = [
  { prefix: "/trainee", role: "TRAINEE" },
  { prefix: "/provider", role: "TRAINING_PROVIDER" },
  { prefix: "/employer", role: "EMPLOYER" },
  { prefix: "/admin", role: "GOVERNMENT_ADMIN" },
  { prefix: "/sysadmin", role: "SYSTEM_ADMIN" },
];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const matchedPortal = PORTAL_ROLE_MAP.find((p) => pathname.startsWith(p.prefix));
  const isProtectedGeneral =
    pathname.startsWith("/dashboard") || pathname.startsWith("/onboarding");

  if (!matchedPortal && !isProtectedGeneral) {
    return NextResponse.next();
  }

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  if (!token || token.revoked || !token.id) {
    const signInUrl = new URL("/signin", req.url);
    signInUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(signInUrl);
  }

  if (matchedPortal && token.role !== matchedPortal.role) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/trainee/:path*",
    "/provider/:path*",
    "/employer/:path*",
    "/admin/:path*",
    "/sysadmin/:path*",
    "/dashboard/:path*",
    "/onboarding/:path*",
  ],
};
