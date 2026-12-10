"use client";
import { useActionState, useEffect, useState, useTransition } from "react";
import Script from "next/script";
import { TrackConversion } from "@/components/site/Tracking";
import { resendConfirmation, type AuthState } from "./actions";

type Field = { name: string; label: string; type?: string; required?: boolean; autoComplete?: string; defaultValue?: string };
type Check = { name: string; label: string; defaultChecked?: boolean; /** small and below the button */ subtle?: boolean };

export function AuthForm({ action, fields, submit, next, checks = [], conversion, startedAt }: {
  action: (s: AuthState, f: FormData) => Promise<AuthState>; fields: Field[]; submit: string; next?: string; checks?: Check[];
  /** ad conversion to record when the form succeeds (sign-up) */
  conversion?: "signup";
  /** when the page was served (ms): turns on the anti-bot fields (hidden "website" trap + time taken to fill in) */
  startedAt?: number;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  // Cloudflare Turnstile on sign-up, when its site key is set. Each token works once, so reset after every try.
  const turnstileKey = startedAt ? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY : undefined;
  useEffect(() => {
    if (turnstileKey && state?.error) (window as unknown as { turnstile?: { reset: () => void } }).turnstile?.reset();
  }, [state, turnstileKey]);

  // after sign-up: no form to press again, just where to look and a way to get another email
  if (state?.done) {
    return (
      <div className="grid gap-4 rounded-card border border-line bg-white p-6">
        <p className="text-lg font-semibold text-primary">Check your email</p>
        <p className="text-[15px] leading-relaxed text-ink/85">{state.message}</p>
        <p className="text-sm text-muted">The link works on any device. Once you&apos;ve clicked it, you&apos;ll be signed in.</p>
        {state.email && <Resend email={state.email} next={next} />}
        {conversion && <TrackConversion kind={conversion} />}
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      {fields.map((f) => (
        <label key={f.name} className="grid gap-1 text-sm font-medium">{f.label}
          <input name={f.name} type={f.type ?? "text"} required={f.required} autoComplete={f.autoComplete} defaultValue={f.defaultValue} className="fc-input" />
        </label>
      ))}
      {checks.filter((c) => !c.subtle).map((c) => (
        <label key={c.name} className="flex items-start gap-2 text-sm text-ink/80"><input type="checkbox" name={c.name} defaultChecked={c.defaultChecked} className="mt-1" />{c.label}</label>
      ))}
      {next && <input type="hidden" name="next" value={next} />}
      {startedAt && (
        <>
          <input type="hidden" name="started_at" value={startedAt} />
          {/* people never see or fill this; bots that fill every field do */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
          </div>
        </>
      )}
      {turnstileKey && (
        <>
          <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer strategy="afterInteractive" />
          <div className="cf-turnstile min-h-[65px]" data-sitekey={turnstileKey} data-theme="light" data-size="flexible" />
        </>
      )}
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      {state?.resend && state.email && <Resend email={state.email} next={next} />}
      {state?.message && <p className="text-sm text-success">{state.message}</p>}
      <button disabled={pending} className="fc-btn fc-btn-primary">{pending ? "Please wait…" : submit}</button>
      {checks.filter((c) => c.subtle).map((c) => (
        <label key={c.name} className="-mt-1 flex items-center gap-2 text-xs text-muted"><input type="checkbox" name={c.name} defaultChecked={c.defaultChecked} className="h-3.5 w-3.5 accent-current" />{c.label}</label>
      ))}
    </form>
  );
}

function Resend({ email, next }: { email: string; next?: string }) {
  const [res, setRes] = useState<AuthState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-1 text-sm">
      <button type="button" disabled={pending} onClick={() => start(async () => setRes(await resendConfirmation(email, next)))}
        className="justify-self-start font-medium text-primary underline disabled:opacity-60">
        {pending ? "Sending…" : "Didn't get it? Send the confirmation email again"}
      </button>
      {res && <p className={res.error ? "text-danger" : "text-success"}>{res.error ?? res.message}</p>}
    </div>
  );
}
