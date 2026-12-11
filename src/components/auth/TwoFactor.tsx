"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Factor = { id: string; friendly_name?: string | null; factor_type: string; status: string; created_at?: string };
const safeNext = (n?: string) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/dashboard");
const codeOk = (c: string) => /^\d{6}$/.test(c);

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
      placeholder="123456" aria-label="6-digit code" className="fc-input w-40 text-center text-xl tracking-[0.3em]" autoFocus />
  );
}

/** Sign-in step: enter the 6-digit code from the authenticator app. */
export function TwoFactorChallenge({ next }: { next?: string }) {
  const [factor, setFactor] = useState<Factor | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    createClient().auth.mfa.listFactors().then(({ data }) => setFactor((data?.totp ?? []).find((f) => f.status === "verified") ?? null));
  }, []);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factor || !codeOk(code)) { setError("Enter the 6-digit code from your authenticator app."); return; }
    setBusy(true); setError(null);
    const { error: err } = await createClient().auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (err) { setBusy(false); setCode(""); setError("That code didn't work. Codes change every 30 seconds; enter the current one."); return; }
    window.location.assign(safeNext(next)); // full load so the server sees the upgraded session
  };

  return (
    <form onSubmit={verify} className="grid gap-4">
      <label className="grid gap-2 text-sm font-medium">Authentication code<CodeInput value={code} onChange={setCode} /></label>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button disabled={busy || !factor} className="fc-btn fc-btn-primary justify-self-start">{busy ? "Checking…" : "Verify"}</button>
    </form>
  );
}

/** Settings → Security: switch two-factor sign-in on (authenticator app) or off. */
export function TwoFactorSetup({ required, next }: { required: boolean; next?: string }) {
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchFactors = () => createClient().auth.mfa.listFactors()
    .then(({ data }) => setFactors((data?.all ?? []).filter((f) => f.factor_type === "totp") as Factor[]));
  const load = () => { fetchFactors(); };
  useEffect(() => { fetchFactors(); }, []);
  const verified = (factors ?? []).filter((f) => f.status === "verified");

  const start = async () => {
    setBusy(true); setMsg(null);
    const sb = createClient();
    // clear any half-finished set-up first (an unverified authenticator from an earlier try)
    for (const f of (factors ?? []).filter((x) => x.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
    setBusy(false);
    if (error || !data) { setMsg({ ok: false, t: error?.message ?? "Couldn't start set-up. Please try again." }); return; }
    setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrol || !codeOk(code)) { setMsg({ ok: false, t: "Enter the 6-digit code your app shows for FinCoursa." }); return; }
    setBusy(true); setMsg(null);
    const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId: enrol.id, code });
    if (error) { setBusy(false); setCode(""); setMsg({ ok: false, t: "That code didn't work. Check the time on your phone is correct, then enter the current code." }); return; }
    if (next) { window.location.assign(safeNext(next)); return; }
    setEnrol(null); setCode(""); setBusy(false);
    setMsg({ ok: true, t: "Two-factor sign-in is on. You'll be asked for a code from your app each time you sign in." });
    load();
  };

  const remove = async (id: string) => {
    if (!window.confirm(required ? "Your account needs two-factor sign-in for Admin. Remove this authenticator anyway? You'll have to set one up again before you can open Admin." : "Turn off two-factor sign-in?")) return;
    setBusy(true); setMsg(null);
    const { error } = await createClient().auth.mfa.unenroll({ factorId: id });
    setBusy(false);
    if (error) { setMsg({ ok: false, t: "To turn it off, sign out and sign in again with your code first, then try again." }); return; }
    setMsg({ ok: true, t: "Two-factor sign-in is off." });
    load();
  };

  if (!factors) return <p className="text-sm text-muted">Loading…</p>;
  return (
    <div className="grid gap-4">
      {verified.length > 0 ? (
        <div className="grid gap-3">
          <p className="rounded-lg bg-success/10 p-3 text-sm text-success">Two-factor sign-in is on.</p>
          {verified.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm">
              <span>{f.friendly_name || "Authenticator app"}</span>
              <button type="button" disabled={busy} onClick={() => remove(f.id)} className="text-danger underline">Remove</button>
            </div>
          ))}
        </div>
      ) : enrol ? (
        <form onSubmit={confirm} className="grid gap-4">
          <ol className="grid list-decimal gap-2 pl-5 text-sm text-ink/85">
            <li>Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password or similar).</li>
            <li>Scan this QR code, or enter the key below by hand.</li>
            <li>Type the 6-digit code the app shows for FinCoursa.</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrol.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-lg border border-line bg-white p-2" />
          <p className="text-xs text-muted">Key: <code className="select-all break-all rounded bg-surface px-1.5 py-0.5 text-ink">{enrol.secret}</code></p>
          <label className="grid gap-2 text-sm font-medium">6-digit code<CodeInput value={code} onChange={setCode} /></label>
          <button disabled={busy} className="fc-btn fc-btn-primary justify-self-start">{busy ? "Checking…" : "Turn on two-factor sign-in"}</button>
        </form>
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-ink/85">Add a second step to signing in: after your password or email link, you enter a 6-digit code from an authenticator app on your phone.</p>
          <button type="button" disabled={busy} onClick={start} className="fc-btn fc-btn-primary justify-self-start">{busy ? "Please wait…" : "Set up two-factor sign-in"}</button>
        </div>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.t}</p>}
    </div>
  );
}
