import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export default async function DashboardPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/signin");
  }

  // New OAuth or un-onboarded trainees complete onboarding first
  if (user.role === "TRAINEE" && user.hasProfile === false) {
    redirect("/onboarding");
  }

  // Unapproved privileged organization accounts wait on the approval screen
  if (
    (user.role === "TRAINING_PROVIDER" ||
      user.role === "EMPLOYER" ||
      user.role === "GOVERNMENT_ADMIN") &&
    !user.adminApproved
  ) {
    redirect("/pending-approval");
  }

  const roleRedirects: Record<string, string> = {
    TRAINEE: "/trainee",
    TRAINING_PROVIDER: "/provider",
    EMPLOYER: "/employer",
    GOVERNMENT_ADMIN: "/admin",
    SYSTEM_ADMIN: "/sysadmin",
  };

  redirect(roleRedirects[user.role] || "/trainee");
}
