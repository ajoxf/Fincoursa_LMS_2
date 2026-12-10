import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Contact details for live masterclasses: a WhatsApp number (required at registration, so we can add the
 * student to the course's WhatsApp Community) and an optional LinkedIn profile.
 */

/** "+971 50 123 4567", "00971501234567" → "+971501234567". Null when it isn't a plausible international number. */
export function normaliseWhatsApp(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let digits = s.replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (!digits.startsWith("+")) return null; // ask for the country code rather than guess it
  return /^\+[1-9]\d{6,14}$/.test(digits) ? digits : null;
}

/** Accepts "linkedin.com/in/name", "https://uk.linkedin.com/in/name/", "www.linkedin.com/in/name?x=1". */
export function normaliseLinkedIn(raw: string | null | undefined): string | null | "invalid" {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return "invalid"; }
  const host = url.hostname.toLowerCase();
  if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return "invalid";
  const path = url.pathname.replace(/\/+$/, "");
  if (!/^\/(in|pub)\/[^/]+/i.test(path)) return "invalid";
  return `https://www.linkedin.com${path}`.slice(0, 300);
}

/** True when any of these courses has live sessions (a masterclass): registration then needs a WhatsApp number. */
export async function needsContact(courseIds: string[]): Promise<boolean> {
  if (!courseIds.length) return false;
  const { data } = await createAdminClient().from("lessons").select("id").in("course_id", courseIds).eq("type", "live").limit(1);
  return Boolean(data?.length);
}
