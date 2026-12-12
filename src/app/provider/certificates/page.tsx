import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { requireAuth, getAccessibleProviderIds } from "@/lib/authz";
import { Award, CheckCircle2, Clock, XCircle, FileText, ArrowRight } from "lucide-react";

export const revalidate = 0;

export default async function ProviderCertificatesQueuePage() {
  const auth = await requireAuth({
    roles: ["TRAINING_PROVIDER"],
    requireApproved: true,
  });
  if (!auth.ok) {
    redirect("/signin");
  }

  const providerIds = getAccessibleProviderIds(auth.ctx);

  const allCerts = await prisma.credential.findMany({
    where: { providerId: { in: providerIds } },
    include: {
      trainee: {
        select: {
          traineeId: true,
          user: { select: { id: true, name: true, email: true } },
        },
      },
      reviewer: { select: { name: true } },
    },
    orderBy: [{ submittedAt: "desc" }, { createdAt: "desc" }],
    take: 50,
  });

  const pendingCerts = allCerts.filter((c) => c.status === "PENDING_VERIFICATION");
  const verifiedCount = allCerts.filter((c) => c.status === "VERIFIED").length;
  const rejectedCount = allCerts.filter((c) => c.status === "REJECTED").length;

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold uppercase tracking-wider mb-2">
            <Award className="w-3.5 h-3.5" /> Provider Portal
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold font-serif text-stone-900 tracking-tight">
            Credential Verification Queue
          </h1>
          <p className="text-stone-500 text-sm mt-1">
            Review and verify credentials submitted to your organization.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm">
          <p className="text-xs text-amber-600 font-medium flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> Pending Review
          </p>
          <p className="text-2xl font-bold text-amber-800 mt-1">{pendingCerts.length}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm">
          <p className="text-xs text-emerald-600 font-medium flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> Verified
          </p>
          <p className="text-2xl font-bold text-emerald-800 mt-1">{verifiedCount}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm">
          <p className="text-xs text-red-600 font-medium flex items-center gap-1">
            <XCircle className="w-3.5 h-3.5" /> Rejected
          </p>
          <p className="text-2xl font-bold text-red-800 mt-1">{rejectedCount}</p>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-stone-200 shadow-sm">
          <p className="text-xs text-stone-400 font-medium">Total Processed</p>
          <p className="text-2xl font-bold text-stone-800 mt-1">{allCerts.length}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-200">
          <h2 className="font-semibold text-stone-800 text-sm">
            Submitted Credentials ({allCerts.length})
          </h2>
        </div>

        {allCerts.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            No credentials submitted to your organization yet.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {allCerts.map((cert) => (
              <div key={cert.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-emerald-700" />
                    <span className="font-semibold text-sm text-stone-900">{cert.title}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 font-mono">
                      {cert.certificateNumber}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold">
                      {cert.status}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500">
                    Trainee: {cert.trainee.user.name || cert.trainee.user.email} ({cert.trainee.traineeId})
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {cert.fileStorageKey && (
                    <a
                      href={`/api/files/credentials/${cert.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-emerald-700 hover:underline"
                    >
                      View Document
                    </a>
                  )}
                  <Link
                    href={`/provider/certificates/${cert.id}`}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900"
                  >
                    <span>Review</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
