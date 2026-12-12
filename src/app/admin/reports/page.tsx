import React from "react";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { getLongitudinalOverview, getNonPlacementDistribution } from "@/lib/analytics";
import { revalidatePath } from "next/cache";
import { formatDate } from "@/lib/utils";
import { logAuditAction } from "@/lib/audit";
import { FileSpreadsheet, Download, CheckCircle2, Clock } from "lucide-react";

export const revalidate = 0;

export default async function AdminReportsPage() {
  const auth = await requireAuth({ roles: ["GOVERNMENT_ADMIN"], requireApproved: true });
  if (!auth.ok) return null;

  const [metrics, nonPlacementReasons, interventions] = await Promise.all([
    getLongitudinalOverview(),
    getNonPlacementDistribution(),
    prisma.intervention.findMany({
      include: {
        trainee: { select: { traineeId: true, district: true, state: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  async function resolveInterventionAction(formData: FormData) {
    "use server";
    const sessionAuth = await requireAuth({
      roles: ["GOVERNMENT_ADMIN"],
      requireApproved: true,
    });
    if (!sessionAuth.ok) return;

    const id = String(formData.get("id") || "");
    const status = String(formData.get("status") || "RESOLVED");
    const resolutionNotes = String(formData.get("resolutionNotes") || "");

    if (!id) return;

    await prisma.intervention.update({
      where: { id },
      data: {
        status,
        resolutionNotes: resolutionNotes || null,
        resolvedAt: status === "RESOLVED" ? new Date() : null,
      },
    });

    await logAuditAction({
      userId: sessionAuth.ctx.userId,
      role: sessionAuth.ctx.role,
      action: `INTERVENTION_${status}`,
      targetEntity: "Intervention",
      targetEntityId: id,
    });

    revalidatePath("/admin/reports");
    revalidatePath("/admin");
  }

  return (
    <div className="space-y-8 max-w-6xl">
      <div className="pb-4 border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-charcoal-800 tracking-tight">
            Interventions & Outcome Reports
          </h1>
          <p className="text-xs text-muted mt-1">
            Track follow-up triggered interventions and export aggregate cohort data.
          </p>
        </div>
        <a
          href="/api/reports/export"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 transition"
        >
          <Download className="w-4 h-4" />
          Export CSV Report
        </a>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-border">
          <p className="text-xs text-muted">Active Cohort</p>
          <p className="text-2xl font-bold text-charcoal-800 mt-1">{metrics.totalTrainees}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-border">
          <p className="text-xs text-muted">Open Interventions</p>
          <p className="text-2xl font-bold text-charcoal-800 mt-1">
            {interventions.filter((i) => i.status === "OPEN" || i.status === "IN_PROGRESS").length}
          </p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-border">
          <p className="text-xs text-muted">Top Non-Placement Factor</p>
          <p className="text-sm font-bold text-charcoal-800 mt-2">
            {nonPlacementReasons[0]?.reason || "No barriers recorded"}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-border overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-emerald-800" />
          <h2 className="font-display font-bold text-base text-charcoal-800">
            Active & Resolved Interventions
          </h2>
        </div>

        {interventions.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted">
            No interventions recorded yet. Interventions are automatically created when follow-ups indicate placement difficulty.
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {interventions.map((item) => (
              <div key={item.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-charcoal-800">
                      {item.trainee.traineeId}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-sage-100 text-charcoal-700 font-semibold">
                      {item.priority}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold">
                      {item.status}
                    </span>
                  </div>
                  <p className="text-xs text-charcoal-800">{item.reason}</p>
                  <p className="text-[11px] text-muted">
                    District: {item.trainee.district} • Created {formatDate(item.createdAt)}
                  </p>
                </div>

                {item.status !== "RESOLVED" && (
                  <form action={resolveInterventionAction} className="flex items-center gap-2">
                    <input type="hidden" name="id" value={item.id} />
                    <input type="hidden" name="status" value="RESOLVED" />
                    <input
                      type="text"
                      name="resolutionNotes"
                      placeholder="Resolution notes"
                      className="px-3 py-1.5 rounded-lg border border-border text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Resolve
                    </button>
                  </form>
                )}
                {item.status === "RESOLVED" && (
                  <div className="inline-flex items-center gap-1 text-xs text-emerald-800 font-medium">
                    <Clock className="w-3.5 h-3.5" />
                    Resolved
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
