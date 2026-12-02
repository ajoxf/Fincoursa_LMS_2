import "server-only";
import { getSetting, setSetting } from "@/lib/site-settings";

/**
 * FinCoursa sells through two companies. The buyer's billing country decides which one makes the sale:
 * India → the India company (charges India GST), everywhere else → the international entity (VAT where it applies).
 * Each order keeps a copy of the seller's details (orders.metadata.seller) so old invoices never change.
 */
export type SellerKey = "IN" | "INTL";
export type Seller = { name: string; address: string; tax_id: string };
export type SellerSnapshot = Seller & { key: SellerKey };
export type Sellers = Record<SellerKey, Seller>;

/** What the tax number is called on invoices */
export const SELLER_TAX_ID_LABEL: Record<SellerKey, string> = { IN: "GSTIN", INTL: "TRN" };
/** Short names for admin reports */
export const SELLER_LABEL: Record<SellerKey, string> = { IN: "India company", INTL: "International entity" };
export const SELLER_TAX: Record<SellerKey, string> = { IN: "GST", INTL: "VAT" };

export function sellerKeyFor(billingCountry: string | null | undefined): SellerKey {
  return String(billingCountry ?? "").toUpperCase() === "IN" ? "IN" : "INTL";
}

/** Both companies, from Admin → Taxes. The international entity falls back to the COMPANY_* environment variables. */
export async function getSellers(): Promise<Sellers> {
  const saved = await getSetting<Partial<Record<SellerKey, Partial<Seller>>>>("sellers");
  const intlEnv: Seller = { name: process.env.COMPANY_LEGAL_NAME ?? "FinCoursa Academy", address: process.env.COMPANY_ADDRESS ?? "", tax_id: process.env.COMPANY_TRN ?? "" };
  const pick = (k: SellerKey, fallback: Seller): Seller => ({
    name: saved?.[k]?.name?.trim() || fallback.name,
    address: saved?.[k]?.address?.trim() ?? fallback.address,
    tax_id: saved?.[k]?.tax_id?.trim() ?? fallback.tax_id,
  });
  return { IN: pick("IN", { name: intlEnv.name, address: "", tax_id: "" }), INTL: pick("INTL", intlEnv) };
}

export async function saveSellers(s: Sellers, userId?: string) {
  await setSetting("sellers", s, userId);
}

/** The seller to record on a new order */
export async function sellerSnapshot(billingCountry: string | null | undefined): Promise<SellerSnapshot> {
  const key = sellerKeyFor(billingCountry);
  return { key, ...(await getSellers())[key] };
}

/** The seller of an existing order: its saved copy, or (older orders) today's details for its billing country. */
export async function sellerOfOrder(o: { metadata?: unknown; billing_country?: string | null }): Promise<SellerSnapshot> {
  const saved = (o.metadata as { seller?: Partial<SellerSnapshot> } | null)?.seller;
  if (saved?.key === "IN" || saved?.key === "INTL") {
    return { key: saved.key, name: saved.name ?? "", address: saved.address ?? "", tax_id: saved.tax_id ?? "" };
  }
  return sellerSnapshot(o.billing_country);
}

/** Which company an order belongs to, without loading settings (for reports). */
export function sellerKeyOfOrder(o: { metadata?: unknown; billing_country?: string | null }): SellerKey {
  const k = (o.metadata as { seller?: { key?: string } } | null)?.seller?.key;
  return k === "IN" || k === "INTL" ? k : sellerKeyFor(o.billing_country);
}
