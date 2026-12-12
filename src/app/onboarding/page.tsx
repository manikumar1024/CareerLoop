"use client";

import React, { useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  GraduationCap, Building2, Briefcase,
  ArrowRight, ArrowLeft, AlertCircle, CheckCircle2,
  MapPin, Sparkles, BookOpen,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────
type TraineeRole = "TRAINEE";
type OrgRole = "EMPLOYER" | "TRAINING_PROVIDER";
type Role = TraineeRole | OrgRole;

interface FormData {
  // Step 0 — Role
  role: Role;
  orgName: string;
  // Step 1 — Basic Profile (all roles)
  district: string;
  state: string;
  educationLevel: string;
  currentStatus: string;
  // Step 2 — Career Preferences (TRAINEE only)
  targetRole: string;
  targetIndustry: string;
  employmentType: string;
  workMode: string;
}

const EDUCATION_LEVELS = [
  "10th Grade", "12th Grade", "Diploma", "ITI Certificate",
  "Bachelor's Degree", "Master's Degree", "PhD", "Other",
];

const CURRENT_STATUSES = [
  "Student", "Recent Graduate", "Job Seeker", "Working Professional",
  "Career Changer", "Returning to Work",
];

const INDUSTRIES = [
  "Technology", "Healthcare", "Finance & Banking", "Education",
  "Manufacturing", "Retail & E-commerce", "Agriculture", "Construction",
  "Media & Entertainment", "Logistics & Supply Chain",
  "Hospitality & Tourism", "Legal", "Non-profit", "Other",
];

const EMPLOYMENT_TYPES = [
  { value: "FULL_TIME", label: "Full-time" },
  { value: "PART_TIME", label: "Part-time" },
  { value: "INTERNSHIP", label: "Internship" },
  { value: "CONTRACT", label: "Contract" },
  { value: "FREELANCE", label: "Freelance" },
];

const WORK_MODES = [
  { value: "ON_SITE", label: "On-site" },
  { value: "REMOTE", label: "Remote" },
  { value: "HYBRID", label: "Hybrid" },
];

const CAREER_ROLES = [
  "Full Stack Web Developer", "Frontend Developer", "Backend Developer",
  "Data Analyst", "Data Scientist", "DevOps Engineer", "UI/UX Designer",
  "Mobile App Developer", "Cybersecurity Analyst", "Digital Marketing Specialist",
  "Product Manager", "Cloud Engineer", "Machine Learning Engineer",
  "Business Analyst", "Project Manager", "Content Writer",
  "Graphic Designer", "Financial Analyst", "HR Manager", "Sales Executive",
  "Healthcare Technician", "Electrician", "Plumber", "Welder",
  "Automotive Technician", "Entrepreneur", "Other",
];

// ─── Step indicator ───────────────────────────────────────────────────────────
function StepIndicator({ current, total, labels }: { current: number; total: number; labels: string[] }) {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] font-semibold text-emerald-800">
          Step {current + 1} of {total}
        </span>
        <span className="text-[11px] text-muted">
          {Math.round(((current + 1) / total) * 100)}% complete
        </span>
      </div>
      <div className="w-full h-1.5 bg-sage-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-emerald-700 rounded-full transition-all duration-500"
          style={{ width: `${((current + 1) / total) * 100}%` }}
        />
      </div>
      <p className="mt-2 text-xs font-semibold text-charcoal-800">{labels[current]}</p>
    </div>
  );
}

