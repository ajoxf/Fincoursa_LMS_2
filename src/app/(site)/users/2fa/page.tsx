import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAssurance, requireUser } from "@/lib/auth";
import { TwoFactorChallenge } from "@/components/auth/TwoFactor";

export const metadata: Metadata = { title: "Two-factor sign-in", robots: { index: false } };

export default async function TwoFactorPage({ searchParams }: PageProps<"/users/2fa">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/dashboard";
  await requireUser(`/users/2fa?next=${encodeURIComponent(next)}`);
  const aal = await getAssurance();
  if (aal.current === "aal2" || aal.next !== "aal2") redirect(next); // already verified, or no authenticator set up
  return (
    <section className="fc-container max-w-md py-20">
      <h1 className="text-3xl font-bold text-primary">Two-factor sign-in</h1>
      <p className="mt-2 text-sm text-muted">Open your authenticator app and enter the 6-digit code for FinCoursa.</p>
      <div className="mt-8"><TwoFactorChallenge next={next} /></div>
      <form action="/auth/sign-out" method="post" className="mt-8 text-sm text-muted">
        Lost your phone? <button className="underline">Sign out</button> and email team@fincoursa.com for help.
      </form>
    </section>
  );
}
