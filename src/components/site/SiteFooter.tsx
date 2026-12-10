import { Logo } from "@/components/site/Logo";
import Link from "next/link";
import { brand } from "./brand";
import { getListedBundles, getTopics } from "@/lib/catalog";

type FLink = { href: string; label: string };
const company: FLink[] = [
  { href: "/pages/instructors", label: "Instructors" },
  { href: "/pages/institutions", label: "For Institutions" },
  { href: "/pages/teach", label: "Teach on FinCoursa" },
  { href: "/pages/contact-us", label: "Contact" },
];

function Column({ title, links }: { title: string; links: FLink[] }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-white/50">{title}</p>
      <ul className="mt-4 grid gap-3 text-[15px]">
        {links.map((l) => <li key={l.href}><Link href={l.href} className="hover:text-white">{l.label}</Link></li>)}
      </ul>
    </div>
  );
}

export async function SiteFooter() {
  // "Programmes" only appears while at least one programme is published; topics sit right after "Courses"
  const [bundles, topics] = await Promise.all([getListedBundles().catch(() => []), getTopics().catch(() => [])]);
  const learn: FLink[] = [
    ...(bundles.length > 0 ? [{ href: "/pages/programmes", label: "Programmes" }] : []),
    { href: "/pages/paid-courses", label: "Courses" },
    ...topics.map((t) => ({ href: `/topics/${t.slug}`, label: t.name })),
  ];
  return (
    <footer className="mt-auto bg-surface-dark text-white/85">
      <div className="fc-container">
        <div className="grid gap-10 py-14 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="sm:col-span-2 md:col-span-1">
            <Link href="/" aria-label={brand.name}>
              <Logo tone="light" className="h-7" />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/60">Learn from industry practitioners. Build skills that work in the real world.</p>
          </div>
          <nav aria-label="Learn"><Column title="Learn" links={learn} /></nav>
          <nav aria-label="FinCoursa"><Column title="FinCoursa" links={company} /></nav>
        </div>
        <div className="border-t border-white/20 py-6 text-[15px]">
          © {new Date().getFullYear()} FinCoursa Academy .{" "}
          <Link href="/pages/privacy-policy" className="hover:text-white">Privacy Policy</Link> |{" "}
          <Link href="/pages/terms-conditions" className="hover:text-white">Terms &amp; Conditions</Link> |{" "}
          <Link href="/pages/refund-policy" className="hover:text-white">Refund &amp; Cancellation</Link> |{" "}
          <Link href="/pages/shipping-policy" className="hover:text-white">Shipping &amp; Delivery</Link>
        </div>
      </div>
    </footer>
  );
}
