import Link from "next/link";
import type { Metadata } from "next";
import { headers, cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { buildQuote } from "@/lib/checkout";
import { gatewaysFor } from "@/lib/payments/registry";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { ALL_COUNTRIES, countryName, formatDate, nowIso } from "@/lib/format";
import { PayButton } from "./PayButton";
import { startCheckout } from "./actions";
import { accessLabel, getBundle, getCourse } from "@/lib/catalog";
import { needsContact } from "@/lib/contact";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

// Most common first, then every country A–Z
const TOP = ["AE", "SA", "IN", "GB", "US", "QA", "KW", "BH", "OM", "EG", "PK", "SG"];
const COUNTRIES: [string, string][] = [
  ...TOP.map((c) => [c, countryName(c)] as [string, string]),
  ...ALL_COUNTRIES.filter(([c]) => !TOP.includes(c)),
];

export default async function CheckoutPage({ searchParams }: PageProps<"/checkout">) {
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const courseSlug = one("course");
  const bundleSlug = one("bundle");
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]).toString();
  const user = await requireUser(`/checkout?${qs}`);

  const h = await headers();
  const { data: profile } = await (await createClient()).from("profiles").select("country_code, whatsapp_number, linkedin_url").eq("id", user.id).maybeSingle();
  const country = (one("country") ?? profile?.country_code ?? h.get("x-vercel-ip-country") ?? "AE").toUpperCase();

  const company = one("company") ?? "";
  const taxId = one("tax_id") ?? "";
  const useCredit = one("use_credit") !== "0";
  const priceId = one("price") || undefined;
  const quote = await buildQuote({ courseSlug, bundleSlug, couponCode: one("coupon"), country, businessTaxId: taxId || undefined, userId: user.id, useCredit, priceId });
  // what the buyer gets: live sessions, a fixed access period, or lifetime access
  const detail = courseSlug ? await getCourse(courseSlug) : null;
  const bundle = !courseSlug && bundleSlug ? await getBundle(bundleSlug) : null;
  if (!quote) notFound();
  const accessText = quote.accessUntil ? `Access until ${formatDate(quote.accessUntil, "long")}`
    : detail?.liveSessions.length ? `${detail.liveSessions.length} live sessions + recordings`
    : accessLabel(detail ? [detail.access_days] : bundle ? bundle.courses.map((c) => c.accessDays) : []);
  // the standard price and any access options (e.g. "through June 2027"), for the chooser
  const choices = detail?.price && detail.options?.length ? [detail.price, ...detail.options] : [];

  // Already own everything in this item? Go straight to learning.
  const { data: owned } = await (await createClient())
    .from("enrollments").select("course_id, expires_at").eq("user_id", user.id).is("revoked_at", null).in("course_id", quote.item.courseIds);
  // expired access can be bought again (renewal)
  // an access option that runs longer than current access counts as an extension, so it can be bought
  const until = quote.accessUntil ? `${quote.accessUntil}T23:59:59+04:00` : null;
  const activeOwned = (owned ?? []).filter((e) => (!e.expires_at || e.expires_at > nowIso()) && !(until && e.expires_at && e.expires_at < until));
  if (quote.item.courseIds.length && activeOwned.length >= quote.item.courseIds.length) {
    redirect(quote.item.kind === "course" ? `/learn/${quote.item.slug}` : "/dashboard");
  }

  // live masterclasses: a WhatsApp number (required) to add the student to the course community, LinkedIn optional
  const contactNeeded = await needsContact(quote.item.courseIds);
  const contactErr = one("contact_err");
  // mobile number for the payment provider: what they typed, else the one from their last order, else their WhatsApp number
  const { data: lastOrder } = quote.totalMinor > 0 && !contactNeeded
    ? await (await createClient()).from("orders").select("metadata").eq("user_id", user.id).not("metadata->>phone", "is", null)
      .order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const savedPhone = (lastOrder?.metadata as { phone?: string } | null)?.phone ?? profile?.whatsapp_number ?? "";
  const gateways = quote.totalMinor > 0 ? await gatewaysFor(country, quote.currency) : [];
  const ref = (await cookies()).get("fc_ref")?.value;
  const m = (n: number) => formatMoney(n, quote.currency);

  const field = "w-full rounded-lg bg-surface px-4 py-3.5 text-[15px] text-ink focus:outline-2 focus:outline-accent";
  return (
    <section className="bg-surface">
      <div className="fc-container grid gap-8 py-16 lg:grid-cols-[1fr_400px] lg:py-24">
        <div className="grid content-start gap-6">
          <div>
            <span className="fc-pill">Checkout</span>
            <h1 className="fc-h2 mt-4 text-ink">Complete your enrollment</h1>
          </div>

          <form className="grid gap-4 rounded-2xl bg-white p-6 md:p-8" method="get">
            <p className="text-sm font-medium uppercase tracking-[0.14em] text-ink">1 · Billing details</p>
            {courseSlug && <input type="hidden" name="course" value={courseSlug} />}
            {bundleSlug && <input type="hidden" name="bundle" value={bundleSlug} />}
            {choices.length > 0 && (
              <fieldset className="grid gap-2">
                <legend className="mb-1.5 text-sm text-ink/80">Access</legend>
                {choices.map((c) => {
                  const picked = (quote.item.priceId === c.id);
                  return (
                    <label key={c.id} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-line p-4 text-[15px] text-ink has-[:checked]:border-ink">
                      <span className="flex items-center gap-3">
                        <input type="radio" name="price" value={c.access_until ? c.id : ""} defaultChecked={picked} className="accent-black" />
                        <span>{c.access_until ? (c.label || `Access until ${formatDate(c.access_until, "long")}`) : accessLabel([detail!.access_days])}
                          {c.access_until && <span className="block text-xs text-muted">Access until {formatDate(c.access_until, "long")}</span>}</span>
                      </span>
                      <span className="font-semibold">{formatMoney(c.amount_minor, c.currency)}</span>
                    </label>
                  );
                })}
                <p className="text-xs text-muted">Choose an option, then press Update total.</p>
              </fieldset>
            )}
            <label className="grid gap-1.5 text-sm text-ink/80">Billing country
              <select name="country" defaultValue={country} className={field}>
                {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                {!COUNTRIES.some(([c]) => c === country) && <option value={country}>{country}</option>}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm text-ink/80">Coupon code
              <span className="flex gap-2"><input name="coupon" defaultValue={one("coupon")} placeholder="Enter code" className={field} /><button className="fc-btn fc-btn-outline !min-w-0 text-ink">Apply</button></span>
            </label>
            <details className="rounded-lg border border-line p-4" open={Boolean(company || taxId)}>
              <summary className="cursor-pointer text-sm text-ink">Buying for a business? Add company and tax details</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm text-ink/80">Company name<input name="company" defaultValue={company} className={field} /></label>
                <label className="grid gap-1.5 text-sm text-ink/80">VAT / GST number<input name="tax_id" defaultValue={taxId} className={field} /></label>
              </div>
              <p className="mt-2 text-xs text-muted">Shown on your tax invoice. In countries with reverse charge (EU, UK and others), registered businesses pay the price without VAT.</p>
            </details>
            {quote.creditAvailableMinor > 0 && (
              <div className="grid gap-1 rounded-lg border border-line p-4 text-sm text-ink">
                <span className="font-medium">You have {m(quote.creditAvailableMinor)} FinCoursa credit</span>
                {quote.creditNote ? <span className="text-muted">{quote.creditNote}</span> : (
                  <label className="flex items-center gap-2">
                    <input type="hidden" name="use_credit" value="0" />
                    <input type="checkbox" name="use_credit" value="1" defaultChecked={useCredit} className="accent-black" />
                    Use my credit on this order
                  </label>
                )}
              </div>
            )}
            <button className="justify-self-start text-sm text-ink underline underline-offset-4">Update total</button>
            {quote.couponError && <p className="text-sm text-danger">{quote.couponError}</p>}
            {quote.coupon && <p className="text-sm text-success">Code {quote.coupon.code} applied.</p>}
            {quote.foundingNote && <p className="text-sm text-muted">{quote.foundingNote}</p>}
          </form>

          <form action={startCheckout} className="grid gap-4 rounded-2xl bg-white p-6 md:p-8">
            <p className="text-sm font-medium uppercase tracking-[0.14em] text-ink">2 · Payment</p>
            {one("pay_err") === "1" && (
              <p role="alert" className="rounded-lg bg-danger/10 p-4 text-sm text-danger">
                We couldn&apos;t open the payment page, and you have not been charged. Please try again in a moment{gateways.length > 1 ? " or choose another payment method" : ""}. If it keeps happening, email team@fincoursa.com and we&apos;ll help you enrol. Our team has been notified.
              </p>
            )}
            <input type="hidden" name="course" value={courseSlug ?? ""} />
            <input type="hidden" name="bundle" value={bundleSlug ?? ""} />
            <input type="hidden" name="coupon" value={quote.coupon?.code ?? ""} />
            <input type="hidden" name="country" value={country} />
            <input type="hidden" name="company" value={company} />
            <input type="hidden" name="tax_id" value={taxId} />
            <input type="hidden" name="use_credit" value={useCredit ? "1" : "0"} />
            <input type="hidden" name="price" value={quote.accessUntil ? quote.item.priceId : ""} />
            {contactNeeded && (
              <fieldset className="grid gap-3 rounded-lg border border-line p-4">
                <legend className="px-1 text-sm font-medium text-ink">Your contact details for the masterclass</legend>
                <label className="grid gap-1.5 text-sm text-ink/80">WhatsApp number (with country code)
                  <input name="whatsapp" type="tel" required autoComplete="tel" inputMode="tel" defaultValue={one("whatsapp") ?? profile?.whatsapp_number ?? ""}
                    placeholder="+971 50 123 4567" pattern="\s*(\+|00)[0-9][0-9\s\(\)\.\-]{6,22}" title="Start with + and your country code, e.g. +971 50 123 4567" className={field} />
                </label>
                <label className="grid gap-1.5 text-sm text-ink/80">LinkedIn profile <span className="text-xs text-muted">(optional)</span>
                  <input name="linkedin" type="url" inputMode="url" defaultValue={one("linkedin") ?? profile?.linkedin_url ?? ""} placeholder="https://www.linkedin.com/in/your-name" className={field} />
                </label>
                {(contactErr === "whatsapp" || contactErr === "phone") && <p role="alert" className="text-sm text-danger">Please enter your WhatsApp number with the country code, starting with +, e.g. +971 50 123 4567.</p>}
                {contactErr === "linkedin" && <p role="alert" className="text-sm text-danger">That doesn&apos;t look like a LinkedIn profile link. Use one like https://www.linkedin.com/in/your-name, or leave it blank.</p>}
                <p className="text-xs text-muted">We use your WhatsApp number only to add you to the course&apos;s WhatsApp Community and for session reminders. You can change these details in Settings.</p>
              </fieldset>
            )}
            {quote.totalMinor > 0 && gateways.length > 0 && !contactNeeded && (
              <label className="grid gap-1.5 text-sm text-ink/80">Mobile number (with country code)
                <input name="phone" type="tel" required autoComplete="tel" inputMode="tel" defaultValue={one("phone") ?? savedPhone}
                  placeholder="+971 50 123 4567" pattern="\s*(\+|00)[0-9][0-9\s\(\)\.\-]{6,22}" title="Start with + and your country code, e.g. +971 50 123 4567" className={field} />
                {contactErr === "phone" && <span role="alert" className="text-sm text-danger">Please enter your mobile number with the country code, starting with +, e.g. +971 50 123 4567.</span>}
                <span className="text-xs text-muted">Required by the payment provider to process your payment.</span>
              </label>
            )}
            {quote.totalMinor === 0 ? (
              <PayButton>Complete enrollment</PayButton>
            ) : gateways.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface p-4 text-sm"><p className="text-base font-semibold">Enrolment opens soon</p><p className="mt-1 text-muted">Online payment is being switched on. We&apos;ll email you as soon as you can enrol. Questions? <a href="/pages/contact-us" className="underline">Contact us</a>.</p></div>
            ) : (
              <>
                <fieldset className="grid gap-2">
                  <legend className="sr-only">Payment method</legend>
                  {gateways.map((g, i) => (
                    <label key={g.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-line p-4 text-[15px] text-ink has-[:checked]:border-ink">
                      <input type="radio" name="gateway" value={g.id} defaultChecked={i === 0} className="accent-black" />{g.label}
                    </label>
                  ))}
                </fieldset>
                <PayButton>Pay {m(quote.totalMinor)}</PayButton>
                <p className="text-xs text-muted">Card details are entered on the payment provider&apos;s secure page. We never see or store them.</p>
              </>
            )}
            <p className="text-xs text-muted">By continuing you agree to our <Link href="/pages/terms-conditions" target="_blank" className="underline">Terms &amp; Conditions</Link> and <Link href="/pages/privacy-policy" target="_blank" className="underline">Privacy Policy</Link>.</p>
            {ref && <p className="text-xs text-muted">Referred by partner {ref}.</p>}
          </form>
        </div>

        <aside className="self-start rounded-2xl bg-white p-6 md:p-8">
          <p className="text-sm font-medium uppercase tracking-[0.14em] text-ink">Order summary</p>
          <p className="mt-4 text-2xl font-normal leading-snug tracking-tight text-ink">{quote.item.title}</p>
          <p className="mt-1 text-sm text-muted">{quote.item.kind === "bundle" ? `Bundle · ${quote.item.courseIds.length} courses` : "Course"} · {accessText}</p>
          <dl className="mt-6 grid gap-3 text-[15px] text-ink">
            <div className="flex justify-between"><dt>Price</dt><dd>{m(quote.subtotalMinor)}</dd></div>
            {quote.discountMinor > 0 && <div className="flex justify-between text-success"><dt>Discount ({quote.coupon?.code})</dt><dd>−{m(quote.discountMinor)}</dd></div>}
            {quote.foundingMinor > 0 && <div className="flex justify-between text-success"><dt>Founding member discount</dt><dd>−{m(quote.foundingMinor)}</dd></div>}
            {quote.creditMinor > 0 && <div className="flex justify-between text-success"><dt>FinCoursa credit</dt><dd>−{m(quote.creditMinor)}</dd></div>}
            {quote.taxMinor > 0 && (
              <div className="flex justify-between text-muted">
                <dt>{quote.taxName ?? quote.taxLabel} ({+(quote.taxRate * 100).toFixed(1)}%){quote.pricesIncludeTax ? " included" : " added"}</dt><dd>{m(quote.taxMinor)}</dd>
              </div>
            )}
            {quote.reverseCharge && (
              <div className="flex justify-between text-muted"><dt>{quote.taxLabel} reverse charge</dt><dd>{m(0)}</dd></div>
            )}
            <div className="mt-2 flex items-baseline justify-between border-t border-ink pt-4"><dt className="font-medium">Total</dt><dd className="text-3xl font-bold tracking-tight">{m(quote.totalMinor)}</dd></div>
          </dl>
          {quote.cashbackMinor > 0 && (
            <p className="mt-4 rounded-lg bg-accent/30 px-4 py-3 text-sm text-ink">
              You&apos;ll earn <strong>{m(quote.cashbackMinor)}</strong> credit{quote.cashbackLabel?.endsWith("%") ? ` (${quote.cashbackLabel} cashback)` : ""} to use on a future purchase
              {quote.cashbackRedeemBy ? `, usable until ${formatDate(quote.cashbackRedeemBy, "long")}` : quote.cashbackValidDays ? `, valid for ${quote.cashbackValidDays} days` : ""}.
              {quote.cashbackReviewPct && (
                <span className="mt-2 block">Get it to <strong>{quote.cashbackReviewPct}%</strong>: share feedback and a review from your dashboard after you&apos;ve used it.</span>
              )}
              <span className="mt-1 block text-xs text-ink/70">Cashback is FinCoursa credit only, not cash. It can&apos;t be withdrawn, refunded or transferred.</span>
            </p>
          )}
          <p className="mt-4 text-xs text-muted">A receipt and tax invoice are emailed after payment.</p>
        </aside>
      </div>
    </section>
  );
}
