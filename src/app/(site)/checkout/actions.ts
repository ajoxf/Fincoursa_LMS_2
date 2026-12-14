"use server";
import { cookies } from "next/headers";
import { REFERRAL_COOKIE, getReferralSettings, referrerFor } from "@/lib/referral";
import { creditValidDays, getCashbackSettings } from "@/lib/cashback";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { buildQuote, resolveAttribution } from "@/lib/checkout";
import { connect, gatewaysFor } from "@/lib/payments/registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { after } from "next/server";
import { allow, LIMITS, TOO_MANY } from "@/lib/rate-limit";
import { sendEnrolledForOrder, sendPaymentPending, sendReceipt } from "@/lib/email/events";
import { applyGatewayEvents } from "@/lib/payments/apply";
import { attributionFor } from "@/lib/attribution";
import { alertOrderProblem } from "@/lib/alerts";
import { notifyAdmins } from "@/lib/admin-notify";
import { testPaymentsAllowed } from "@/lib/payments/gateways/manual";
import { sellerSnapshot } from "@/lib/sellers";
import { needsContact, normaliseLinkedIn, normaliseWhatsApp } from "@/lib/contact";

export async function startCheckout(form: FormData) {
  const s = (k: string) => (String(form.get(k) ?? "").trim() || undefined);
  const user = await requireUser("/pages/paid-courses");
  if (!(await allow("checkout", user.id, LIMITS.checkout.limit, LIMITS.checkout.window))) throw new Error(TOO_MANY);
  const country = s("country")?.toUpperCase() ?? null;
  const company = s("company")?.slice(0, 200) ?? null;
  const taxId = s("tax_id")?.replace(/\s+/g, "").slice(0, 40) ?? null;
  const quote = await buildQuote({ courseSlug: s("course"), bundleSlug: s("bundle"), couponCode: s("coupon"), country, businessTaxId: taxId ?? undefined,
    userId: user.id, useCredit: s("use_credit") !== "0", priceId: s("price") || undefined });
  if (!quote) throw new Error("Item not found");

  const db = createAdminClient();

  // Already has (unexpired) access to everything in this item: never charge again
  const { data: owned } = await db.from("enrollments").select("course_id, expires_at")
    .eq("user_id", user.id).is("revoked_at", null).in("course_id", quote.item.courseIds);
  // an access option that runs longer than current access counts as an extension, so it can be bought
  const until = quote.accessUntil ? new Date(`${quote.accessUntil}T23:59:59+04:00`).getTime() : null;
  const active = (owned ?? []).filter((e) => (!e.expires_at || new Date(e.expires_at).getTime() > Date.now())
    && !(until && e.expires_at && new Date(e.expires_at).getTime() < until));
  if (quote.item.courseIds.length && active.length >= quote.item.courseIds.length) {
    redirect(quote.item.kind === "course" ? `/learn/${quote.item.slug}` : "/dashboard");
  }

  // Live masterclass: WhatsApp number required (to add them to the course community), LinkedIn optional
  if (await needsContact(quote.item.courseIds)) {
    const whatsapp = normaliseWhatsApp(s("whatsapp"));
    const linkedin = normaliseLinkedIn(s("linkedin"));
    const problem = !whatsapp ? "whatsapp" : linkedin === "invalid" ? "linkedin" : null;
    if (problem) {
      const back = new URLSearchParams({ [quote.item.kind]: quote.item.slug, contact_err: problem });
      for (const k of ["country", "coupon", "company", "tax_id", "use_credit", "price", "whatsapp", "linkedin"]) { const v = s(k); if (v) back.set(k, v.slice(0, 300)); }
      redirect(`/checkout?${back.toString()}`);
    }
    await db.from("profiles").update({ whatsapp_number: whatsapp, linkedin_url: linkedin }).eq("id", user.id);
  }

  // Paid orders: a mobile number with country code. Payment providers (Razorpay) refuse to open the payment page
  // without the customer's contact number. For a masterclass the WhatsApp number above is used.
  const phone = quote.totalMinor > 0 ? normaliseWhatsApp(s("phone") ?? s("whatsapp")) : null;
  if (quote.totalMinor > 0 && !phone) {
    const back = new URLSearchParams({ [quote.item.kind]: quote.item.slug, contact_err: "phone" });
    for (const k of ["country", "coupon", "company", "tax_id", "use_credit", "price", "phone", "whatsapp", "linkedin"]) { const v = s(k); if (v) back.set(k, v.slice(0, 300)); }
    redirect(`/checkout?${back.toString()}`);
  }

  // Pressed Pay again for the same thing (refresh, back button, second tab)? Reuse that payment, don't start a new one.
  const reused = await reusePendingOrder(user.id, quote, s("gateway"));
  if (reused) redirect(reused);

  const jar = await cookies();
  const attr = await resolveAttribution({
    refCode: jar.get("fc_ref")?.value, campaign: jar.get("fc_campaign")?.value, buyerId: user.id, couponId: quote.coupon?.id,
  });

  const source = await attributionFor(user.id).catch(() => ({ campaign_id: null, touch: null }));

  // Refer a friend: the person whose link this buyer opened earns credit (not when a partner already gets commission)
  const ref = await getReferralSettings();
  const referrer = ref.enabled && !attr?.affiliateId ? await referrerFor(jar.get(REFERRAL_COOKIE)?.value) : null;
  const referral = referrer && referrer !== user.id && quote.netPaidMinor > 0
    ? { referred_by: referrer, referral_minor: Math.round(quote.netPaidMinor * Math.max(0, Math.min(100, ref.percent)) / 100), referral_valid_days: quote.cashbackValidDays ?? creditValidDays(await getCashbackSettings()) }
    : null;

  let gatewayId: string | null = null;
  if (quote.totalMinor > 0) {
    const allowed = await gatewaysFor(country, quote.currency);
    const chosen = allowed.find((g) => g.id === s("gateway")) ?? allowed[0];
    if (!chosen) throw new Error("No payment method available");
    gatewayId = chosen.id;
  }

  const seller = await sellerSnapshot(country);
  const { data: order, error } = await db.from("orders").insert({
    user_id: user.id, currency: quote.currency,
    subtotal_minor: quote.subtotalMinor, discount_minor: quote.discountMinor + quote.foundingMinor + quote.creditMinor, tax_minor: quote.taxMinor, total_minor: quote.totalMinor,
    tax_rate: quote.taxRate, billing_country: country, coupon_id: quote.coupon?.id ?? null,
    tax_name: quote.reverseCharge ? null : quote.taxName, billing_company: company, billing_tax_id: taxId, reverse_charge: quote.reverseCharge,
    affiliate_id: attr?.affiliateId ?? null, attribution: attr?.attribution ?? null, affiliate_campaign: attr?.campaign ?? null,
    gateway: gatewayId ?? "free",
    campaign_id: source.campaign_id, touch: source.touch,
    credit_minor: quote.creditMinor, founding_discount_minor: quote.foundingMinor, cashback_minor: quote.cashbackMinor, cashback_valid_days: quote.cashbackValidDays,
    ...(referral && referral.referral_minor > 0 ? referral : {}),
    // which FinCoursa company makes this sale (India company for India, else the international entity), frozen for the invoice
    metadata: { seller, ...(phone ? { phone } : {}) },
  }).select("id, number").single();
  if (error || !order) throw new Error("Could not create order");

  await db.from("order_items").insert({
    order_id: order.id, title: quote.item.title, price_id: quote.item.priceId,
    course_id: quote.item.kind === "course" ? quote.item.id : null,
    bundle_id: quote.item.kind === "bundle" ? quote.item.id : null,
    unit_amount_minor: quote.subtotalMinor, discount_minor: quote.discountMinor + quote.foundingMinor + quote.creditMinor, quantity: 1,
  });
  if (country) await db.from("profiles").update({ country_code: country }).eq("id", user.id);

  // Free (e.g. 100% coupon): fulfil immediately
  if (quote.totalMinor === 0) {
    // the reference must be unique per order: a shared "free" made every free order after the first fail
    const { error: fErr } = await db.rpc("fulfill_order", { p_order: order.id, p_gateway_ref: `free_${order.id}` });
    if (fErr) {
      console.error("[checkout] free order not fulfilled", order.id, fErr.message);
      await alertOrderProblem(order.id, `The free enrolment could not be completed (${fErr.message}).`).catch((e) => console.error("[alert]", e));
      throw new Error("We couldn't complete your enrolment. Please try again or email team@fincoursa.com.");
    }
    after(async () => { await sendReceipt(order.id); await sendEnrolledForOrder(order.id); });
    redirect(`/checkout/success?order=${order.id}`);
  }

  const conn = await connect(gatewayId!);
  // The provider can refuse to open a payment page (e.g. currency or international payments not enabled, wrong keys).
  // Then: no crash page. The order is marked failed with the provider's reason, admins get an email, and the buyer
  // goes back to checkout with a clear message.
  const startFailed = async (reason: string) => {
    console.error("[checkout] payment could not start", order.id, gatewayId, reason);
    await db.from("orders").update({ status: "failed", metadata: { seller, ...(phone ? { phone } : {}), payment_start_error: { gateway: gatewayId, reason: reason.slice(0, 500), at: new Date().toISOString() } } }).eq("id", order.id);
    after(() => notifyAdmins({
      kind: "payment_start_failed", ref: order.id,
      subject: `Payment couldn't start: order #${order.number} (${country ?? "?"}, ${quote.currency})`,
      heading: `Order #${order.number}: the payment page didn't open`,
      body: `${user.fullName || user.email} (${user.email}) tried to pay ${(quote.totalMinor / 100).toFixed(2)} ${quote.currency} for ${quote.item.title} from ${country ?? "an unknown country"} with ${gatewayId}.\n\nThe provider refused: ${reason.slice(0, 500)}\n\nThey were not charged. Check the provider's dashboard (for Razorpay: international payments and enabled currencies), then ask them to try again.`,
      cta: { label: "Open orders", url: `${env.siteUrl}/admin/orders` },
    }).catch((e) => console.error("[checkout] alert", e)));
    const back = new URLSearchParams({ [quote.item.kind]: quote.item.slug, pay_err: "1" });
    for (const k of ["country", "coupon", "company", "tax_id", "use_credit", "price", "phone"]) { const v = s(k); if (v) back.set(k, v.slice(0, 300)); }
    redirect(`/checkout?${back.toString()}`);
  };
  if (!conn) return startFailed("This payment method isn't set up (missing keys or paused).");
  let session: Awaited<ReturnType<typeof conn.gateway.createCheckout>>;
  try {
    session = await conn.gateway.createCheckout({
    orderId: order.id, orderNumber: order.number, currency: quote.currency, totalMinor: quote.totalMinor,
    lines: [{ title: quote.item.title, amountMinor: quote.totalMinor, quantity: 1 }],
    customer: { id: user.id, email: user.email ?? "", name: user.fullName, country, phone },
    successUrl: `${env.siteUrl}/checkout/success?order=${order.id}`,
    cancelUrl: `${env.siteUrl}/checkout?${quote.item.kind}=${quote.item.slug}`,
    webhookUrl: `${env.siteUrl}/api/webhooks/payments/${conn.gateway.id}`,
  }, conn.cfg);
  } catch (e) {
    return startFailed(e instanceof Error ? e.message : String(e));
  }
  await db.from("orders").update({ gateway_session_id: session.sessionId, gateway_redirect_url: session.redirectUrl }).eq("id", order.id);
  // paying outside the site (bank transfer, payment link): email the amount, reference and a way back
  if (conn.gateway.custom) after(() => sendPaymentPending(order.id, conn.gateway.custom!.label || conn.gateway.name, conn.gateway.custom!.instructions));
  redirect(session.redirectUrl);
}

