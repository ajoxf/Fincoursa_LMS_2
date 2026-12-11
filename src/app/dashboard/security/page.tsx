import type { Metadata } from "next";
import { getAssurance, requireUser, TWO_FACTOR_ROLES } from "@/lib/auth";
import { TwoFactorSetup } from "@/components/auth/TwoFactor";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage({ searchParams }: PageProps<"/dashboard/security">) {
  const sp = await searchParams;
  const user = await requireUser("/dashboard/security");
  const staff = user.roles.some((r) => TWO_FACTOR_ROLES.includes(r));
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : undefined;
  const aal = await getAssurance();
  return (
    <div className="max-w-lg">
      <h1 className="text-3xl font-bold text-primary">Security</h1>
      {sp.required === "1" && aal.next !== "aal2" && (
        <p role="alert" className="mt-4 rounded-lg bg-warning/10 p-3 text-sm text-warning">
          Your account has access to FinCoursa Admin or the instructor area. Set up two-factor sign-in below to continue.
        </p>
      )}
      <div className="fc-card mt-6 grid gap-4 p-6">
        <div>
          <h2 className="text-lg font-semibold text-primary">Two-factor sign-in</h2>
          <p className="mt-1 text-sm text-muted">{staff ? "Required for staff and instructor accounts." : "Optional, and recommended to keep your account and courses safe."}</p>
        </div>
        <TwoFactorSetup required={staff} next={next} />
      </div>
    </div>
  );
}
