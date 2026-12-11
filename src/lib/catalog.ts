import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured, env } from "@/lib/env";
import { demoCatalog } from "@/lib/demo-catalog";
import { isThinkificAsset } from "@/lib/assets";
import { headers } from "next/headers";
import { currencyForCountry } from "@/lib/currency";

/** Old Thinkific CDN links no longer resolve (AccessDenied): treat them as "no image" so pages fall back cleanly. */
const img = (u: string | null | undefined) => (u && !isThinkificAsset(u) ? u : null);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cleanInstructor = (i: any) => (i ? { ...i, photo_url: img(i.photo_url), org_logo_url: img(i.org_logo_url) } : i);

export type Instructor = {
  id: string;
  slug: string;
  name: string;
  title: string | null;
  bio: string | null;
  photo_url: string | null;
  org_logo_url: string | null;
  /** Shown with a "Coming soon" badge (set in Admin → Instructors) */
  coming_soon?: boolean;
};

export type Price = {
  id: string;
  type: "free" | "one_time" | "subscription" | "payment_plan";
  currency: string;
  amount_minor: number;
  compare_at_minor: number | null;
  interval: string | null;
  installments: number | null;
  /** access option: access runs until the end of this day (e.g. "2027-06-30") instead of the course's access period */
  access_until?: string | null;
  /** access option's name shown to buyers, e.g. "Through June 2027 exam" */
  label?: string | null;
};

export type LessonSummary = {
  id: string;
  title: string;
  type: string;
  position: number;
  is_preview: boolean;
  duration_seconds: number;
  starts_at?: string | null;
  live_minutes?: number | null;
  /** live sessions: the topics this session covers (shown on the course page) */
  topics?: string[] | null;
};

export type Chapter = { id: string; title: string; position: number; lessons: LessonSummary[] };

export type CourseCard = {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  thumbnail_url: string | null;
  duration_minutes: number;
  category: string | null;
  /** the category's place in the catalogue (Admin → categories); uncategorised courses come last */
  categoryOrder?: number;
  /** the category's URL name, for its topic page (/topics/<slug>) */
  categorySlug?: string | null;
  level: string | null;
  /** Extra labels shown as chips and catalog filters */
  tags: string[];
  /** Issues a certificate on completion (set per course in the admin) */
  certificate: boolean;
  /** Days of access after enrolling (set per course in the admin); null = lifetime */
  accessDays: number | null;
  /** Start times of live (Zoom) sessions, oldest first; empty for recorded-only courses */
  liveSessions: string[];
  instructors: Instructor[];
  price: Price | null;
  /** extra access options in the same currency as price (e.g. "through June 2027"), cheapest first */
  options?: Price[];
  isFree: boolean;
  /** Shown on the site but can't be bought or enrolled in yet (set per course in the admin) */
  comingSoon?: boolean;
  /** Optional line such as "Launching January 2027" */
  launchNote?: string | null;
  /** Its own cashback (Admin → Cashback & credit); mode null = the default */
  cashback?: { mode: "none" | "percent" | "fixed" | null; percent: number | null; fixed: Record<string, number> | null };
};

export type CourseDetail = CourseCard & { chapters: Chapter[]; access_days: number | null; certificate_enabled: boolean; highlights: string[] };

export type BundleCard = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  price: Price | null;
  isFree: boolean;
  courses: CourseCard[];
  totalMinutes: number;
  /** shown before launch: no buying or enrolling, visitors can leave their email */
  comingSoon?: boolean;
  launchNote?: string | null;
};

const COURSE_SELECT = `id, slug, title, subtitle, description, thumbnail_url, duration_minutes, access_days, certificate_enabled, level, tags,
  sort_order, is_featured, coming_soon, launch_note, cashback_mode, cashback_percent, cashback_fixed, live_lessons:lessons(starts_at),
  category:categories(name, sort_order, slug),
  course_instructors(is_primary, instructor:instructors(id, slug, name, title, bio, photo_url, org_logo_url, coming_soon)),
  prices(id, type, currency, amount_minor, compare_at_minor, interval, installments, is_active, created_at, access_until, label)`;