// ─── Main Onboarding Component ────────────────────────────────────────────────
export default function OnboardingPage() {
  const { update } = useSession();
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState<FormData>({
    role: "TRAINEE",
    orgName: "",
    district: "",
    state: "",
    educationLevel: "",
    currentStatus: "",
    targetRole: "",
    targetIndustry: "",
    employmentType: "FULL_TIME",
    workMode: "ON_SITE",
  });

  const isTrainee = form.role === "TRAINEE";
  const totalSteps = isTrainee ? 3 : 2;

  const STEP_LABELS = isTrainee
    ? ["Your Role", "Basic Profile", "Career Preferences"]
    : ["Your Role", "Organization Details"];

  const set = (k: keyof FormData, v: string) =>
    setForm((prev) => ({ ...prev, [k]: v }));

  // ── Validation per step ──────────────────────────────────────────────────
  const validateStep = (): string | null => {
    if (step === 0) {
      if (!form.role) return "Please select your role.";
      if ((form.role === "EMPLOYER" || form.role === "TRAINING_PROVIDER") && !form.orgName.trim())
        return "Organization name is required.";
    }
    if (step === 1) {
      if (!form.district.trim()) return "Please enter your city or district.";
    }
    if (isTrainee && step === 2) {
      if (!form.targetRole) return "Please select your target career role.";
    }
    return null;
  };

  // ── Navigation ───────────────────────────────────────────────────────────
  const next = () => {
    const err = validateStep();
    if (err) { setError(err); return; }
    setError(null);
    if (step < totalSteps - 1) {
      setStep((s) => s + 1);
    } else {
      handleSubmit();
    }
  };

  const back = () => {
    setError(null);
    setStep((s) => Math.max(0, s - 1));
  };

  // ── Final submission ─────────────────────────────────────────────────────
  const handleSubmit = async () => {
    setLoading(true);
    setError(null);

    try {
      // Step 1: Create profile + role
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: form.role,
          district: form.district.trim() || undefined,
          state: form.state.trim() || undefined,
          // Only send orgName when it's actually needed and non-empty
          ...(form.role !== "TRAINEE" && form.orgName.trim()
            ? { orgName: form.orgName.trim() }
            : {}),
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to complete onboarding.");
      }

      const onboardingData = await res.json();

      // Step 2: If trainee with career target, save it
      if (isTrainee && form.targetRole) {
        const careerRes = await fetch("/api/trainee/onboarding-career-target", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetRole: form.targetRole,
            industry: form.targetIndustry || null,
            employmentType: form.employmentType,
            workMode: form.workMode,
          }),
        });
        if (!careerRes.ok) {
          // Career target failure is non-blocking — profile was created
          console.warn("Career target save failed — will retry in dashboard");
        }
      }

      await update({ role: form.role });

      const redirectMap: Record<string, string> = {
        TRAINEE: "/trainee",
        EMPLOYER: onboardingData.requiresApproval ? "/pending-approval" : "/employer",
        TRAINING_PROVIDER: onboardingData.requiresApproval ? "/pending-approval" : "/provider",
      };
      router.push(redirectMap[form.role] || "/");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An error occurred. Please try again.";
      setError(msg);
      setLoading(false);
    }
  };

  // ─── Step 0: Role Selection ───────────────────────────────────────────────
  const renderStep0 = () => (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="font-display font-bold text-xl text-charcoal-800">
          How will you use CareerLoop?
        </h2>
        <p className="text-xs text-muted">
          Select your role to set up the right workspace for you.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[
          {
            id: "TRAINEE" as Role,
            label: "Trainee / Job Seeker",
            icon: GraduationCap,
            desc: "Build your career profile, track skills, and get job-ready",
          },
          {
            id: "EMPLOYER" as Role,
            label: "Employer",
            icon: Briefcase,
            desc: "Post jobs, find verified candidates, and verify employment",
          },
          {
            id: "TRAINING_PROVIDER" as Role,
            label: "Training Provider",
            icon: BookOpen,
            desc: "Manage training programs and track outcomes",
          },
        ].map((r) => {
          const Icon = r.icon;
          const active = form.role === r.id;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => set("role", r.id)}
              className={`p-4 rounded-2xl border text-left transition-all ${
                active
                  ? "bg-emerald-800 text-white border-emerald-900 shadow-sm"
                  : "bg-white text-charcoal-800 hover:bg-sage-50 border-border"
              }`}
            >
              <div className="flex items-center gap-2 mb-1.5">
                <Icon className="w-4 h-4" />
                <span className="font-bold text-xs">{r.label}</span>
              </div>
              <p className={`text-[11px] leading-snug ${active ? "text-emerald-100" : "text-muted"}`}>
                {r.desc}
              </p>
            </button>
          );
        })}
      </div>

      {(form.role === "EMPLOYER" || form.role === "TRAINING_PROVIDER") && (
        <div>
          <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">
            Organization / Institution Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={form.orgName}
            onChange={(e) => set("orgName", e.target.value)}
            placeholder={
              form.role === "EMPLOYER"
                ? "e.g. Apex Solutions Pvt. Ltd."
                : "e.g. Pune Skill Development Hub"
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
      )}

      <div className="p-3 rounded-xl bg-sage-50 border border-sage-200 text-[11px] text-charcoal-600">
        <strong className="text-charcoal-800">Government officials:</strong> Government portal access
        is provisioned by your organization administrator.{" "}
        <Link href="/signin" className="text-emerald-800 font-semibold hover:underline">
          Sign in here
        </Link>{" "}
        if you already have credentials.
      </div>
    </div>
  );

  // ─── Step 1: Basic Profile ────────────────────────────────────────────────
  const renderStep1 = () => (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="font-display font-bold text-xl text-charcoal-800">
          {isTrainee ? "Basic Profile" : "Organization Details"}
        </h2>
        <p className="text-xs text-muted">
          {isTrainee
            ? "Help us personalize your experience. Fields marked * are required."
            : "Tell us about your organization."}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">
            <MapPin className="inline w-3 h-3 mr-1" />
            City / District <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            value={form.district}
            onChange={(e) => set("district", e.target.value)}
            placeholder="e.g. Pune, Mumbai, Jaipur"
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">State</label>
          <input
            type="text"
            value={form.state}
            onChange={(e) => set("state", e.target.value)}
            placeholder="e.g. Maharashtra"
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
      </div>

      {isTrainee && (
        <>
          <div>
            <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">
              Highest Education Level
            </label>
            <select
              value={form.educationLevel}
              onChange={(e) => set("educationLevel", e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            >
              <option value="">Select education level</option>
              {EDUCATION_LEVELS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-charcoal-700 mb-2">
              Current Status
            </label>
            <div className="flex flex-wrap gap-2">
              {CURRENT_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set("currentStatus", s)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                    form.currentStatus === s
                      ? "bg-emerald-800 text-white border-emerald-900"
                      : "bg-white text-charcoal-700 border-border hover:bg-sage-50"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );

  // ─── Step 2: Career Preferences (TRAINEE only) ────────────────────────────
  const renderStep2 = () => (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="font-display font-bold text-xl text-charcoal-800">
          Career Preferences
        </h2>
        <p className="text-xs text-muted">
          Where do you want to go? This helps us match you with the right opportunities.
        </p>
      </div>

      <div>
        <label className="block text-xs font-semibold text-charcoal-700 mb-2">
          Target Role <span className="text-red-500">*</span>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
          {CAREER_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => set("targetRole", r)}
              className={`px-3 py-2 rounded-xl text-xs font-medium border text-left transition ${
                form.targetRole === r
                  ? "bg-emerald-800 text-white border-emerald-900"
                  : "bg-white text-charcoal-700 border-border hover:bg-sage-50"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">
          Target Industry
        </label>
        <select
          value={form.targetIndustry}
          onChange={(e) => set("targetIndustry", e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="">Select industry (optional)</option>
          {INDUSTRIES.map((i) => (
            <option key={i} value={i}>{i}</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">
            Preferred Employment Type
          </label>
          <select
            value={form.employmentType}
            onChange={(e) => set("employmentType", e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          >
            {EMPLOYMENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-charcoal-700 mb-1.5">
            Preferred Work Mode
          </label>
          <select
            value={form.workMode}
            onChange={(e) => set("workMode", e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          >
            {WORK_MODES.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );

  const renderCurrentStep = () => {
    if (step === 0) return renderStep0();
    if (step === 1) return renderStep1();
    if (isTrainee && step === 2) return renderStep2();
    return null;
  };

  const isLastStep = step === totalSteps - 1;

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        {/* Logo */}
        <div className="text-center mb-6">
          <Link href="/" className="inline-flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-800 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="font-display font-extrabold text-lg text-charcoal-800">
              CareerLoop
            </span>
          </Link>
        </div>

        {/* Card */}
        <div className="bg-white rounded-3xl border border-border shadow-card p-6 sm:p-8 space-y-6">
          <StepIndicator current={step} total={totalSteps} labels={STEP_LABELS} />

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>{renderCurrentStep()}</div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/50">
            {step > 0 ? (
              <button
                type="button"
                onClick={back}
                className="flex items-center gap-1.5 px-4 py-2 rounded-full border border-border text-xs font-semibold text-charcoal-700 hover:bg-sage-50 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={next}
              disabled={loading}
              className="flex items-center gap-1.5 px-5 py-2 rounded-full bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold shadow-sm transition disabled:opacity-60"
            >
              {loading ? (
                <span>Setting up your profile…</span>
              ) : isLastStep ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Launch My Profile</span>
                </>
              ) : (
                <>
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>

        <p className="text-center text-[11px] text-muted mt-4">
          Already have an account?{" "}
          <Link href="/signin" className="text-emerald-800 font-semibold hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
