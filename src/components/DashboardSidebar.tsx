"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  User,
  GraduationCap,
  Award,
  Briefcase,
  Settings,
  Building2,
  CheckSquare,
  Users,
  BarChart3,
  BookOpen,
  MapPin,
  FileSpreadsheet,
  ClipboardList,
  Shield,
  TrendingUp,
} from "lucide-react";

interface SidebarItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface DashboardSidebarProps {
  role:
    | "TRAINEE"
    | "STUDENT"
    | "EMPLOYER"
    | "TRAINING_PROVIDER"
    | "GOVERNMENT_ADMIN"
    | "SYSTEM_ADMIN";
  title: string;
  userEmail?: string;
}

export default function DashboardSidebar({ role, title, userEmail }: DashboardSidebarProps) {
  const pathname = usePathname();

  const getLinks = (): SidebarItem[] => {
    switch (role) {
      case "TRAINEE":
      case "STUDENT":
        return [
          { label: "Dashboard", href: "/trainee", icon: Home },
          { label: "My Profile", href: "/trainee/profile", icon: User },
          { label: "Skills & Training", href: "/trainee/training", icon: GraduationCap },
          { label: "Credentials", href: "/trainee/certifications", icon: Award },
          { label: "Opportunities", href: "/trainee/jobs", icon: Briefcase },
          { label: "Career Journey", href: "/trainee/outcomes", icon: TrendingUp },
          { label: "Settings", href: "/trainee/settings", icon: Settings },
        ];

      case "TRAINING_PROVIDER":
        return [
          { label: "Dashboard", href: "/provider", icon: Home },
          { label: "Programs & Batches", href: "/provider/programs", icon: BookOpen },
          { label: "Trainees & Trainers", href: "/provider/outcomes", icon: Users },
          { label: "Certifications", href: "/provider/certificates", icon: Award },
          { label: "Outcomes & Reports", href: "/provider/analytics", icon: BarChart3 },
          { label: "Institution Settings", href: "/provider", icon: Settings },
        ];

      case "EMPLOYER":
        return [
          { label: "Dashboard", href: "/employer", icon: Home },
          { label: "Jobs", href: "/employer/jobs", icon: Briefcase },
          { label: "Recruitment", href: "/employer/applications", icon: ClipboardList },
          { label: "Verifications", href: "/employer/verifications", icon: CheckSquare },
          { label: "Workforce Outcomes", href: "/employer/analytics", icon: BarChart3 },
          { label: "Company Settings", href: "/employer/profile", icon: Building2 },
        ];

      case "GOVERNMENT_ADMIN":
        return [
          { label: "Overview", href: "/admin", icon: Home },
          { label: "Regional Intelligence", href: "/admin/districts", icon: MapPin },
          { label: "Provider Performance", href: "/admin/providers", icon: Building2 },
          { label: "Employment & Outcomes", href: "/admin/outcomes", icon: Briefcase },
          { label: "Interventions", href: "/admin/reports", icon: FileSpreadsheet },
          { label: "Reports", href: "/admin/retention", icon: BarChart3 },
        ];

      case "SYSTEM_ADMIN":
        return [
          { label: "System Control", href: "/sysadmin", icon: Shield },
        ];

      default:
        return [];
    }
  };

  const links = getLinks();

  return (
    <aside
      aria-label="Portal Navigation"
      className="w-full lg:w-64 bg-white border-r border-border min-h-[calc(100vh-4rem)] p-4 flex flex-col justify-between shrink-0"
    >
      <div className="space-y-6">
        <div className="px-3 py-2.5 rounded-xl bg-sage-50 border border-sage-200">
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-800">
            {role.replace(/_/g, " ")}
          </p>
          <h3 className="font-display font-bold text-sm text-charcoal-800 truncate">
            {title}
          </h3>
          {userEmail && (
            <p className="text-[11px] text-muted truncate">{userEmail}</p>
          )}
        </div>

        <nav className="space-y-1">
          {links.map((link) => {
            const Icon = link.icon;
            const isActive = pathname === link.href;

            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-700 ${
                  isActive
                    ? "bg-emerald-800 text-white shadow-xs"
                    : "text-charcoal-700 hover:bg-sage-50 hover:text-emerald-900"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-border/50 text-[11px] text-muted px-2">
        CareerLoop Outcome Platform
      </div>
    </aside>
  );
}
