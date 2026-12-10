"use client";
import Link from "next/link";
import { useActionState } from "react";
import { submitTeachEnquiry, type TeachState } from "@/app/(site)/teach-actions";

const DARK = "w-full rounded-lg bg-white/10 px-4 py-3 text-[15px] text-white placeholder:text-white/55 focus:outline-2 focus:outline-accent";
const LIGHT = "w-full rounded-lg bg-surface px-4 py-4 text-[15px] text-ink placeholder:text-ink/70 focus:outline-2 focus:outline-accent";

/** "Teach on FinCoursa" form: dark on the home page, light on /pages/teach. */
export function TeachForm({ light = false }: { light?: boolean }) {
  const field = light ? LIGHT : DARK;
  const [state, action, pending] = useActionState<TeachState, FormData>(submitTeachEnquiry, null);
  if (state?.ok) {
    return <p role="status" className={`rounded-2xl p-6 text-[15px] ${light ? "mt-6 bg-surface text-ink" : "bg-white/10 text-white"}`}>Thank you. We&apos;ll review your details and get back to you within a few working days.</p>;
  }
  return (
    <form action={action} className={`grid gap-3 ${light ? "mt-5" : "sm:grid-cols-2"}`}>
      <input name="name" required placeholder="Full name" aria-label="Full name" autoComplete="name" className={field} />
      <input name="email" type="email" required placeholder="Email address" aria-label="Email address" autoComplete="email" className={field} />
      <input name="expertise" required placeholder="Subject you would teach, e.g. Options strategies" aria-label="Subject you would teach" className={`${field} sm:col-span-2`} />
      <input name="role" placeholder="Current role and firm (optional)" aria-label="Current role and firm" className={field} />
      <input name="linkedin" type="text" inputMode="url" required placeholder="LinkedIn profile, e.g. linkedin.com/in/your-name" aria-label="LinkedIn profile" className={field} />
      <textarea name="message" rows={3} placeholder="A line or two about your experience (optional)" aria-label="About your experience" className={`${field} sm:col-span-2`} />
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {state?.error && <p role="alert" className="text-sm text-danger sm:col-span-2">{state.error}</p>}
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <button disabled={pending} className="fc-btn fc-btn-primary">{pending ? "Sending…" : "Send"}</button>
        <span className={`text-xs ${light ? "text-muted" : "text-white/60"}`}>By sending this you agree to our <Link href="/pages/privacy-policy" className="underline">Privacy Policy</Link>.</span>
      </div>
    </form>
  );
}
