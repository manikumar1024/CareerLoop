import React from "react";
import Link from "next/link";
import { Clock } from "lucide-react";

export default function PendingApprovalPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-md bg-white rounded-3xl p-8 border border-border shadow-card text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center mx-auto">
          <Clock className="w-6 h-6" />
        </div>
        <h1 className="font-display font-bold text-2xl text-charcoal-800">
          Account Pending Approval
        </h1>
        <p className="text-xs text-muted leading-relaxed">
          Your organization account has been created and is waiting for verification and approval by a CareerLoop administrator. You will gain full portal access once approved.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-block px-6 py-2.5 rounded-xl bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 transition"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
