import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Reviews" };

type Review = {
  id: string; user_id: string; order_id: string; rating: number; feedback: string; review: string; can_publish: boolean;
  status: "pending" | "approved" | "rejected"; created_at: string;
  course: { title: string } | null; order: { number: number } | null; profile: { email: string | null; full_name: string | null } | null;
};

const STATUS = {
  pending: { label: "Waiting for you", cls: "text-warning" },
  approved: { label: "Approved, credit added", cls: "text-success" },
  rejected: { label: "Rejected", cls: "text-danger" },
} as const;

/** Every review and piece of feedback buyers have sent, newest first (waiting ones on top). */
export default async function AdminReviews() {
  await requireRole(["admin", "finance", "support"], "/admin/reviews");
  const db = createAdminClient();
  const { data } = await db.from("course_reviews")
    .select("id, user_id, order_id, rating, feedback, review, can_publish, status, created_at, course:courses(title), order:orders(number), profile:profiles!course_reviews_user_id_fkey(email, full_name)")
    .order("created_at", { ascending: false }).limit(500);
  const reviews = (data ?? []) as unknown as Review[];
  const list = [...reviews.filter((r) => r.status === "pending"), ...reviews.filter((r) => r.status !== "pending")];

  // review cashback an admin gave from a customer's page when no review was sent through the site
  const { data: bonuses } = await db.from("audit_log").select("entity_id, data, created_at").eq("action", "credit.review_bonus")
    .order("created_at", { ascending: false }).limit(200);
  const reviewed = new Set(reviews.map((r) => r.order_id));
  const without = (bonuses ?? []).filter((b) => b.entity_id && !reviewed.has(b.entity_id));
  const { data: orders } = without.length
    ? await db.from("orders").select("id, number, user_id, profile:profiles!orders_user_id_fkey(email, full_name)").in("id", without.map((b) => b.entity_id!))
    : { data: [] };
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const orderById = new Map((orders ?? []).map((o: any) => [o.id, o]));

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-3xl font-bold text-primary">Reviews</h1>
        <p className="mt-1 text-sm text-muted">Feedback and reviews buyers send from their dashboard. Open the customer to approve (adds the review cashback) or reject.</p>
      </div>

      <div className="grid gap-3">
        {list.map((r) => (
          <div key={r.id} className="fc-card grid gap-2 p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold">
                {r.profile?.full_name || r.profile?.email} · {r.course?.title} · order #{r.order?.number}
              </span>
              <span className="text-muted">{formatDate(r.created_at, "datetime")}</span>
            </div>
            <p>
              <span className="text-warning">{"★".repeat(r.rating)}</span><span className="text-muted">{"★".repeat(5 - r.rating)}</span>
              {" · "}<span className={`font-medium ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
              <span className="text-muted">{r.can_publish ? " · OK to publish on the course page" : " · private (not for the course page)"}</span>
            </p>
            <p className="whitespace-pre-line"><span className="text-muted">Review: </span>{r.review}</p>
            <p className="whitespace-pre-line"><span className="text-muted">Feedback (private): </span>{r.feedback}</p>
            <Link href={`/admin/customers/${r.user_id}`} className="text-xs font-semibold underline">Open customer</Link>
          </div>
        ))}
        {!list.length && <p className="text-muted">No reviews yet.</p>}
      </div>

      {without.length > 0 && (
        <div className="grid gap-3">
          <h2 className="text-lg font-bold">Review cashback given without a review on the site</h2>
          <p className="text-sm text-muted">An admin added the review cashback from the customer&apos;s page, but no review was sent through fincoursa.com. If the buyer sent their review another way (email, WhatsApp), keep a copy of it yourself.</p>
          {without.map((b) => {
            /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
            const o = orderById.get(b.entity_id!) as any;
            const d = b.data as { amount_minor?: number; currency?: string } | null;
            return (
              <div key={`${b.entity_id}-${b.created_at}`} className="fc-card flex flex-wrap items-baseline justify-between gap-2 p-4 text-sm">
                <span>
                  <span className="font-semibold">{o?.profile?.full_name || o?.profile?.email || "A customer"}</span>
                  {o && <> · order #{o.number}</>}
                  {d?.amount_minor && d.currency && <> · {formatMoney(d.amount_minor, d.currency)} credit</>}
                  <span className="block text-xs text-muted">{formatDate(b.created_at, "datetime")}</span>
                </span>
                {o && <Link href={`/admin/customers/${o.user_id}`} className="text-xs font-semibold underline">Open customer</Link>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
