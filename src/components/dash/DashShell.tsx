import { DashNav } from "./DashNav";
import { requireUser, twoFactorEnabled, type SessionUser } from "@/lib/auth";
import { SiteHeader } from "@/components/site/SiteHeader";
import { createClient } from "@/lib/supabase/server";

type NavItem = { href: string; label: string };

function navFor(u: SessionUser, hasCertificates: boolean): { title: string; items: NavItem[] }[] {
  const groups = [{ title: "Learning", items: [
    { href: "/dashboard", label: "My courses" },
    { href: "/dashboard/purchases", label: "Purchases" },
    // only once they have one (certificates are switched on per course)
    ...(hasCertificates ? [{ href: "/dashboard/certificates", label: "Certificates" }] : []),
    { href: "/refer", label: "Refer a friend" },
    { href: "/dashboard/settings", label: "Settings" },
    ...(twoFactorEnabled() ? [{ href: "/dashboard/security", label: "Security" }] : []),
  ] }];
  if (u.roles.includes("instructor")) groups.push({ title: "Teaching", items: [{ href: "/instructor", label: "Instructor dashboard" }] });
  groups.push({ title: "Partners", items: [{ href: "/affiliate", label: u.roles.includes("affiliate") ? "Affiliate dashboard" : "Become an affiliate" }] });
  if (u.roles.some((r) => ["admin", "finance", "support"].includes(r))) {
    groups.push({ title: "Admin", items: [
      { href: "/admin", label: "Overview" },
      { href: "/admin/customers", label: "Customers" },
      { href: "/admin/orders", label: "Orders & refunds" },
      { href: "/admin/courses", label: "Courses" },
      { href: "/admin/bundles", label: "Programmes" },
      { href: "/admin/codes", label: "Discount codes" },
      { href: "/admin/credit", label: "Cashback & credit" },
      { href: "/admin/reviews", label: "Reviews" },
      { href: "/admin/founding", label: "Founding members" },
      { href: "/admin/marketing", label: "Marketing" },
      { href: "/admin/instructors", label: "Instructors" },
      { href: "/admin/affiliates", label: "Affiliates" },
      { href: "/admin/payouts", label: "Payouts" },
      { href: "/admin/taxes", label: "Taxes" },
      { href: "/admin/payments", label: "Payment gateways" },
      { href: "/admin/site", label: "Home page & logos" },
      { href: "/admin/legal", label: "Terms & policies" },
      { href: "/admin/emails", label: "Emails & updates" },
      { href: "/admin/leads", label: "Leads" },
      { href: "/admin/import", label: "Import from Thinkific" },
    ] });
  }
  return groups;
}

export async function DashShell({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/dashboard");
  const { count } = await (await createClient()).from("certificates").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  return (
    <>
      <SiteHeader />
      <div className="fc-container grid flex-1 content-start gap-6 py-6 lg:grid-cols-[220px_1fr] lg:gap-8 lg:py-8">
        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <DashNav name={user.fullName || user.email || "My account"} groups={navFor(user, (count ?? 0) > 0)} />
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}
