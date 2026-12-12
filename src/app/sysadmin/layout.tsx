import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import DashboardSidebar from "@/components/DashboardSidebar";
import RoleHeader from "@/components/RoleHeader";

export default async function SysAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user || user.role !== "SYSTEM_ADMIN") {
    redirect("/signin");
  }

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <RoleHeader
        portalName="System Administration"
        roleBadge="SYSTEM_ADMIN"
        userName={user.name || "System Administrator"}
        userEmail={user.email}
      />
      <div className="flex-1 flex flex-col lg:flex-row">
        <DashboardSidebar
          role="SYSTEM_ADMIN"
          title={user.name || "System Administrator"}
          userEmail={user.email}
        />
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
