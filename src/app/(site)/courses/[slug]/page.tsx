import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { accessLabel, getCourse } from "@/lib/catalog";
import { getSessionUser } from "@/lib/auth";
import { getEnrollment } from "@/lib/learning";
import { formatMoney } from "@/lib/money";
import { cashbackLabel, cashbackRule, getCashbackSettings } from "@/lib/cashback";
import { publishedReviews } from "@/lib/reviews";
import { benefitLive, foundingLabel, getFoundingSettings, getMembership, joiningOpen } from "@/lib/founding";
import { enrollFree } from "@/app/actions/enroll";
import { NotifyMe } from "@/components/site/NotifyMe";
import { EnrolmentSoon } from "@/components/site/EnrolmentSoon";
import { paymentsOpen } from "@/lib/payments/registry";
import { PageHero, Chips } from "@/components/site/PageHero";
import { FacultyBanner } from "@/components/site/FacultyBanner";
import { LocalTime } from "@/components/site/LocalTime";
import { LessonTypeIcon } from "@/components/site/LessonTypeIcon";
import { SESSION_ZONES, formatDate, sessionDay, sessionNotOver, sessionTimes } from "@/lib/format";

export async function generateMetadata({ params }: PageProps<"/courses/[slug]">): Promise<Metadata> {
  const course = await getCourse((await params).slug);
  if (!course) return {};
  const description = course.description ?? course.subtitle ?? undefined;
  // shared links show the course picture, title and description
  return {
    title: course.title, description, alternates: { canonical: `/courses/${course.slug}` },
    openGraph: { title: course.title, description, url: `/courses/${course.slug}`, ...(course.thumbnail_url ? { images: [{ url: course.thumbnail_url, alt: course.title }] } : {}) },
    twitter: { card: "summary_large_image", title: course.title, description, ...(course.thumbnail_url ? { images: [course.thumbnail_url] } : {}) },
  };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function lessonSummary(lessons: { type: string }[]) {
  const n = lessons.length;
  if (n > 0 && lessons.every((l) => l.type === "video")) return `${n} Video lessons`;
  return plural(n, "lesson");
}

export default async function CoursePage({ params }: PageProps<"/courses/[slug]">) {
  const { slug } = await params;
  const course = await getCourse(slug);
  if (!course) notFound();
  const user = await getSessionUser();
  const enrollment = user ? await getEnrollment(course.id) : null;
  const lessonCount = course.chapters.reduce((n, ch) => n + ch.lessons.length, 0);
  const progress = enrollment ? Number(enrollment.progress_pct) : 0;
  const sessions = course.chapters.flatMap((c) => c.lessons)
    .filter((l) => l.type === "live" && l.starts_at)
    .sort((a, b) => a.starts_at!.localeCompare(b.starts_at!));
  const isLive = sessions.length > 0;
  const upcoming = sessions.filter((l) => sessionNotOver(l.starts_at!, l.live_minutes));

  // Coming soon: no buying or enrolling yet; visitors can leave their email instead.
  const comingSoon = Boolean(course.comingSoon) && !enrollment;
  // "Earn 10% / $10 back as credit" under the price, when cashback is on for this course
  // Founding members: their saving on this course, or (on a qualifying course) the offer to become one
  const fs = await getFoundingSettings();
  const member = await getMembership(user?.id);
  const paidCourse = !course.isFree && !enrollment && course.price;
  const memberSave = paidCourse && member && benefitLive(fs) ? foundingLabel(fs, course.price!.currency) : null;
  const joinOffer = paidCourse && !member && joiningOpen(fs) && fs.qualifying_course_ids.includes(course.id)
    ? foundingLabel(fs, course.price!.currency) : null;
  const cbSettings = await getCashbackSettings();
  const reviews = await publishedReviews(course.id);
  const cbLabel = !course.isFree && !enrollment && course.price
    ? cashbackLabel(cashbackRule(cbSettings, course.cashback), course.price.currency) : null;
  const cbUntil = cbSettings.ends_at ? formatDate(cbSettings.ends_at, "long") : null;
  const useBy = cbSettings.redeem_by ? formatDate(cbSettings.redeem_by, "long") : null;
  const usableLine = useBy ? ` Credit can be used until ${useBy}.` : cbSettings.validity_days ? ` Credit stays usable for ${cbSettings.validity_days} days after your purchase.` : "";
  // a free preview lesson to try before buying (e.g. the Question Bank's free sample)
  const sample = !enrollment && !comingSoon ? course.chapters.flatMap((c) => c.lessons).find((l) => l.is_preview) : undefined;
  // paid course, but no payment provider live yet: show "Enrolment opens soon" instead of buy links
  const notOpen = !enrollment && !comingSoon && !course.isFree && Boolean(course.price) && !(await paymentsOpen(course.price!.currency, (await headers()).get("x-vercel-ip-country")));
  const options = !enrollment && !comingSoon && !course.isFree ? course.options ?? [] : [];
  // "What's included" lines that start with "Offer:" are also shown as benefits in the price panel
  const isOffer = (h: string) => /^offer:\s*/i.test(h);
  const offerLines = !enrollment && !comingSoon ? course.highlights.filter(isOffer).map((h) => h.replace(/^offer:\s*/i, "")) : [];
  // "Note:" lines are footnotes under the price panel (e.g. conditions of an offer), not part of "What's included"
  const isNote = (h: string) => /^note:\s*/i.test(h);
  // "disclaimer: …" lines: shown to everyone in a box below the course description (e.g. instructor views, not financial advice)
  const isDisclaimer = (h: string) => /^disclaimer:\s*/i.test(h);
  const disclaimers = course.highlights.filter(isDisclaimer).map((h) => h.replace(/^disclaimer:\s*/i, ""));
  const included = course.highlights.filter((h) => !isNote(h) && !isDisclaimer(h)).map((h) => h.replace(/^offer:\s*/i, ""));
  const noteLines = !enrollment && !comingSoon ? course.highlights.filter(isNote).map((h) => h.replace(/^note:\s*/i, "")) : [];
  // extra cashback for feedback and a review, shown when it's more than the standard rate
  const cbPct = cbLabel?.endsWith("%") ? Number(cbLabel.replace("%", "")) : null;
  const reviewPct = cbLabel && cbSettings.review_bonus_pct && (cbPct === null || cbSettings.review_bonus_pct > cbPct) ? cbSettings.review_bonus_pct : null;
  const cta = comingSoon ? (
    <NotifyMe courseId={course.id} />
  ) : enrollment ? (
    <Link href={`/learn/${course.slug}`} className="fc-btn fc-btn-primary w-full !py-4">
      {isLive && upcoming.length ? "View session details" : progress >= 100 ? "Review Course" : progress > 0 ? "Resume Course" : "Start Course"}
    </Link>
  ) : course.isFree ? (
    <form action={enrollFree.bind(null, course.id, course.slug)}>
      <button className="fc-btn fc-btn-primary w-full !py-4">{isLive ? "Register for Free" : "Enroll for Free"}</button>
    </form>
  ) : notOpen ? (
    <EnrolmentSoon sample={Boolean(sample)} />
  ) : (
    <Link href={`/checkout?course=${course.slug}`} className="fc-btn fc-btn-primary w-full !py-4">{isLive ? "Register Now →" : "Enroll Now"}</Link>
  );

  return (
    <>
      <PageHero label={comingSoon ? "Coming soon" : isLive ? "● Live Masterclass" : "Courses"} title={course.title}
        aside={
          <div className="w-full md:min-w-[230px] md:text-right">
            {comingSoon ? (
              <>
                <p className="whitespace-nowrap text-4xl font-bold tracking-tight md:text-[52px]">Coming soon</p>
                {course.launchNote && <p className="mt-3 text-[15px]">{course.launchNote}</p>}
                <div className="mt-5 md:ml-auto md:w-[260px]">{cta}</div>
                <a href={`/pages/institutions?course=${course.slug}#enquire`} className="mt-3 block text-sm text-white/80 underline underline-offset-4 hover:text-white">Enquire for your team</a>
              </>
            ) : (
              <div className="w-full rounded-2xl border border-accent/50 bg-white/[0.04] p-6 text-left md:w-[380px]">
                {/* price */}
                {(() => {
                  const was = !course.isFree && course.price?.compare_at_minor && course.price.compare_at_minor > course.price.amount_minor ? course.price.compare_at_minor : null;
                  const pct = was && course.price ? Math.round(((was - course.price.amount_minor) / was) * 100) : 0;
                  return (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        {was ? (
                          <>
                            <span className="fc-chip fc-chip-lime !py-0.5 text-xs font-semibold">{isLive ? "Introductory offer" : "Launch price"}</span>
                            {pct > 0 && <span className="rounded-full border border-accent px-2.5 py-0.5 text-xs font-bold text-accent">{pct}% off</span>}
                          </>
                        ) : isLive && !course.isFree ? <span className="text-[15px]">Price</span> : null}
                      </div>
                      <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
                        <span className={`whitespace-nowrap font-bold tracking-tight ${course.isFree ? "text-5xl md:text-[64px]" : "text-4xl md:text-[52px]"}`}>
                          {course.isFree ? "Free" : course.price && formatMoney(course.price.amount_minor, course.price.currency)}
                        </span>
                        {was && course.price && (
                          <span className="whitespace-nowrap text-2xl font-medium text-white/55 line-through decoration-2 md:text-[30px]">{formatMoney(was, course.price.currency)}</span>
                        )}
                      </p>
                    </>
                  );
                })()}
                <p className="mt-1 text-sm text-white/75">
                  {isLive ? "Live sessions + recordings" : accessLabel([course.access_days])}{!course.isFree ? " · plus applicable taxes" : ""}
                </p>

                {/* benefits */}
                {(cbLabel || memberSave || joinOffer || offerLines.length > 0) && (
                  <ul className="mt-5 grid gap-2.5 border-t border-white/15 pt-5 text-[15px]">
                    {cbLabel && (
                      <Benefit strong>
                        {reviewPct
                          ? `${cbLabel} of your fee back as FinCoursa credit when you enroll, or ${reviewPct}% when you send us feedback and a review*`
                          : cbLabel === "100%" ? "Get your full fee back as FinCoursa credit*" : `Earn ${cbLabel} back as FinCoursa credit*`}
                        {cbUntil && <span className="block text-sm font-normal text-white/70">Offer ends {cbUntil}.{usableLine}</span>}
                      </Benefit>
                    )}
                    {memberSave && <Benefit strong>Founding member: {memberSave} off at checkout</Benefit>}
                    {joinOffer && <Benefit strong>Buy{fs.join_ends_at ? ` by ${formatDate(fs.join_ends_at)}` : " now"} to become a founding member: {joinOffer} off future courses{fs.benefit_ends_at ? "" : " for life"}</Benefit>}
                    {offerLines.map((t) => <Benefit key={t}>{t}</Benefit>)}
                  </ul>
                )}

                <div className="mt-6">{cta}</div>

                {/* other ways in */}
                {options.map((o) => {
                  // the option's own "was" price, else the standard price it's discounted from (same currency)
                  const base = o.compare_at_minor ?? (course.price?.currency === o.currency ? course.price?.compare_at_minor : null);
                  const was = base && base > o.amount_minor ? base : null;
                  const pct = was ? Math.round(((was - o.amount_minor) / was) * 100) : 0;
                  return (
                    <Link key={o.id} href={notOpen ? "#" : `/checkout?course=${course.slug}&price=${o.id}`} aria-disabled={notOpen || undefined}
                      className={`group mt-3 flex items-center justify-between gap-4 rounded-xl border border-white/30 px-4 py-3.5 transition ${notOpen ? "pointer-events-none" : "hover:border-accent"}`}>
                      <span>
                        <span className="block font-semibold">{o.label || "Longer access"}</span>
                        <span className="block text-sm text-white/70">Access until {formatDate(o.access_until!, "long")}</span>
                      </span>
                      <span className="text-right">
                        <span className="block whitespace-nowrap text-lg font-semibold">{formatMoney(o.amount_minor, o.currency)} {!notOpen && <span className="text-accent transition group-hover:translate-x-0.5">→</span>}</span>
                        {was && (
                          <span className="block whitespace-nowrap text-sm">
                            <span className="text-white/55 line-through">{formatMoney(was, o.currency)}</span>
                            {pct > 0 && <span className="ml-2 font-semibold text-accent">{pct}% off</span>}
                          </span>
                        )}
                      </span>
                    </Link>
                  );
                })}
                {sample && (
                  <Link href={`/learn/${course.slug}/${sample.id}`}
                    className={notOpen ? "fc-btn fc-btn-primary mt-3 w-full !py-4" : "mt-3 flex w-full items-center justify-center rounded-xl border-2 border-accent px-4 py-3 text-[15px] font-semibold text-accent transition hover:bg-accent hover:text-ink"}>
                    {notOpen ? "Start the free sample questions" : "Try free sample questions first"}
                  </Link>
                )}
                {!course.isFree && <a href={`/pages/institutions?course=${course.slug}#enquire`} className="mt-4 block text-center text-sm text-white/80 underline underline-offset-4 hover:text-white">Buying for a team? Get a quote</a>}

                {!course.isFree && (
                  <div className="mt-4 grid gap-2 border-t border-white/15 pt-3 text-xs leading-relaxed text-white/60">
                    {cbLabel && (
                      <p><span className="font-semibold text-white/80">* Credit, not cash.</span> Cashback is added to your FinCoursa account as credit. You can only use it
                        to pay for future courses on fincoursa.com{cbSettings.max_redeem_pct < 100 ? ` (up to ${cbSettings.max_redeem_pct}% of an order)` : ""}. It can&apos;t be
                        withdrawn, paid out to your bank or card, refunded or transferred.{cbUntil ? ` Buy by ${cbUntil} to earn it.` : ""}{useBy ? ` Credit can be used until ${useBy}; after that it expires.` : cbSettings.validity_days ? ` Each credit can be used for ${cbSettings.validity_days} days from the day you buy; after that it expires.` : ""}{reviewPct ? ` To get ${reviewPct}%, share feedback and a review from your dashboard after you've used it; we add the extra credit once we've read it.` : ""}</p>
                    )}
                    {noteLines.map((n) => <p key={n}>{n}</p>)}
                    <p>Prices exclude taxes; any tax is added at checkout. <Link href="/pages/terms-conditions" className="underline">Terms &amp; Conditions</Link></p>
                  </div>
                )}
              </div>
            )}
          </div>
        }>
        {course.description && <p className="mt-6 max-w-[560px] text-[15px] leading-relaxed">{course.description}</p>}
        <Chips firstLime={Boolean(course.category)} items={[...new Set([
          ...(course.category ? [course.category] : []),
          ...(isLive
            ? ["Live on Zoom", plural(sessions.length, "session"), "Recordings included", course.level ?? "All Levels"]
            : [course.level ?? "All Levels", plural(lessonCount, "lesson"), "Self-paced"]),
          ...(course.certificate_enabled ? ["Certificate of completion"] : []),
          ...course.tags,
        ])]} />
        {course.tags.some((t) => /^cmt\b/i.test(t)) && (
          <Link href="/cmt" className="mt-5 inline-flex items-center gap-2 text-[15px] font-semibold text-accent underline-offset-4 hover:underline">
            New to the CMT exams? Read our CMT exam prep guide &rarr;
          </Link>
        )}
      </PageHero>

      <section className="bg-surface">
        <div className="fc-container pb-24 pt-20">
          <div className="mx-auto max-w-[968px]">
            {isLive && (
              <div className="mb-16">
                <p className="text-sm font-medium uppercase tracking-[0.14em] text-ink">Live sessions on Zoom</p>
                <div className="mt-6 grid gap-3">
                  {sessions.map((l) => {
                    const past = !sessionNotOver(l.starts_at!, l.live_minutes);
                    return (
                      <div key={l.id} className="grid gap-4 rounded-2xl bg-black p-6 text-white md:grid-cols-[auto_1fr_auto] md:items-center">
                        <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full border border-white/70">
                          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 9.5h17M8 3v4M16 3v4M8 13h2M12 13h2M16 13h0M8 16.5h2M12 16.5h2" strokeLinecap="round" /></svg>
                        </span>
                        <div>
                          <p className="text-2xl font-medium tracking-tight">{sessionDay(l.starts_at!)}</p>
                          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/85">
                            {SESSION_ZONES.slice(0, 3).map((z) => <span key={z.tz}><span className="text-accent">●</span> {sessionTimes(l.starts_at!, l.live_minutes, z.tz)} {z.label}</span>)}
                          </p>
                          <p className="mt-1 text-sm text-white/70"><LocalTime iso={l.starts_at!} minutes={l.live_minutes} /></p>
                          {(l.topics?.length ?? 0) > 0 && (
                            <ul className="mt-4 grid gap-x-6 gap-y-1.5 border-t border-white/15 pt-4 text-[15px] text-white/90 sm:grid-cols-2">
                              {l.topics!.map((t) => (
                                <li key={t} className="flex items-start gap-2.5"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{t}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <span className={`fc-chip ${past ? "text-white/70" : "fc-chip-lime"}`}>{past ? "Recording" : l.title}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {included.length > 0 && (
              <div className="mb-16 rounded-2xl border border-accent bg-black p-6 text-white md:p-8">
                <p className="text-sm font-medium uppercase tracking-[0.14em] text-accent">What&apos;s included</p>
                <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {included.map((h) => (
                    <li key={h} className="flex items-start gap-3 text-[15px]">
                      <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent">
                        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5.2 4.1 7.2 8 3" fill="none" stroke="#101827" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      </span>{h}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(course.subtitle || course.description) && (
              <p className="text-2xl font-light leading-snug tracking-tight text-ink md:text-[26px]">{course.subtitle || course.description}</p>
            )}
            {disclaimers.length > 0 && (
              <aside aria-label="Disclaimer" className="mt-10 rounded-2xl border border-line bg-white p-6 text-sm leading-relaxed text-ink/80">
                <p className="text-xs font-medium uppercase tracking-[0.14em] text-ink">Disclaimer</p>
                {disclaimers.map((d) => <p key={d} className="mt-2">{d}</p>)}
              </aside>
            )}
            {reviews.length > 0 && (
              <div className="mt-20">
                <p className="text-sm font-medium uppercase tracking-[0.14em] text-ink">What candidates say</p>
                <div className="mt-6 grid gap-4 md:grid-cols-2">
                  {reviews.map((r) => (
                    <figure key={r.id} className="rounded-2xl bg-white p-6">
                      <p className="text-[#9cb800]" aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}<span className="text-line">{"★".repeat(5 - r.rating)}</span></p>
                      <blockquote className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink/85">{r.review}</blockquote>
                      <figcaption className="mt-4 text-sm font-medium text-ink">{r.name}</figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}
            <p className="mt-24 text-sm font-medium uppercase tracking-[0.14em] text-ink">
              Course content · {plural(course.chapters.length, "module")} · {plural(lessonCount, "lesson")}
            </p>
            <div className="mt-6 grid gap-2">
              {course.chapters.map((ch, i) => (
                <details key={ch.id} className="group rounded-lg bg-white">
                  <summary className="flex cursor-pointer list-none items-center gap-10 px-5 py-5 text-[15px] text-ink">
                    <span className="w-6 text-ink/80">{String(i + 1).padStart(2, "0")}</span>
                    <span className="flex-1">{ch.title}</span>
                    <span className="text-ink/80">{lessonSummary(ch.lessons)}</span>
                  </summary>
                  <ul className="border-t border-line px-5 py-3 pl-[76px] text-sm">
                    {ch.lessons.map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-4 py-2">
                        <span className="flex items-center gap-3">
                          <span className="text-muted"><LessonTypeIcon type={l.type} /></span>{l.title}
                        </span>
                        <span className="flex items-center gap-4 text-muted">
                          {l.is_preview && <Link href={`/learn/${course.slug}/${l.id}`} className="font-medium text-ink underline underline-offset-4">Preview</Link>}
                          {l.duration_seconds > 0 && `${Math.ceil(l.duration_seconds / 60)} min`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </div>

          {course.instructors[0] && <div className="mx-auto mt-16 max-w-[1080px]"><FacultyBanner person={course.instructors[0]} /></div>}
        </div>
      </section>
    </>
  );
}

function Benefit({ children, strong }: { children: React.ReactNode; strong?: boolean }) {
  return (
    <li className="flex gap-2.5">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="mt-0.5 shrink-0"><circle cx="10" cy="10" r="10" fill="#d6fd3b" /><path d="M6 10.2l2.6 2.6L14 7.4" fill="none" stroke="#101827" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span className={strong ? "font-semibold text-white" : "text-white/90"}>{children}</span>
    </li>
  );
}
