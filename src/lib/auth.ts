import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export type Role = "student" | "instructor" | "affiliate" | "admin" | "finance" | "support";

export type SessionUser = {
  id: string;
  email: string | null;
  fullName: string | null;
  roles: Role[];
};

/** Current user with roles, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  await cookies(); // always render per request, even before Supabase is configured
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const [{ data: roles }, { data: profile }] = await Promise.all([
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  return {
    id: user.id,
    email: user.email ?? null,
    fullName: profile?.full_name ?? null,
    roles: (roles ?? []).map((r) => r.role as Role),
  };
});

export async function requireUser(next?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/users/sign_in${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return user;
}

/**
 * Two-factor sign-in switch. Off unless TWO_FACTOR_ENABLED=true is set (Vercel → Settings → Environment Variables),
 * so it can be turned back on without a code change. While off, nobody is asked for a code and staff aren't required to set one up.
 */
export const twoFactorEnabled = () => process.env.TWO_FACTOR_ENABLED === "true";

/** Roles that must use two-factor sign-in (an authenticator app) before they can open Admin or the instructor area. */
export const TWO_FACTOR_ROLES: Role[] = ["admin", "finance", "support", "instructor"];

/** Two-factor state for this session: "aal2" once the authenticator code has been entered. Cached per request. */
export const getAssurance = cache(async (): Promise<{ current: string | null; next: string | null }> => {
  if (!isSupabaseConfigured) return { current: null, next: null };
  const { data } = await (await createClient()).auth.mfa.getAuthenticatorAssuranceLevel();
  return { current: data?.currentLevel ?? null, next: data?.nextLevel ?? null };
});

export async function requireRole(roles: Role[], next?: string): Promise<SessionUser> {
  const user = await requireUser(next);
  const granted = roles.filter((r) => user.roles.includes(r));
  if (!granted.length) redirect("/dashboard?denied=1");
  // staff areas: two-factor sign-in is required
  if (twoFactorEnabled() && granted.every((r) => TWO_FACTOR_ROLES.includes(r))) {
    const aal = await getAssurance();
    if (aal.current !== "aal2") {
      const back = next ? `&next=${encodeURIComponent(next)}` : "";
      // has an authenticator set up but hasn't entered a code yet → ask for it; otherwise → set one up first
      redirect(aal.next === "aal2" ? `/users/2fa?${back.slice(1)}` : `/dashboard/security?required=1${back}`);
    }
  }
  return user;
}

export const hasRole = (u: SessionUser | null, r: Role) => Boolean(u?.roles.includes(r));
