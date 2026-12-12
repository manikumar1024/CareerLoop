"use client";

import React, { Suspense, useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Lock,
  Mail,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MailCheck,
  RefreshCw,
} from "lucide-react";

interface RoleLoginFormProps {
  role: "TRAINEE" | "TRAINING_PROVIDER" | "EMPLOYER" | "GOVERNMENT_ADMIN" | "SYSTEM_ADMIN";
  title: string;
  subtitle: string;
  destinationUrl: string;
  badgeLabel: string;
}

function GoogleLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "An account with this email already exists. Please sign in with your email and password first.",
  OAuthEmailNotVerified:
    "Your Google account email is not verified. Please verify it with Google or register with email.",
  OAuthEmailMissing:
    "Google did not share an email address. Please try another account or use email sign-in.",
  AccountSuspended:
    "This account has been suspended. Please contact CareerLoop support.",
  OAuthCallback:
    "Google sign-in was cancelled or could not be completed. Please try again.",
  AccessDenied:
    "Access was denied during Google sign-in. Please try again.",
};

function RoleLoginFormInner({
  role,
  title,
  subtitle,
  destinationUrl,
  badgeLabel,
}: RoleLoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const canSelfRegister =
    role === "TRAINEE" || role === "TRAINING_PROVIDER" || role === "EMPLOYER";

  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [verificationPendingEmail, setVerificationPendingEmail] = useState<string | null>(null);
  const [showResendForUnverified, setShowResendForUnverified] = useState(false);
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const errParam = searchParams.get("error");
    if (errParam) {
      setError(
        OAUTH_ERROR_MESSAGES[errParam] ||
          "Sign-in could not be completed. Please try again."
      );
    }
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/config")
      .then((res) => res.json())
      .then((data) => {
        if (active) setGoogleEnabled(Boolean(data.googleEnabled));
      })
      .catch(() => {
        if (active) setGoogleEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const clearFeedback = () => {
    setError(null);
    setInfo(null);
    setShowResendForUnverified(false);
  };

  const handleGoogleSignIn = async () => {
    if (googleLoading || loading) return;
    if (googleEnabled === false) {
      setError(
        "Google Sign-In is not configured on this server yet. Please continue with your email and password."
      );
      return;
    }
    clearFeedback();
    setGoogleLoading(true);
    try {
      await signIn("google", { callbackUrl: "/dashboard" });
    } catch {
      setError("Could not start Google sign-in. Please try again.");
      setGoogleLoading(false);
    }
  };

  const handleResendVerification = async (targetEmail?: string) => {
    const address = (targetEmail || email).trim();
    if (!address || resending) return;
    setResending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: address }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to resend verification email.");
      } else {
        setInfo(
          data.message ||
            "A new verification link has been sent to your email address."
        );
      }
    } catch {
      setError("Network error while resending verification email.");
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || googleLoading) return;
    clearFeedback();
    setLoading(true);

    try {
      if (mode === "register") {
        if (!canSelfRegister) {
          setError("This account type cannot be registered publicly.");
          setLoading(false);
          return;
        }

        const regRes = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            email,
            password,
            role,
            organizationName: organizationName || undefined,
          }),
        });
        const regData = await regRes.json();

        if (!regRes.ok) {
          setError(regData.error || "Registration failed. Please try again.");
          if (regData.code === "UNVERIFIED_ACCOUNT_EXISTS") {
            setShowResendForUnverified(true);
          }
          setLoading(false);
          return;
        }

        // Do not auto-sign-in unverified password accounts.
        setVerificationPendingEmail(email.trim());
        setInfo(
          regData.message ||
            "Your account has been created. Please verify your email address before signing in."
        );
        setLoading(false);
        return;
      }

      const res = await signIn("credentials", {
        redirect: false,
        email,
        password,
        expectedRole: role,
      });

      if (res?.error) {
        if (res.error === "EMAIL_NOT_VERIFIED") {
          setError("Please verify your email address before signing in.");
          setShowResendForUnverified(true);
        } else {
          setError(res.error);
        }
        setLoading(false);
        return;
      }

      router.push(destinationUrl || "/dashboard");
      router.refresh();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again."
      );
      setLoading(false);
    }
  };

  if (verificationPendingEmail) {
    return (
      <div className="w-full max-w-md">
        <div className="bg-white rounded-3xl p-8 border border-border shadow-card text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-800 flex items-center justify-center mx-auto">
            <MailCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display font-bold text-2xl text-charcoal-800">
              Check your email
            </h1>
            <p className="text-xs text-muted leading-relaxed">
              We sent a verification link to{" "}
              <span className="font-semibold text-charcoal-800">
                {verificationPendingEmail}
              </span>
              . Click the link to activate your account, then sign in.
            </p>
          </div>

          {info && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs"
            >
              {info}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs"
            >
              {error}
            </div>
          )}

          <div className="space-y-2.5 pt-2">
            <button
              type="button"
              disabled={resending}
              onClick={() => handleResendVerification(verificationPendingEmail)}
              className="w-full py-2.5 rounded-xl border border-border bg-white hover:bg-sage-50 text-charcoal-800 font-semibold text-xs transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {resending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Resend verification email</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setVerificationPendingEmail(null);
                setMode("signin");
                clearFeedback();
              }}
              className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs transition"
            >
              Return to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md space-y-6">
      <div className="text-center space-y-2">
        <span className="inline-flex items-center px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-semibold tracking-wide border border-emerald-200">
          {badgeLabel}
        </span>
        <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-charcoal-800 tracking-tight">
          {mode === "signin" ? title : `Create your ${badgeLabel} account`}
        </h1>
        <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
          {mode === "signin"
            ? subtitle
            : "Get started quickly with Google or register using your email address."}
        </p>
      </div>

      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-border shadow-card space-y-5">
        {/* Prominent Continue with Google */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={googleLoading || loading}
          className="w-full py-2.5 px-4 rounded-xl border border-border bg-white hover:bg-sage-50 text-charcoal-800 font-semibold text-xs transition flex items-center justify-center gap-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-700 disabled:opacity-60"
        >
          {googleLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-muted" />
          ) : (
            <GoogleLogo />
          )}
          <span>
            {googleLoading ? "Connecting to Google..." : "Continue with Google"}
          </span>
        </button>

        <div className="relative flex items-center" role="separator">
          <div className="flex-grow border-t border-border/70" />
          <span className="mx-3 text-[11px] text-muted shrink-0">
            or continue with email
          </span>
          <div className="flex-grow border-t border-border/70" />
        </div>

        {canSelfRegister && (
          <div className="grid grid-cols-2 p-1 bg-sage-50 rounded-xl border border-sage-200 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                clearFeedback();
              }}
              className={`py-2 rounded-lg transition focus:outline-none focus:ring-2 focus:ring-emerald-700 ${
                mode === "signin"
                  ? "bg-white text-charcoal-800 shadow-xs"
                  : "text-muted hover:text-charcoal-700"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                clearFeedback();
              }}
              className={`py-2 rounded-lg transition focus:outline-none focus:ring-2 focus:ring-emerald-700 ${
                mode === "register"
                  ? "bg-white text-charcoal-800 shadow-xs"
                  : "text-muted hover:text-charcoal-700"
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs space-y-2"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{error}</span>
            </div>
            {showResendForUnverified && (
              <button
                type="button"
                disabled={resending}
                onClick={() => handleResendVerification()}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-900 underline hover:no-underline disabled:opacity-50"
              >
                {resending && <Loader2 className="w-3 h-3 animate-spin" />}
                Resend verification email
              </button>
            )}
          </div>
        )}

        {info && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-snug">{info}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <>
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-charcoal-700 mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Rajesh Kumar"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700 bg-white"
                />
              </div>
              {(role === "TRAINING_PROVIDER" || role === "EMPLOYER") && (
                <div>
                  <label
                    htmlFor="auth-org"
                    className="block text-xs font-semibold text-charcoal-700 mb-1.5"
                  >
                    {role === "EMPLOYER" ? "Company Name" : "Institution Name"}
                  </label>
                  <input
                    id="auth-org"
                    type="text"
                    required
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    placeholder={
                      role === "EMPLOYER"
                        ? "e.g. Acme Manufacturing Pvt Ltd"
                        : "e.g. Pune Skill Excellence Institute"
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700 bg-white"
                  />
                </div>
              )}
            </>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-semibold text-charcoal-700 mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700 bg-white"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="auth-password"
                className="block text-xs font-semibold text-charcoal-700"
              >
                Password
              </label>
              {mode === "signin" && (
                <Link
                  href="/forgot-password"
                  className="text-[11px] font-medium text-emerald-700 hover:underline"
                >
                  Forgot password?
                </Link>
              )}
            </div>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                minLength={8}
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:border-emerald-700 bg-white"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted hover:text-charcoal-700 focus:outline-none"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {mode === "register" && (
              <p className="text-[10px] text-muted mt-1">
                At least 8 characters, including a letter and a number.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || googleLoading}
            className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-semibold text-xs tracking-wide transition shadow-sm flex items-center justify-center gap-2 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{mode === "signin" ? "Signing in..." : "Creating account..."}</span>
              </>
            ) : (
              <>
                <span>{mode === "signin" ? "Sign In" : "Create Account"}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </form>

        <p className="text-[11px] text-muted text-center pt-1">
          By continuing, you agree to CareerLoop&apos;s{" "}
          <Link href="/privacy" className="text-emerald-700 hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

export default function RoleLoginForm(props: RoleLoginFormProps) {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-md bg-white rounded-3xl p-8 border border-border shadow-card text-center text-xs text-muted">
          Loading sign-in...
        </div>
      }
    >
      <RoleLoginFormInner {...props} />
    </Suspense>
  );
}
