"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, AlertCircle } from "lucide-react";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Verifying your email address...");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("Missing verification token.");
      return;
    }
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          setStatus("error");
          setMessage(data.error || "Verification failed.");
        } else {
          setStatus("success");
          setMessage(data.message || "Email verified successfully.");
        }
      })
      .catch(() => {
        setStatus("error");
        setMessage("Network error while verifying email.");
      });
  }, [token]);

  return (
    <div className="w-full max-w-md bg-white rounded-3xl p-8 border border-border shadow-card text-center space-y-4">
      {status === "success" && <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto" />}
      {status === "error" && <AlertCircle className="w-10 h-10 text-red-600 mx-auto" />}
      <h1 className="font-display font-bold text-xl text-charcoal-800">
        Email Verification
      </h1>
      <p className="text-xs text-muted">{message}</p>
      <Link
        href="/signin"
        className="inline-block px-6 py-2.5 rounded-xl bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 transition"
      >
        Continue to Sign In
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Suspense fallback={<div className="text-xs text-muted">Verifying...</div>}>
        <VerifyEmailInner />
      </Suspense>
    </div>
  );
}
