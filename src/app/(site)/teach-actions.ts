"use server";
import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured, env } from "@/lib/env";
import { allow, clientIp, LIMITS, TOO_MANY } from "@/lib/rate-limit";
import { isDisposableEmail } from "@/lib/signup-trust";
import { notifyAdmins } from "@/lib/admin-notify";

const schema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.email().max(320),
  expertise: z.string().trim().min(2).max(200),
  role: z.string().trim().max(200).optional(),
  linkedin: z.string().trim().min(1).max(300),
  message: z.string().trim().max(3000).optional(),
  website: z.string().max(0).optional(), // honeypot
});

/** "linkedin.com/in/name", "https://uk.linkedin.com/in/name/" → "https://www.linkedin.com/in/name"; null when not a LinkedIn profile. */
function linkedInProfile(raw: string): string | null {
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) return null;
  const path = url.pathname.replace(/\/+$/, "");
  return /^\/(in|pub)\/[^/]+/i.test(path) ? `https://www.linkedin.com${path}`.slice(0, 300) : null;
}

export type TeachState = { ok: boolean; error?: string } | null;

/** "Teach on FinCoursa": a subject matter expert offering to host a course. Saved with the other enquiries (Admin → Leads). */
export async function submitTeachEnquiry(_: TeachState, form: FormData): Promise<TeachState> {
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Please add your name, email, the subject you would teach and your LinkedIn profile." };
  if (!isSupabaseConfigured) return { ok: false, error: "The form isn't connected yet." };
  if (!(await allow("contact", await clientIp(), LIMITS.contact.limit, LIMITS.contact.window))) return { ok: false, error: TOO_MANY };
  if (parsed.data.website) return { ok: true }; // a bot filled the hidden field
  const d = parsed.data;
  const linkedin = linkedInProfile(d.linkedin);
  if (!linkedin) return { ok: false, error: "Please add your LinkedIn profile link, e.g. https://www.linkedin.com/in/your-name." };
  if (isDisposableEmail(d.email)) return { ok: false, error: "Please use your regular email address." };
  const country = ((await headers()).get("x-vercel-ip-country") || "").toUpperCase() || null;
  const message = [
    `Subject they would teach: ${d.expertise}`,
    d.role ? `Current role: ${d.role}` : null,
    `LinkedIn: ${linkedin}`,
    d.message ? `\n${d.message}` : null,
  ].filter(Boolean).join("\n");
  const { data: row, error } = await createAdminClient().from("contact_requests")
    .insert({ name: d.name, email: d.email, organization: d.role || null, program_type: "teach", message, country })
    .select("id").single();
  if (error) {
    console.error("[teach] enquiry", error);
    return { ok: false, error: "Something went wrong. Please try again, or email team@fincoursa.com." };
  }
  await notifyAdmins({
    kind: "teach_enquiry", ref: row.id, subject: `Teach on FinCoursa: ${d.name}`,
    heading: "Someone would like to host a course",
    body: `${d.name} (${d.email}) would like to teach on FinCoursa.\n\n${message}`,
    cta: { label: "Open Leads", url: `${env.siteUrl}/admin/leads` },
  }).catch((e) => console.error("[teach] notify", e));
  return { ok: true };
}