/** What buyers get, for one course or all the courses in a bundle: "90 days of access" or "Full lifetime access". */
export function accessLabel(days: (number | null | undefined)[]): string {
  const d = days.map((x) => (x && x > 0 ? x : null));
  if (!d.length || d.every((x) => x === null)) return "Full lifetime access";
  if (d.every((x) => x === d[0])) return `${d[0]} ${d[0] === 1 ? "day" : "days"} of access`;
  return "Access period varies by course";
}

/**
 * The price a buyer sees: in their preferred currency (from their country) if the item has one,
 * otherwise in the site's default currency, otherwise whatever is set. Ties go to the oldest price,
 * so the choice never flips between page loads.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function pickPrice(prices: any[] | null | undefined, preferred?: string | null): Price | null {
  // the standard price; access options (access_until set) are offered separately, see priceOptions
  const active = (prices ?? []).filter((p) => p.is_active !== false && !p.access_until)
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id)));
  const inCur = (c: string | null | undefined) => (c ? active.find((p) => p.currency === c && p.type === "one_time") ?? active.find((p) => p.currency === c) : undefined);
  return inCur(preferred?.toUpperCase()) ?? inCur(env.defaultCurrency) ?? active[0] ?? null;
}

/** Access options for an item in the currency of its standard price, cheapest first. */
export function priceOptions(prices: any[] | null | undefined, base: Price | null): Price[] {
  if (!base) return [];
  return (prices ?? []).filter((p) => p.is_active !== false && p.access_until && p.currency === base.currency)
    .sort((a, b) => a.amount_minor - b.amount_minor) as Price[];
}

/** The visitor's preferred currency, from their country (Vercel geo header); null when unknown. */
export async function visitorCurrency(): Promise<string | null> {
  try {
    return currencyForCountry((await headers()).get("x-vercel-ip-country"));
  } catch {
    return null; // outside a request (build time)
  }
}

function toCourseCard(row: any, currency: string | null = null): CourseCard {
  const price = pickPrice(row.prices, currency);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? null,
    description: row.description ?? null,
    thumbnail_url: img(row.thumbnail_url),
    duration_minutes: row.duration_minutes ?? 0,
    category: row.category?.name ?? null,
    categoryOrder: row.category?.sort_order ?? 999,
    categorySlug: row.category?.slug ?? null,
    level: row.level ?? null,
    tags: row.tags ?? [],
    certificate: row.certificate_enabled === true,
    accessDays: row.access_days > 0 ? row.access_days : null,
    liveSessions: (row.live_lessons ?? []).map((l: { starts_at: string | null }) => l.starts_at).filter(Boolean).sort(),
    instructors: (row.course_instructors ?? [])
      .sort((a: any, b: any) => Number(b.is_primary) - Number(a.is_primary))
      .map((ci: any) => cleanInstructor(ci.instructor))
      .filter(Boolean),
    price,
    options: priceOptions(row.prices, price),
    isFree: !price || price.amount_minor === 0,
    comingSoon: row.coming_soon === true,
    launchNote: row.launch_note ?? null,
    cashback: { mode: row.cashback_mode ?? null, percent: row.cashback_percent == null ? null : Number(row.cashback_percent), fixed: row.cashback_fixed ?? null },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export const getCourses = cache(async (opts: { featured?: boolean; free?: boolean } = {}): Promise<CourseCard[]> => {
  if (!isSupabaseConfigured) {
    return demoCatalog.courses.filter((c) => (opts.free === undefined ? true : c.isFree === opts.free));
  }
  const supabase = await createClient();
  let q = supabase.from("courses").select(COURSE_SELECT).eq("status", "published").order("sort_order");
  if (opts.featured) q = q.eq("is_featured", true);
  const { data, error } = await q;
  if (error) throw error;
  const cur = await visitorCurrency();
  const cards = (data ?? []).map((row) => toCourseCard(row, cur));
  return opts.free === undefined ? cards : cards.filter((c) => c.isFree === opts.free);
});

export const getCourse = cache(async (slug: string): Promise<CourseDetail | null> => {
  if (!isSupabaseConfigured) return demoCatalog.courseDetail(slug);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("courses")
    .select(`${COURSE_SELECT}, highlights, chapters(id, title, position, lessons(id, title, type, position, is_preview, is_hidden, duration_seconds, starts_at, live_minutes, topics))`)
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    ...toCourseCard(data, await visitorCurrency()),
    access_days: data.access_days,
    certificate_enabled: data.certificate_enabled,
    highlights: (data as { highlights?: string[] }).highlights ?? [],
    chapters: (data.chapters ?? [])
      .sort((a, b) => a.position - b.position)
      // hidden lessons (Admin → Courses → lesson → "Hidden from students") are left out everywhere students see the course
      .map((ch) => ({ ...ch, lessons: (ch.lessons ?? []).filter((l) => !l.is_hidden).sort((a, b) => a.position - b.position) }))
      // a section whose lessons are all hidden (or that has none yet) isn't shown
      .filter((ch) => ch.lessons.length > 0),
  };
});

