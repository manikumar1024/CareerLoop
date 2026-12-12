import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const url = new URL(req.url);
  const unreadOnly = url.searchParams.get("unreadOnly") === "true";

  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: {
        userId: ctx.userId,
        ...(unreadOnly ? { isRead: false } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.notification.count({
      where: { userId: ctx.userId, isRead: false },
    }),
  ]);

  return NextResponse.json({ notifications: items, unreadCount });
}

const patchSchema = z.object({
  id: z.string().optional(),
  markAllRead: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const body = await req.json().catch(() => ({}));
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const now = new Date();
  if (parsed.data.markAllRead) {
    await prisma.notification.updateMany({
      where: { userId: ctx.userId, isRead: false },
      data: { isRead: true, readAt: now },
    });
  } else if (parsed.data.id) {
    await prisma.notification.updateMany({
      where: { id: parsed.data.id, userId: ctx.userId },
      data: { isRead: true, readAt: now },
    });
  }

  return NextResponse.json({ success: true });
}
