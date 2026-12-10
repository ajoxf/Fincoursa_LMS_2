import type { Metadata } from "next";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SaveButton } from "./SaveButton";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { after } from "next/server";
import { syncEmailContact } from "@/lib/email-list";
import { normaliseLinkedIn, normaliseWhatsApp } from "@/lib/contact";

export const metadata: Metadata = { title: "Settings" };

async function save(form: FormData) {
  "use server";
  const user = await requireUser();
  const supabase = await createClient();
  const name = String(form.get("full_name") ?? "").trim().slice(0, 200);
  const country = String(form.get("country_code") ?? "").trim().toUpperCase().slice(0, 2) || null;
  const waRaw = String(form.get("whatsapp") ?? "").trim();
  const whatsapp = normaliseWhatsApp(waRaw);
  const linkedin = normaliseLinkedIn(String(form.get("linkedin") ?? ""));
  if (waRaw && !whatsapp) redirect(`/dashboard/settings?err=${encodeURIComponent("Please enter your WhatsApp number with the country code, starting with +, e.g. +971 50 123 4567.")}`);
  if (linkedin === "invalid") redirect(`/dashboard/settings?err=${encodeURIComponent("That doesn't look like a LinkedIn profile link. Use one like https://www.linkedin.com/in/your-name, or leave it blank.")}`);
  await supabase.from("profiles").update({ full_name: name, country_code: country, marketing_opt_in: form.get("marketing") === "on", whatsapp_number: whatsapp, linkedin_url: linkedin }).eq("id", user.id);
  after(() => syncEmailContact(user.id)); // keep the Resend list in step with the tick box
  const pw = String(form.get("password") ?? "");
  let pwError: string | null = null;
  if (pw.length >= 8) pwError = (await supabase.auth.updateUser({ password: pw })).error?.message ?? null;
  revalidatePath("/dashboard/settings");
  redirect(pwError ? `/dashboard/settings?err=${encodeURIComponent(`Saved, but the password wasn't changed: ${pwError}`)}` : `/dashboard/settings?saved=${pw.length >= 8 ? "password" : "1"}`);
}

export default async function SettingsPage({ searchParams }: PageProps<"/dashboard/settings">) {
  const sp = await searchParams;
  const user = await requireUser("/dashboard/settings");
  const { data: p } = await (await createClient()).from("profiles").select("full_name, country_code, marketing_opt_in, whatsapp_number, linkedin_url").eq("id", user.id).single();
  return (
    <div className="max-w-lg">
      <h1 className="text-3xl font-bold text-primary">Settings</h1>
      {sp.saved && <p role="status" className="mt-4 rounded-lg bg-success/10 p-3 text-sm text-success">{sp.saved === "password" ? "Saved. Your new password is set." : "Your settings are saved."}</p>}
      {typeof sp.err === "string" && <p role="alert" className="mt-4 rounded-lg bg-danger/10 p-3 text-sm text-danger">{sp.err}</p>}
      <form action={save} className="fc-card mt-6 grid gap-4 p-6">
        <label className="grid gap-1 text-sm font-medium">Name on certificates<input name="full_name" defaultValue={p?.full_name ?? ""} className="fc-input" /></label>
        <label className="grid gap-1 text-sm font-medium">Email<input value={user.email ?? ""} disabled className="fc-input opacity-60" /></label>
        <label className="grid gap-1 text-sm font-medium">Country (2-letter code)<input name="country_code" maxLength={2} defaultValue={p?.country_code ?? ""} className="fc-input uppercase" /></label>
        <label className="grid gap-1 text-sm font-medium">WhatsApp number (with country code)<input name="whatsapp" type="tel" autoComplete="tel" defaultValue={p?.whatsapp_number ?? ""} placeholder="+971 50 123 4567" className="fc-input" />
          <span className="text-xs font-normal text-muted">Needed for live masterclasses: we use it only to add you to the course&apos;s WhatsApp Community and for session reminders.</span></label>
        <label className="grid gap-1 text-sm font-medium">LinkedIn profile (optional)<input name="linkedin" type="url" defaultValue={p?.linkedin_url ?? ""} placeholder="https://www.linkedin.com/in/your-name" className="fc-input" /></label>
        <label className="grid gap-1 text-sm font-medium">New password<input name="password" type="password" minLength={8} autoComplete="new-password" className="fc-input" placeholder="Leave blank to keep current" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="marketing" defaultChecked={p?.marketing_opt_in} />Keep me posted on new courses, study tips and offers</label>
        <SaveButton />
      </form>
    </div>
  );
}
