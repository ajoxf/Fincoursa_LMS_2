"use server";
import { redirect } from "next/navigation";
import { attributeSignup } from "@/lib/attribution";
import { headers, cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { allow, clientIp, LIMITS, TOO_MANY } from "@/lib/rate-limit";
import { sendPasswordReset, sendSignInLink, sendSignupConfirmation, sendWelcome } from "@/lib/email/events";
import { syncEmailContact } from "@/lib/email-list";
import { badNameReason, isDisposableEmail } from "@/lib/signup-trust";
import { verifyTurnstile } from "@/lib/turnstile";

export type AuthState = { error?: string; message?: string; done?: boolean; email?: string; resend?: boolean } | null;

const LINK_SENT = "If there's an account for that email, a sign-in link is on its way. It expires in 60 minutes.";
const hasServiceKey = () => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
/** Our own branded emails need Resend; until it's set up, Supabase's built-in mailer sends the auth emails. */
const ownEmail = () => hasServiceKey() && Boolean(process.env.RESEND_API_KEY);
const CHECK_EMAIL = (email: string) => `We've sent a confirmation link to ${email}. Open it to finish creating your account. If you can't see it, check your spam or promotions folder.`;

const safeNext = (n: FormDataEntryValue | null) => {
  const s = typeof n === "string" ? n : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/dashboard";
};

async function origin() {
  const h = await headers();
  return h.get("origin") ?? env.siteUrl;
}

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = safeNext(form.get("next"));
  if (!z.email().safeParse(email).success) return { error: "Please enter a valid email." };
  const ip = await clientIp();
  if (!(await allow("signin-ip", ip, LIMITS.signInIp.limit, LIMITS.signInIp.window))) return { error: TOO_MANY };

  if (!password) {
    // One-click email link: also how students migrated from Thinkific sign in (passwords can't be exported)
    if (!(await allow("signin-link", email, LIMITS.signInLink.limit, LIMITS.signInLink.window))) return { error: TOO_MANY };
    if (ownEmail()) {
      await sendSignInLink(email, next);
    } else {
      await (await createClient()).auth.signInWithOtp({
        email, options: { emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}`, shouldCreateUser: false },
      });
    }
    return { message: LINK_SENT };
  }
  if (!(await allow("signin-pw", `${ip}:${email}`, LIMITS.signInPassword.limit, LIMITS.signInPassword.window))) return { error: TOO_MANY };
  const { error } = await (await createClient()).auth.signInWithPassword({ email, password });
  if (error?.code === "email_not_confirmed") {
    return { error: "Please confirm your email first: open the link we emailed you when you signed up.", email, resend: true };
  }
  if (error) return { error: "Incorrect email or password." };
  redirect(next);
}

const signUpSchema = z.object({
  full_name: z.string().trim().min(1, "Please enter your name").max(200),
  email: z.email("Please enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

/** Bots fill every field (including the hidden "website" one) and submit within a second or two of loading the page. */
const MIN_FILL_MS = 3000;

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const startedAt = Number(form.get("started_at"));
  if (String(form.get("website") ?? "") !== "" || (startedAt > 0 && Date.now() - startedAt < MIN_FILL_MS)) {
    // looks like a bot: pretend it worked so it learns nothing, and create no account
    console.warn("[auth] sign-up dropped as a bot", { email: parsed.data.email });
    const email = parsed.data.email.toLowerCase();
    return { done: true, email, message: CHECK_EMAIL(email) };
  }
  if (isDisposableEmail(parsed.data.email)) return { error: "Please use your regular email address. Temporary inboxes can't receive your receipts and course emails." };
  const nameProblem = badNameReason(parsed.data.full_name);
  if (nameProblem) return { error: nameProblem };
  const ip = await clientIp();
  if (!(await allow("signup", ip, LIMITS.signUp.limit, LIMITS.signUp.window))) return { error: TOO_MANY };
  // Cloudflare Turnstile (when its keys are set): a quick, mostly invisible "are you human" check
  if (!(await verifyTurnstile(String(form.get("cf-turnstile-response") ?? "") || null, ip))) {
    return { error: "Please complete the security check, then press Create account again." };
  }
  const next = safeNext(form.get("next"));
  const email = parsed.data.email.toLowerCase();
  let data: { user: { id: string; identities?: unknown[] | null } | null; session: unknown };

  if (ownEmail()) {
    // Create the account ourselves and send our own confirmation email (Resend), so sign-ups never depend on
    // Supabase's built-in mailer and its few-emails-an-hour limit.
    const admin = createAdminClient();
    const { data: made, error } = await admin.auth.admin.createUser({
      email, password: parsed.data.password, email_confirm: false, user_metadata: { full_name: parsed.data.full_name },
    });
    if (error) {
      if (error.code === "email_exists" || error.code === "user_already_exists" || error.status === 422) {
        const { data: p } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
        const { data: u } = p ? await admin.auth.admin.getUserById(p.id) : { data: null };
        if (u?.user && !u.user.email_confirmed_at) {
          await sendSignupConfirmation(email, next, parsed.data.full_name);
          return { done: true, email, message: CHECK_EMAIL(email), resend: true };
        }
        if (error.code === "weak_password") return { error: "Please choose a stronger password (at least 8 characters, not a common one)." };
        return { error: "There's already an account with this email. Sign in instead, or use Forgot password." };
      }
      if (error.code === "weak_password") return { error: "Please choose a stronger password (at least 8 characters, not a common one)." };
      console.error("[auth] createUser failed", error);
      return { error: "We couldn't create your account just now. Please try again in a minute." };
    }
    const sent = await sendSignupConfirmation(email, next, parsed.data.full_name);
    if (!sent) console.error("[auth] confirmation email not sent", email);
    data = { user: made.user ? { id: made.user.id, identities: [{}] } : null, session: null };
  } else {
    const supabase = await createClient();
    const r = await supabase.auth.signUp({
      email, password: parsed.data.password,
      options: { data: { full_name: parsed.data.full_name }, emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    if (r.error) {
      // Supabase's built-in mailer is limited to a few emails an hour; the account is NOT created when it refuses
      if (r.error.code === "over_email_send_rate_limit" || r.error.status === 429) return { error: "We couldn't send the confirmation email just now. Please try again in a few minutes." };
      if (r.error.code === "user_already_exists") return { error: "There's already an account with this email. Sign in instead, or use Forgot password." };
      if (r.error.code === "weak_password") return { error: "Please choose a stronger password (at least 8 characters, not a common one)." };
      return { error: "We couldn't create your account just now. Please try again in a minute." };
    }
    data = r.data;
  }
  // an existing, unconfirmed account comes back with no identities: just point them to their inbox
  if (data.user && !data.user.identities?.length) {
    return { done: true, email, message: CHECK_EMAIL(email), resend: true };
  }
  if (data.user && hasServiceKey()) {
    const userId = data.user.id;
    // First-touch client attribution for affiliates / IBs
    const ref = (await cookies()).get("fc_ref")?.value;
    if (ref) await createAdminClient().rpc("record_referral_signup", { p_user: userId, p_code: ref });
    // marketing emails: the box is ticked by default on the sign-up form; unticking it keeps them off
    if (form.get("marketing") === "on") {
      await createAdminClient().from("profiles").update({ marketing_opt_in: true }).eq("id", userId);
      after(() => syncEmailContact(userId)); // add them to the Resend list
    }
    // already confirmed (rare: when email confirmation is off): welcome now. Otherwise the welcome email and the
    // admin alert wait until they click the confirmation link (auth/confirm, auth/callback), so unverified sign-ups stay quiet.
    if (data.session) after(() => sendWelcome(userId));
    await attributeSignup(userId).catch(() => {}); // which campaign brought them (Admin → Marketing)
  }
  if (!data.session) return { done: true, email, message: CHECK_EMAIL(email), resend: true };
  redirect(next);
}

export async function requestPasswordReset(_: AuthState, form: FormData): Promise<AuthState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!z.email().safeParse(email).success) return { error: "Please enter a valid email." };
  if (!(await allow("pw-reset", email, LIMITS.passwordReset.limit, LIMITS.passwordReset.window))) return { error: TOO_MANY };
  if (ownEmail()) {
    await sendPasswordReset(email);
  } else {
    await (await createClient()).auth.resetPasswordForEmail(email, { redirectTo: `${await origin()}/auth/callback?next=/dashboard/settings` });
  }
  return { message: "If that email has an account, a reset link is on its way." };
}

/** "Didn't get it? Send it again": a fresh confirmation email (Supabase allows one a minute). */
export async function resendConfirmation(email: string, nextRaw?: string): Promise<AuthState> {
  const addr = String(email ?? "").trim().toLowerCase();
  if (!z.email().safeParse(addr).success) return { error: "Please enter a valid email." };
  if (!(await allow("signup-resend", addr, 5, 60 * 60))) return { error: TOO_MANY };
  const next = safeNext(nextRaw ?? null);
  if (ownEmail()) {
    const admin = createAdminClient();
    const { data: p } = await admin.from("profiles").select("id, full_name").eq("email", addr).maybeSingle();
    const { data: u } = p ? await admin.auth.admin.getUserById(p.id) : { data: null };
    if (u?.user && !u.user.email_confirmed_at) await sendSignupConfirmation(addr, next, p?.full_name);
    return { message: `Sent. A new confirmation link is on its way to ${addr}.` };
  }
  const { error } = await (await createClient()).auth.resend({
    type: "signup", email: addr, options: { emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error?.code === "over_email_send_rate_limit" || error?.status === 429) return { error: "We sent one very recently. Please wait a minute, then try again." };
  // also "already confirmed": the message below is still right, and we don't reveal whether an account exists
  return { message: `Sent. A new confirmation link is on its way to ${addr}.` };
}