/**
 * A pending order from the last 20 minutes for the same item, amount and provider: first ask the provider
 * whether it was actually paid (then show success), otherwise send the buyer back to the same payment page.
 */
async function reusePendingOrder(userId: string, quote: NonNullable<Awaited<ReturnType<typeof buildQuote>>>, gatewayChoice?: string): Promise<string | null> {
  if (quote.totalMinor <= 0) return null;
  const db = createAdminClient();
  const since = new Date(Date.now() - 20 * 60_000).toISOString();
  const { data: pending } = await db.from("orders")
    .select("id, gateway, gateway_session_id, gateway_redirect_url, total_minor, currency, order_items(course_id, bundle_id)")
    .eq("user_id", userId).eq("status", "pending").gte("created_at", since).order("created_at", { ascending: false }).limit(5);
  const itemKey = quote.item.kind === "course" ? "course_id" : "bundle_id";
  const match = (pending ?? []).find((o) =>
    o.total_minor === quote.totalMinor && o.currency === quote.currency && o.gateway_redirect_url &&
    (!gatewayChoice || gatewayChoice === o.gateway) &&
    (o.order_items ?? []).some((i) => i[itemKey] === quote.item.id));
  if (!match) return null;
  const conn = await connect(match.gateway);
  if (!conn) return null;
  if (conn.gateway.verify && match.gateway_session_id) {
    try {
      const events = await conn.gateway.verify({ orderId: match.id, sessionId: match.gateway_session_id }, conn.cfg);
      if (events.length && (await applyGatewayEvents(match.gateway, events))) return `/checkout/success?order=${match.id}`;
    } catch { /* provider unreachable: fall back to the stored payment page */ }
  }
  // payment-link providers show our own pay page; others go back to the provider's page
  if (match.gateway.startsWith("custom-")) return `/checkout/pay/${match.id}`;
  return match.gateway === "manual" ? `/checkout/success?order=${match.id}` : match.gateway_redirect_url;
}

/** Test gateway only: simulate a successful payment. */
export async function simulatePayment(orderId: string) {
  const user = await requireUser();
  if (!testPaymentsAllowed()) throw new Error("Test payments are disabled");
  const db = createAdminClient();
  const { data: order } = await db.from("orders").select("user_id, gateway").eq("id", orderId).single();
  if (!order || order.user_id !== user.id || order.gateway !== "manual") throw new Error("Not allowed");
  await db.rpc("fulfill_order", { p_order: orderId, p_gateway_ref: `manual_${orderId}` });
  after(() => sendReceipt(orderId));
  redirect(`/checkout/success?order=${orderId}`);
}