export const getBundles = cache(async (): Promise<BundleCard[]> => {
  if (!isSupabaseConfigured) return demoCatalog.bundles;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bundles")
    .select(`id, slug, title, description, thumbnail_url, sort_order, coming_soon, launch_note,
             prices(id, type, currency, amount_minor, compare_at_minor, interval, installments, is_active, created_at),
             bundle_courses(position, course:courses(${COURSE_SELECT}))`)
    .eq("status", "published")
    .order("sort_order");
  if (error) throw error;
  const cur = await visitorCurrency();
  return (data ?? []).map((b) => {
    const price = pickPrice(b.prices, cur);
    const courses = (b.bundle_courses ?? [])
      .sort((x, y) => x.position - y.position)
      .map((bc) => bc.course)
      .filter(Boolean)
      .map((row) => toCourseCard(row, cur));
    return {
      id: b.id,
      slug: b.slug,
      title: b.title,
      description: b.description,
      thumbnail_url: img(b.thumbnail_url),
      price,
      isFree: !b.coming_soon && (!price || price.amount_minor === 0),
      comingSoon: Boolean(b.coming_soon),
      launchNote: b.launch_note ?? null,
      courses,
      totalMinutes: courses.reduce((s, c) => s + c.duration_minutes, 0),
    };
  });
});

export const getBundle = cache(async (slug: string) => (await getBundles()).find((b) => b.slug === slug) ?? null);

/** CMT programmes live under CMT Prep (/cmt), so the general Programmes listings, menu and home page leave them out. */
export const isCmtProgramme = (b: { slug: string }) => b.slug.startsWith("cmt-");
export const getListedBundles = cache(async (): Promise<BundleCard[]> => (await getBundles()).filter((b) => !isCmtProgramme(b)));

export const getInstructors = cache(async (): Promise<Instructor[]> => {
  if (!isSupabaseConfigured) return demoCatalog.instructors;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("instructors")
    .select("id, slug, name, title, bio, photo_url, org_logo_url, coming_soon")
    .eq("is_published", true)
    .order("sort_order");
  if (error) throw error;
  return (data ?? []).map(cleanInstructor);
});

/** One instructor with their published courses and total lesson count (for the instructor page). */
export const getInstructor = cache(async (slug: string) => {
  const person = (await getInstructors()).find((i) => i.slug === slug);
  if (!person) return null;
  const courses = (await getCourses()).filter((c) => c.instructors.some((i) => i.id === person.id));
  let lessons = 0;
  for (const c of courses) {
    const d = await getCourse(c.slug);
    lessons += d?.chapters.reduce((n, ch) => n + ch.lessons.length, 0) ?? 0;
  }
  return { person, courses, lessons };
});

export { formatDuration } from "@/lib/format";

/** Topics for the Learn menu and topic pages: categories that have at least one published course, in the admin's order. */
export const getTopics = cache(async (): Promise<{ slug: string; name: string; count: number }[]> => {
  const courses = await getCourses().catch(() => [] as CourseCard[]);
  const map = new Map<string, { slug: string; name: string; count: number; order: number }>();
  for (const c of courses) {
    if (!c.category || !c.categorySlug) continue;
    const t = map.get(c.categorySlug) ?? { slug: c.categorySlug, name: c.category, count: 0, order: c.categoryOrder ?? 999 };
    t.count++; map.set(c.categorySlug, t);
  }
  return [...map.values()].sort((a, b) => a.order - b.order).map(({ slug, name, count }) => ({ slug, name, count }));
});
