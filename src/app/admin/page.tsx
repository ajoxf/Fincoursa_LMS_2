import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { env } from "@/lib/env";
import { Stat, Card, RangePicker } from "@/components/dash/Stat";
import { ColumnChart } from "@/components/dash/ColumnChart";
import { BarList } from "@/components/dash/BarList";

export const metadata: Metadata = { title: "Admin overview" };

/** [start of day N-1 days ago, start of tomorrow) in UTC. */
function reportWindow(days: number) {
  const to = new Date();
  to.setUTCHours(24, 0, 0, 0);
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - days);
  return { from: from.toISOString(), to: to.toISOString() };
}

type Row = { label: string; net_minor: number; orders: number };

export default async function AdminOverview({ searchParams }: PageProps<"/admin">) {
  await requireRole(["admin", "finance"], "/admin");
  const sp = await searchParams;
  const days = Math.min(365, Math.max(7, Number(sp.days) || 30));
  const cur = (typeof sp.currency === "string" ? sp.currency : env.defaultCurrency).toUpperCase();
  const { from, to } = reportWindow(days);
  const args = { p_from: from, p_to: to, p_currency: cur };

  const supabase = await createClient();
  const [kpi, series, byCourse, byChannel, byGateway, byCountry, recent] = await Promise.all([
    supabase.rpc("admin_kpis", args),
    supabase.rpc("admin_revenue_series", args),
    supabase.rpc("admin_revenue_breakdown", { ...args, p_dimension: "course" }),
    supabase.rpc("admin_revenue_breakdown", { ...args, p_dimension: "channel" }),
    supabase.rpc("admin_revenue_breakdown", { ...args, p_dimension: "gateway" }),
    supabase.rpc("admin_revenue_breakdown", { ...args, p_dimension: "country" }),
    supabase.from("orders").select("id, number, status, total_minor, currency, paid_at, order_items(title)").neq("status", "pending").order("created_at", { ascending: false }).limit(8),
  ]);
  // tax collected in the period, split by tax (India GST, UAE VAT…) and by kind (VAT / GST); same orders as the KPIs
  const { data: taxed } = await supabase.from("orders").select("tax_minor, tax_name, billing_country")
    .in("status", ["paid", "partially_refunded", "refunded"]).eq("currency", cur).gte("paid_at", from).lt("paid_at", to).gt("tax_minor", 0);
  const taxByName = new Map<string, { minor: number; orders: number }>();
  const taxByKind = { VAT: 0, GST: 0, Other: 0 };
  for (const o of taxed ?? []) {
    const name = o.tax_name || (o.billing_country ? `Tax (${o.billing_country})` : "Tax");
    const t = taxByName.get(name) ?? { minor: 0, orders: 0 };
    taxByName.set(name, { minor: t.minor + Number(o.tax_minor), orders: t.orders + 1 });
    taxByKind[/\bGST\b/i.test(name) ? "GST" : /\bVAT\b/i.test(name) ? "VAT" : "Other"] += Number(o.tax_minor);
  }
  const k = kpi.data ?? {};
  const m = (n: number) => formatMoney(n, cur);
  const rows = (d: Row[] | null) => (d ?? []).map((r) => ({ label: r.label, value: Number(r.net_minor), sub: `${r.orders} orders` }));

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold text-primary">Overview</h1>
        <RangePicker current={days} base={`/admin?currency=${cur}`} />
      </div>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Net revenue" value={m(k.net_minor ?? 0)} hint="after VAT/GST and refunds" />
        <Stat label="Gross sales" value={m(k.gross_minor ?? 0)} hint={`${k.orders ?? 0} orders · avg ${m(k.aov_minor ?? 0)}`} />
        <Stat label="Refunds" value={m(k.refunds_minor ?? 0)} />
        <Stat label="VAT / GST collected" value={m(k.tax_minor ?? 0)}
          hint={(["VAT", "GST", "Other"] as const).filter((x) => taxByKind[x]).map((x) => `${x} ${m(taxByKind[x])}`).join(" · ") || "none in this period"} />
        <Stat label="New students" value={k.new_students ?? 0} />
        <Stat label="Enrollments" value={k.enrollments ?? 0} />
        <Stat label="Course completions" value={k.completions ?? 0} />
        <Stat label="Owed to instructors / affiliates" value={m(Number(k.instructor_payable_minor ?? 0) + Number(k.affiliate_payable_minor ?? 0))}
          hint={<Link href="/admin/payouts" className="underline">Go to payouts</Link>} />
      </div>
      <Card title="Net revenue per day">
        <ColumnChart label="Net revenue" currency={cur} data={(series.data ?? []).map((r: { day: string; net_minor: number }) => ({ x: r.day, y: Number(r.net_minor) }))} />
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="By course"><BarList rows={rows(byCourse.data)} format={m} /></Card>
        <Card title="By channel"><BarList rows={rows(byChannel.data)} format={m} /></Card>
        <Card title="By payment gateway"><BarList rows={rows(byGateway.data)} format={m} /></Card>
        <Card title="By country"><BarList rows={rows(byCountry.data)} format={m} /></Card>
        <Card title="VAT / GST collected, by tax">
          {taxByName.size
            ? <BarList rows={[...taxByName].sort((a, b) => b[1].minor - a[1].minor).map(([label, t]) => ({ label, value: t.minor, sub: `${t.orders} ${t.orders === 1 ? "order" : "orders"}` }))} format={m} />
            : <p className="text-sm text-muted">No VAT or GST in this period.</p>}
        </Card>
      </div>
      <Card title="Latest orders" action={<Link href="/admin/orders" className="text-sm underline">All orders</Link>}>
        <ul className="divide-y divide-line text-sm">
          {(recent.data ?? []).map((o) => (
            <li key={o.id} className="flex justify-between gap-4 py-2">
              <span>#{o.number} · {o.order_items?.map((i) => i.title).join(", ")} <span className="text-muted">· {o.status}</span></span>
              <span className="tabular-nums">{formatMoney(o.total_minor, o.currency)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
