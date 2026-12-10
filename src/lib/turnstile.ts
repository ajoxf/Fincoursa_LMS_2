import "server-only";

/**
 * Cloudflare Turnstile bot check on sign-up. Off until both keys are set:
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY (shown in the form) and TURNSTILE_SECRET_KEY (checked here).
 */
export const turnstileEnabled = () => Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY);

/** Verifies the token the widget put in the form. Fails closed when Cloudflare says no; fails open if Cloudflare can't be reached. */
export async function verifyTurnstile(token: string | null, ip?: string): Promise<boolean> {
  if (!turnstileEnabled()) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: token });
    if (ip && ip !== "unknown") body.set("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    const j = (await r.json()) as { success?: boolean; "error-codes"?: string[] };
    if (!j.success) console.warn("[turnstile] failed", j["error-codes"]);
    return Boolean(j.success);
  } catch (e) {
    console.error("[turnstile] verify unreachable", e); // don't lock real people out if Cloudflare is down; the other checks still apply
    return true;
  }
}
