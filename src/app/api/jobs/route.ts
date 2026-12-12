import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleEmployerIds } from "@/lib/authz";
import { logAuditAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAuth({ requireApproved: false });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim();
  const district = (url.searchParams.get("district") || "").trim();
  const industry = (url.searchParams.get("industry") || "").trim();
  const page = Math.max(1, Number(url.searchParams.get("page") || "1"));
  const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("pageSize") || "20")));

  const where: Record<string, unknown> = {};
  if (ctx.role === "EMPLOYER") {
    const employerIds = getAccessibleEmployerIds(ctx);
    where.employerId = { in: employerIds };
  } else {
    where.status = "OPEN";
  }

  if (district) {
    where.locationDistrict = { contains: district, mode: "insensitive" };
  }
  if (industry) {
    where.industry = { contains: industry, mode: "insensitive" };
  }
  if (q) {
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  const [jobs, total] = await Promise.all([
    prisma.job.findMany({
      where,
      include: {
        employer: { select: { id: true, companyName: true, isVerified: true } },
        skillRequirements: { include: { skill: { select: { id: true, name: true } } } },
        _count: { select: { applications: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.job.count({ where }),
  ]);

  return NextResponse.json({
    jobs,
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  });
}

const createJobSchema = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(5000),
  industry: z.string().trim().min(2).max(100),
  locationDistrict: z.string().trim().min(2).max(100),
  locationState: z.string().trim().min(2).max(100).default("National"),
  salaryMin: z.number().int().nonnegative().optional(),
  salaryMax: z.number().int().nonnegative().optional(),
  employmentType: z
    .enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERNSHIP", "FREELANCE"])
    .default("FULL_TIME"),
  experienceLevel: z.enum(["ENTRY", "MID", "SENIOR"]).default("ENTRY"),
  deadline: z.string().datetime().optional(),
});

export async function POST(req: Request) {
  const auth = await requireAuth({ roles: ["EMPLOYER"], requireApproved: true });
  if (!auth.ok) return auth.response;
  const { ctx } = auth;

  const employerIds = getAccessibleEmployerIds(ctx);
  if (employerIds.length === 0) {
    return NextResponse.json({ error: "Employer profile not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = createJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid job payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.salaryMin && data.salaryMax && data.salaryMin > data.salaryMax) {
    return NextResponse.json(
      { error: "Minimum salary cannot exceed maximum salary." },
      { status: 400 }
    );
  }

  const job = await prisma.job.create({
    data: {
      employerId: employerIds[0],
      title: data.title,
      description: data.description,
      industry: data.industry,
      locationDistrict: data.locationDistrict,
      locationState: data.locationState,
      salaryMin: data.salaryMin ?? null,
      salaryMax: data.salaryMax ?? null,
      employmentType: data.employmentType,
      experienceLevel: data.experienceLevel,
      deadline: data.deadline ? new Date(data.deadline) : null,
      status: "OPEN",
    },
  });

  await logAuditAction({
    userId: ctx.userId,
    role: ctx.role,
    action: "VACANCY_PUBLISHED",
    targetEntity: "Job",
    targetEntityId: job.id,
  });

  return NextResponse.json({ success: true, job }, { status: 201 });
}
