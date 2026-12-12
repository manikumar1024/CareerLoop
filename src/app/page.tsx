import React from "react";
import Link from "next/link";
import {
  GraduationCap,
  Building2,
  Briefcase,
  Landmark,
  ShieldCheck,
  TrendingUp,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
import Footer from "@/components/Footer";

export default function HomePage() {
  const portals = [
    {
      title: "Trainee Portal",
      description: "Build verified skills, earn credentials, and track your career journey.",
      href: "/login/trainee",
      icon: GraduationCap,
    },
    {
      title: "Training Provider",
      description: "Manage programs, cohorts, assessments, and credential verification.",
      href: "/login/provider",
      icon: Building2,
    },
    {
      title: "Employer Portal",
      description: "Publish vacancies, manage recruitment, and verify workforce outcomes.",
      href: "/login/employer",
      icon: Briefcase,
    },
    {
      title: "Government Portal",
      description: "Monitor regional outcomes, provider performance, and interventions.",
      href: "/login/government",
      icon: Landmark,
    },
  ];

  const benefits = [
    {
      title: "Verified Skill Credentials",
      description:
        "Every credential follows a transparent verification workflow with immutable audit history.",
      icon: ShieldCheck,
    },
    {
      title: "Direct Recruitment & Joining",
      description:
        "Connects training completion directly to employer pipelines and confirmed job joining.",
      icon: CheckCircle2,
    },
    {
      title: "Longitudinal Outcome Tracking",
      description:
        "Scheduled 30, 90, 180, and 365-day follow-ups measure retention, wages, and support needs.",
      icon: TrendingUp,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Minimal Header */}
      <header className="border-b border-border bg-white/90 backdrop-blur-xs sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="font-display font-bold text-xl text-charcoal-800 tracking-tight">
            Career<span className="text-emerald-800">Loop</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/signin"
              className="px-4 py-2 rounded-lg text-xs font-semibold text-charcoal-700 hover:bg-sage-50 transition"
            >
              Sign In
            </Link>
            <Link
              href="/login/trainee"
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-800 text-white hover:bg-emerald-900 transition"
            >
              Get Started
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-4xl mx-auto px-4 sm:px-6 pt-16 pb-14 text-center">
          <h1 className="font-display font-extrabold text-4xl sm:text-5xl text-charcoal-800 tracking-tight leading-tight">
            Connecting Skills to Real Career Outcomes.
          </h1>
          <p className="mt-4 text-base sm:text-lg text-muted max-w-2xl mx-auto leading-relaxed">
            A unified vocational training, credential verification, employment, and longitudinal outcome intelligence platform.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signin"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 transition"
            >
              <span>Sign In to Portal</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>

        {/* Four Primary Portals */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
          <h2 className="sr-only">Portals</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {portals.map((portal) => {
              const Icon = portal.icon;
              return (
                <Link
                  key={portal.href}
                  href={portal.href}
                  className="bg-white rounded-2xl p-6 border border-border hover:border-emerald-700 transition flex flex-col justify-between group"
                >
                  <div>
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center mb-4">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="font-display font-bold text-base text-charcoal-800">
                      {portal.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-muted leading-relaxed">
                      {portal.description}
                    </p>
                  </div>
                  <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 group-hover:translate-x-0.5 transition-transform">
                    <span>Open Portal</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Core Product Benefits */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 border-t border-border/60">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {benefits.map((b) => {
              const Icon = b.icon;
              return (
                <div key={b.title} className="bg-white rounded-2xl p-6 border border-border">
                  <Icon className="w-5 h-5 text-emerald-800 mb-3" />
                  <h3 className="font-display font-bold text-sm text-charcoal-800">
                    {b.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-muted leading-relaxed">
                    {b.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
