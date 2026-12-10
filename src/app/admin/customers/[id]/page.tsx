import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/money";
import { ALL_COUNTRIES, countryName, formatDate, nowMs } from "@/lib/format";
import { Card, Progress, Stat } from "@/components/dash/Stat";
import { deleteAccount, deleteBlockers, grantCourse, removeAccess, restoreAccess, setAccessUntil, setBlocked, setTeamAccess, updateStudentProfile } from "../actions";
import { trustFlags } from "@/lib/signup-trust";
import { grantReviewBonus, hideReview, rejectReview } from "../../credit/actions";
import { getCashbackSettings } from "@/lib/cashback";

export const metadata: Metadata = { title: "Customer" };

const statusLabel: Record<string, string> = { paid: "Paid", pending: "Pending", failed: "Failed", cancelled: "Cancelled", refunded: "Refunded", partially_refunded: "Partly refunded" };
const sourceLabel: Record<string, string> = { purchase: "Bought", bundle: "Programme", free: "Free", admin: "Given by staff", organization: "Organisation", migration: "From Thinkific" };

/* eslint-disable @typescript-eslint/no-explicit-any */
export default async function CustomerPage({ params, searchParams }: PageProps<"/admin/customers/[id]">) {
  const me = await requireRole(["admin", "finance", "support"], "/admin/customers");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sp = await searchParams;
  const cb = await getCashbackSettings();
  const db = createAdminClient();
  const [{ data: s }, { data: enr }, { data: orders }, { data: certs }, { data: courses }] = await Promise.all([
    db.from("admin_students").select("*").eq("id", id).maybeSingle(),
    db.from("enrollments").select("id, course_id, source, enrolled_at, expires_at, revoked_at, progress_pct, completed_at, last_activity_at, course:courses(title, slug)")
      .eq("user_id", id).order("enrolled_at", { ascending: false }),
    db.from("orders").select("id, number, status, currency, total_minor, refunded_minor, created_at, paid_at, gateway, order_items(title)")
      .eq("user_id", id).order("created_at", { ascending: false }),
    db.from("certificates").select("id, serial, issued_at, course:courses(title)").eq("user_id", id).order("issued_at", { ascending: false }),
    db.from("courses").select("id, title, status").neq("status", "archived").order("sort_order"),
  ]);
  if (!s) notFound();
  const { data: contact } = await db.from("profiles").select("whatsapp_number, linkedin_url").eq("id", id).maybeSingle();
  const { data: authUser } = await db.auth.admin.getUserById(id);
  const au = authUser?.user;
  const flags = trustFlags({ ...s, email_confirmed_at: au ? au.email_confirmed_at ?? null : undefined, banned_until: au?.banned_until });
  const blocked = flags.some((f) => f.key === "blocked");
  const isStaff = (s.roles ?? []).some((r: string) => r !== "student");
  const { data: reviews } = await db.from("course_reviews").select("id, order_id, rating, feedback, review, can_publish, status, created_at").eq("user_id", id);
  const reviewFor = new Map((reviews ?? []).map((r) => [r.order_id, r]));
  // cashback and credit: every grant, and where it was spent
  const { data: grants } = await db.from("credit_grants")
    .select("id, currency, amount_minor, remaining_minor, source, note, expires_at, revoked_at, created_at").eq("user_id", id).order("created_at", { ascending: false });
  const { data: spentCredit } = (grants ?? []).length
    ? await db.from("credit_redemptions").select("grant_id, amount_minor, reversed_at, created_at, order:orders(number)").in("grant_id", (grants ?? []).map((g) => g.id))
    : { data: [] };
  const canEdit = me.roles.includes("admin") || me.roles.includes("support");
  const now = nowMs();
  const active = (enr ?? []).filter((e: any) => !e.revoked_at && (!e.expires_at || new Date(e.expires_at).getTime() > now));
  const has = new Set(active.map((e: any) => e.course_id));
  const spent: Record<string, number> = {};
  for (const o of orders ?? []) if (["paid", "partially_refunded", "refunded"].includes(o.status)) spent[o.currency] = (spent[o.currency] ?? 0) + o.total_minor - (o.refunded_minor ?? 0);
  const spentText = Object.entries(spent).filter(([, v]) => v > 0).map(([c, v]) => formatMoney(v, c)).join(" · ") || "—";
  const today = new Date(now).toISOString().slice(0, 10);
  const isAdmin = me.roles.includes("admin");
  const liveGrant = (g: { revoked_at: string | null; remaining_minor: number; expires_at: string | null }) =>
    !g.revoked_at && g.remaining_minor > 0 && (!g.expires_at || new Date(g.expires_at).getTime() > now);
  const usedFor = new Map<string, string[]>();
  for (const r of (spentCredit ?? []) as any[]) if (!r.reversed_at && r.order?.number) usedFor.set(r.grant_id, [...(usedFor.get(r.grant_id) ?? []), `#${r.order.number}`]);
  const creditTotals = new Map<string, { earned: number; used: number; left: number; expired: number }>();
  for (const g of grants ?? []) {
    const t = creditTotals.get(g.currency) ?? { earned: 0, used: 0, left: 0, expired: 0 };
    if (!g.revoked_at) {
      t.earned += Number(g.amount_minor);
      t.used += Number(g.amount_minor) - Number(g.remaining_minor);
      if (liveGrant(g)) t.left += Number(g.remaining_minor); else t.expired += Number(g.remaining_minor);
    }
    creditTotals.set(g.currency, t);
  }
  const blockers = isAdmin ? (me.id === id ? ["This is your own account."] : await deleteBlockers(id)) : [];

  return (
    <div className="grid gap-6">
      <div>
        <Link href="/admin/customers" className="text-sm text-muted hover:underline">← All customers</Link>
        <h1 className="mt-2 text-3xl font-bold text-primary">{s.full_name || s.email}</h1>
        <p className="mt-1 text-sm text-muted">
          <a href={`mailto:${s.email}`} className="underline">{s.email}</a>
          {s.country_code && ` · ${countryName(s.country_code)}`} · joined {formatDate(s.created_at, "long")}
          {s.last_sign_in_at && ` · last signed in ${formatDate(s.last_sign_in_at)}`}
        </p>
        {(contact?.whatsapp_number || contact?.linkedin_url) && (
          <p className="mt-1 text-sm text-muted">
            {contact.whatsapp_number && <>WhatsApp <a href={`https://wa.me/${contact.whatsapp_number.replace("+", "")}`} target="_blank" rel="noopener noreferrer" className="underline">{contact.whatsapp_number}</a></>}
            {contact.whatsapp_number && contact.linkedin_url && " · "}
            {contact.linkedin_url && <a href={contact.linkedin_url} target="_blank" rel="noopener noreferrer" className="underline">LinkedIn profile</a>}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {(s.roles ?? []).map((r: string) => <span key={r} className="rounded-full bg-surface px-2.5 py-0.5 capitalize">{r}</span>)}
          <span className={`rounded-full px-2.5 py-0.5 ${s.marketing_opt_in ? "bg-success/15 text-success" : "bg-surface text-muted"}`}>
            {s.marketing_opt_in ? "Receives updates" : "No updates"}
          </span>
          {flags.map((f) => (
            <span key={f.key} title={f.hint} className={`rounded-full px-2.5 py-0.5 font-medium ${f.tone === "bad" ? "bg-danger/10 text-danger" : f.tone === "warn" ? "bg-warning/15 text-warning" : "bg-success/15 text-success"}`}>{f.label}</span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Courses with access" value={active.length} />
        <Stat label="Completed" value={s.completed_courses} />
        <Stat label="Total spent" value={<span className="text-xl">{spentText}</span>} hint="after refunds" />
        <Stat label="Last studied" value={<span className="text-xl">{s.last_activity_at ? formatDate(s.last_activity_at) : "—"}</span>} />
      </div>

      <Card title="Courses">
        {!(enr ?? []).length ? <p className="text-sm text-muted">Not enrolled in any course yet.</p> : (
          <ul className="divide-y divide-line">
            {(enr ?? []).map((e: any) => {
              const expired = e.expires_at && new Date(e.expires_at).getTime() <= now;
              const state = e.revoked_at ? { t: "Access removed", c: "text-danger" } : expired ? { t: `Expired ${formatDate(e.expires_at)}`, c: "text-warning" }
                : e.expires_at ? { t: `Access until ${formatDate(e.expires_at)}`, c: "text-ink" } : { t: "Lifetime access", c: "text-ink" };
              return (
                <li key={e.id} className="grid gap-3 py-4 md:grid-cols-[1.4fr_1fr_1fr] md:items-center">
                  <div className="min-w-0">
                    <Link href={`/courses/${e.course?.slug}`} className="font-medium text-ink hover:underline">{e.course?.title}</Link>
                    <p className="text-xs text-muted">{sourceLabel[e.source] ?? e.source} · enrolled {formatDate(e.enrolled_at)}{e.last_activity_at ? ` · last studied ${formatDate(e.last_activity_at)}` : ""}</p>
                  </div>
                  <div>
                    <Progress pct={Number(e.progress_pct)} />
                    {e.completed_at && <p className="mt-1 text-xs text-success">Completed {formatDate(e.completed_at)}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm md:justify-end">
                    <span className={state.c}>{state.t}</span>
                    {canEdit && (
                      <details className="relative">
                        <summary className="cursor-pointer list-none text-sm underline">Change…</summary>
                        <div className="absolute left-0 z-10 mt-2 grid w-64 gap-3 rounded-card border border-line bg-white p-3 shadow-lg md:left-auto md:right-0">
                          <form action={setAccessUntil.bind(null, id, e.id)} className="grid gap-2 text-xs">
                            <label className="grid gap-1">Access until
                              <input type="date" name="until" min={today} defaultValue={e.expires_at?.slice(0, 10) ?? ""} className="fc-input !py-1.5" />
                            </label>
                            <label className="flex items-center gap-2"><input type="checkbox" name="lifetime" defaultChecked={!e.expires_at} /> Lifetime access</label>
                            <button className="rounded-md bg-ink px-3 py-1.5 text-white">Save access</button>
                          </form>
                          {e.revoked_at
                            ? <form action={restoreAccess.bind(null, id, e.id)}><button className="text-xs text-success underline">Restore access</button></form>
                            : <form action={removeAccess.bind(null, id, e.id)}><button className="text-xs text-danger underline">Remove access to this course</button></form>}
                        </div>
                      </details>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {canEdit && (
        <Card title="Give access to a course">
          <form action={grantCourse.bind(null, id)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_auto] lg:items-end">
            <label className="grid gap-1 text-sm font-medium">Course
              <select name="course_id" required className="fc-input" defaultValue="">
                <option value="" disabled>Choose a course…</option>
                {(courses ?? []).filter((c) => !has.has(c.id)).map((c) => <option key={c.id} value={c.id}>{c.title}{c.status !== "published" ? " (draft)" : ""}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">Access until (blank = lifetime)
              <input type="date" name="until" min={today} className="fc-input" />
            </label>
            <button className="fc-btn fc-btn-primary !min-w-0 !px-5 !py-2.5">Give access</button>
            <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3">
              <input type="checkbox" name="notify" defaultChecked /> Email {s.full_name?.split(" ")[0] || "them"} a link to the course
            </label>
          </form>
          <p className="mt-3 text-xs text-muted">No payment is taken. Use this for scholarships, support cases or corporate seats. Every change is logged.</p>
        </Card>
      )}

      {typeof sp.ok === "string" && <p className="rounded-lg bg-success/10 p-3 text-sm text-success">{sp.ok}</p>}
      {typeof sp.err === "string" && <p className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{sp.err}</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Orders">
          {!(orders ?? []).length ? <p className="text-sm text-muted">No orders.</p> : (
            <ul className="divide-y divide-line text-sm">
              {(orders ?? []).map((o: any) => (
                <li key={o.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                  <span className="min-w-0">
                    <a href={`/api/invoices/${o.id}`} className="font-medium underline">#{o.number}</a> · {o.order_items?.map((i: any) => i.title).join(", ")}
                    <span className="block text-xs text-muted">{formatDate(o.paid_at ?? o.created_at)} · {statusLabel[o.status] ?? o.status} · {o.gateway}</span>
                  </span>
                  <span className="tabular-nums">{formatMoney(o.total_minor, o.currency)}</span>
                  {o.status === "paid" && cb.review_bonus_pct && me.roles.some((r: string) => r === "admin" || r === "finance") && (() => {
                    const r = reviewFor.get(o.id);
                    const here = `/admin/customers/${id}`;
                    return (
                      <div className="w-full">
                        {r && (
                          <div className="mt-1 grid gap-2 rounded-lg bg-surface p-3 text-xs">
                            <p className="font-semibold">
                              Review {"★".repeat(r.rating)}<span className="text-muted">{"★".repeat(5 - r.rating)}</span> · {formatDate(r.created_at)} ·{" "}
                              <span className={r.status === "approved" ? "text-success" : r.status === "rejected" ? "text-danger" : "text-warning"}>
                                {r.status === "approved" ? "Approved, credit added" : r.status === "rejected" ? "Rejected" : "Waiting for you"}
                              </span>
                            </p>
                            <p className="whitespace-pre-line"><span className="text-muted">Feedback (private): </span>{r.feedback}</p>
                            <p className="whitespace-pre-line"><span className="text-muted">Review{r.can_publish ? " (OK to publish)" : " (not published)"}: </span>{r.review}</p>
                          </div>
                        )}
                        <form className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                          {(!r || r.status === "pending") && (
                            <button formAction={grantReviewBonus.bind(null, o.id, here)} className="text-xs font-semibold underline">
                              {r ? `Approve and top up cashback to ${cb.review_bonus_pct}%` : `No review sent on the site yet. Give the ${cb.review_bonus_pct}% review cashback anyway`}
                            </button>
                          )}
                          {r?.status === "pending" && <button formAction={rejectReview.bind(null, o.id, here)} className="text-xs text-danger underline">Reject</button>}
                          {r?.status === "approved" && r.can_publish && <button formAction={hideReview.bind(null, r.id, here)} className="text-xs underline">Hide from course page</button>}
                        </form>
                      </div>
                    );
                  })()}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Certificates">
          {!(certs ?? []).length ? <p className="text-sm text-muted">No certificates yet.</p> : (
            <ul className="divide-y divide-line text-sm">
              {(certs ?? []).map((c: any) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <Link href={`/certificates/${c.serial}`} className="underline">{c.course?.title}</Link>
                  <span className="text-xs text-muted">{formatDate(c.issued_at)} · {c.serial}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Cashback & credit">
        {!(grants ?? []).length ? <p className="text-sm text-muted">No cashback or credit yet.</p> : (
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[...creditTotals].map(([c, t]) => (
                <div key={c} className="contents">
                  <Stat label={`Earned (${c})`} value={<span className="text-xl">{formatMoney(t.earned, c)}</span>} />
                  <Stat label="Used at checkout" value={<span className="text-xl">{formatMoney(t.used, c)}</span>} />
                  <Stat label="Available now" value={<span className="text-xl">{formatMoney(t.left, c)}</span>} />
                  <Stat label="Expired" value={<span className="text-xl">{formatMoney(t.expired, c)}</span>} />
                </div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr><th className="py-2 pr-3">Reason</th><th className="pr-3">Amount</th><th className="pr-3">Left</th><th className="pr-3">Used on</th><th className="pr-3">Expires</th><th className="pr-3">Added</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(grants ?? []).map((g) => (
                    <tr key={g.id} className={liveGrant(g) ? "" : "text-muted"}>
                      <td className="py-2 pr-3">{g.note ?? g.source}{g.revoked_at ? " · cancelled" : !liveGrant(g) && g.remaining_minor > 0 ? " · expired" : ""}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatMoney(g.amount_minor, g.currency)}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatMoney(g.remaining_minor, g.currency)}</td>
                      <td className="py-2 pr-3">{usedFor.get(g.id)?.join(", ") ?? "—"}</td>
                      <td className="py-2 pr-3">{g.expires_at ? formatDate(g.expires_at) : "Never"}</td>
                      <td className="py-2 pr-3">{formatDate(g.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {me.roles.some((r: string) => r === "admin" || r === "finance") && (
          <p className="mt-3 text-xs text-muted">To add or remove credit, use <Link href="/admin/credit" className="underline">Cashback &amp; credit</Link>.</p>
        )}
      </Card>

      {canEdit && (
        <Card title="Profile">
          <form action={updateStudentProfile.bind(null, id)} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_auto] lg:items-end">
            <label className="grid gap-1 text-sm font-medium">Name (as on certificates)<input name="full_name" defaultValue={s.full_name ?? ""} className="fc-input" /></label>
            <label className="grid gap-1 text-sm font-medium">Country
              <select name="country_code" defaultValue={s.country_code ?? ""} className="fc-input">
                <option value="">—</option>{ALL_COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
              </select>
            </label>
            <button className="fc-btn fc-btn-outline !min-w-0 !px-5 !py-2.5 text-ink">Save profile</button>
            {s.marketing_opt_in && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3">
                <input type="checkbox" name="unsubscribe" /> Stop updates (when the customer asks)
              </label>
            )}
          </form>
          <p className="mt-3 text-xs text-muted">The email address is the customer&apos;s login, so they change it themselves in Settings.</p>
        </Card>
      )}

      {(flags.some((f) => f.tone !== "good") || blocked) && (
        <div id="trust" className="scroll-mt-24">
          <Card title="Is this a real customer?">
            <div className="grid gap-3 text-sm">
              <ul className="grid gap-1">
                {flags.filter((f) => f.tone !== "good" || f.key === "paid").map((f) => <li key={f.key}><span className="font-medium">{f.label}:</span> <span className="text-muted">{f.hint}</span></li>)}
              </ul>
              {isAdmin && me.id !== id && (blocked || !isStaff) && (
                <form action={setBlocked.bind(null, id, !blocked)} className="grid gap-2">
                  <p className="text-muted">
                    {blocked
                      ? "This account is blocked: it can't sign in and gets no marketing emails. Its orders and history are kept."
                      : "Spam or fake? Blocking stops it signing in and takes it off the marketing list. Nothing is deleted, and you can unblock it any time."}
                  </p>
                  <div>
                    <button className={`rounded-full border px-4 py-2 text-xs font-semibold ${blocked ? "border-line hover:border-ink" : "border-danger text-danger hover:bg-danger/5"}`}>
                      {blocked ? "Unblock account" : "Block account"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </Card>
        </div>
      )}

      {me.roles.includes("admin") && me.id !== id && !(s.roles ?? []).includes("admin") && (
        <Card title="Staff access">
          <form action={setTeamAccess.bind(null, id, !(s.roles ?? []).includes("support"))} className="grid gap-3 text-sm">
            <p className="text-muted">
              {(s.roles ?? []).includes("support")
                ? "This person is on the FinCoursa team: they can see Customers, Orders, Leads and Marketing, and draft emails."
                : "Only for people who work for FinCoursa. Gives them access to Customers, Orders, Leads and Marketing, and lets them draft emails. Not for customers."}
            </p>
            <div>
              <button className="rounded-full border border-line px-4 py-2 text-xs font-semibold hover:border-ink">
                {(s.roles ?? []).includes("support") ? "Remove staff access" : "Make this person staff"}
              </button>
            </div>
          </form>
        </Card>
      )}

      {isAdmin && (
        <div id="delete" className="scroll-mt-24">
          <Card title="Delete Account">
            {blockers.length ? (
              <div className="grid gap-2 text-sm">
                <p className="text-muted">This account can&apos;t be deleted, so nothing about the customer&apos;s history is lost:</p>
                <ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                <p className="text-xs text-muted">To stop someone using the site, remove their course access instead.</p>
              </div>
            ) : (
              <form action={deleteAccount.bind(null, id)} className="grid gap-3 text-sm">
                <p className="text-muted">For logins created by mistake (for example a wrong or misspelt email). This permanently removes the login and its profile and can&apos;t be undone.</p>
                <label className="grid gap-1 font-medium">Type <span className="font-mono">{s.email}</span> to confirm
                  <input name="confirm_email" autoComplete="off" required className="fc-input max-w-md" placeholder={s.email ?? ""} />
                </label>
                <div><button className="rounded-full bg-danger px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90">Delete this account permanently</button></div>
              </form>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
