import Link from "next/link";
import { getListedBundles, getCourse, getCourses, getInstructors } from "@/lib/catalog";
import { UpcomingLive } from "@/components/site/UpcomingLive";
import { sessionNotOver } from "@/lib/format";
import { SectionHeading } from "@/components/site/SectionHeading";
import { CatalogFilter } from "@/components/site/CatalogFilter";
import { FacultyCard } from "@/components/site/FacultyCard";
import { OrgTabs } from "@/components/site/OrgTabs";
import { Faq } from "@/components/site/Faq";
import { IntroVideo } from "@/components/site/IntroVideoButton";
import { BundleTile } from "@/components/site/BundleTile";
import { getBranding, getHomeContent, getIntroVideo } from "@/lib/site-settings";
import { TeachForm } from "@/components/site/TeachForm";

export default async function HomePage() {
  const [courses, bundles, faculty, all, intro] = await Promise.all([getCourses({ featured: true }), getListedBundles(), getInstructors(), getCourses(), getIntroVideo()]);
  const [branding, t] = await Promise.all([getBranding(), getHomeContent()]);
  // "Industry experts" strip: only shown when the admin has added organisations (Admin → Home page & logos)
  const partners = (branding.partners ?? []).map((p) => ({ name: p.name, src: p.logo_url, style: "font-semibold" }));
  // Courses with upcoming live sessions get a compact "Upcoming live workshops" section
  const liveSlugs = all.filter((c) => c.liveSessions.some((t) => sessionNotOver(t, 180))).map((c) => c.slug);
  const live = (await Promise.all(liveSlugs.map((slug) => getCourse(slug)))).filter((c) => c !== null);

  return (
    <>
      {/* 1. Hero */}
      <section className="bg-surface-dark text-white">
        <div className="fc-container pb-24 pt-20 md:pt-36">
          <div className="grid items-start gap-10 md:grid-cols-[1.1fr_1fr]">
            <h1 className="fc-display max-w-[500px] text-[2.6rem] md:text-[3.75rem]">{t.hero_title}</h1>
            <div>
              <p className="max-w-[470px] text-xl font-light leading-snug text-white/75 md:text-[26px]">{t.hero_sub}</p>
              <div className="mt-12 flex flex-wrap gap-4">
                <Link href="/pages/paid-courses" className="fc-btn fc-btn-primary fc-btn-lg">{t.hero_button}</Link>
                <Link href="/pages/instructors" className="fc-btn fc-btn-outline fc-btn-lg text-white">{t.hero_button2}</Link>
              </div>
            </div>
          </div>
          <div className="mx-auto max-w-[1080px]"><IntroVideo playbackId={intro?.playback_id} poster={intro?.poster_url} thumbTime={intro?.thumb_time} /></div>
        </div>
      </section>

      {/* 2. Industry experts (hidden while the admin list is empty) */}
      <section className="bg-white">
        {partners.length > 0 && <div className="fc-container pt-28">
          <p className="text-center text-base font-medium tracking-wide text-ink uppercase">{t.experts_label}</p>
          <div className="fc-marquee mx-auto mt-10 max-w-[1040px] overflow-hidden">
            <div className="fc-marquee-track items-center gap-20">
              {[0, 1, 2, 3].flatMap((k) => partners.map((p) => p.src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={`${k}-${p.name}`} src={p.src} alt={k === 0 ? p.name : ""} aria-hidden={k > 0} className="h-6 w-auto shrink-0 md:h-7" />
              ) : (
                <span key={`${k}-${p.name}`} aria-hidden={k > 0} className={`shrink-0 whitespace-nowrap text-xl text-ink md:text-2xl ${p.style}`}>{p.name}</span>
              )))}
            </div>
          </div>
        </div>}

        {/* 3. Built for growth */}
        <div className="fc-container grid items-center gap-8 pb-16 pt-24 md:grid-cols-2">
          <div>
            <span className="fc-pill">{t.growth_label}</span>
            <h2 className="fc-h2 mt-4 max-w-md text-ink">{t.growth_title}</h2>
          </div>
          <p className="max-w-lg whitespace-pre-line text-[15px] leading-relaxed text-ink/85 md:mt-14">{t.growth_body}</p>
        </div>
      </section>

      {/* 3b. Upcoming live workshops (only when scheduled) */}
      <UpcomingLive courses={live} text={{ label: t.live_label, title: t.live_title, sub: t.live_sub }} />

      {/* 4. Programmes (bundles), only when at least one programme is published */}
      {bundles.length > 0 && <section className="bg-surface-dark">
        <div className="fc-container py-24">
          <SectionHeading dark label={t.paths_label} title={t.paths_title} />
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {bundles.slice(0, 3).map((b) => <BundleTile key={b.id} bundle={b} />)}
          </div>
          <div className="mt-10 text-center">
            <Link href="/pages/programmes" className="fc-btn fc-btn-outline-lime fc-btn-lg">{t.paths_button}</Link>
          </div>
        </div>
      </section>}

      {/* 5. Featured catalog */}
      <section className="bg-surface">
        <div className="fc-container py-24">
          <SectionHeading label={t.catalog_label} title={t.catalog_title} sub={t.catalog_sub} />
          <div className="mt-12"><CatalogFilter courses={courses} /></div>
          <div className="mt-10 text-center">
            <Link href="/pages/paid-courses" className="fc-btn fc-btn-primary fc-btn-lg">{t.catalog_button}</Link>
          </div>
        </div>
      </section>

      {/* 6. Faculty */}
      <section className="bg-surface-dark">
        <div className="fc-container py-24">
          <SectionHeading dark label={t.faculty_label} title={t.faculty_title} sub={t.faculty_sub} />
          <div className="mx-auto mt-16 grid max-w-[1064px] gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {faculty.slice(0, 3).map((p) => <FacultyCard key={p.id} person={p} />)}
          </div>
          <div className="mt-16 text-center">
            <Link href="/pages/instructors" className="fc-btn fc-btn-primary fc-btn-lg">{t.faculty_button}</Link>
          </div>
        </div>
      </section>

      {/* 7. For organizations */}
      <section id="org-section" className="scroll-mt-24 bg-surface-dark">
        <div className="fc-container pb-24 pt-8">
          <SectionHeading dark label={t.org_label} title={t.org_title} sub={t.org_sub} />
          <div className="mt-12"><OrgTabs tabs={t.org_tabs} /></div>
          <div className="mx-auto mt-12 grid max-w-[1064px] gap-6 rounded-3xl bg-white p-8 md:grid-cols-2 md:p-10">
            <h3 className="fc-h2 max-w-sm text-ink">{t.org_box_title}</h3>
            <div>
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink/85">{t.org_box_body}</p>
              <Link href="/pages/institutions#enquire" className="fc-btn fc-btn-primary mt-5 fc-btn-lg">{t.org_box_button}</Link>
            </div>
          </div>
        </div>
      </section>

      {/* 8. FAQ */}
      <section className="bg-surface">
        <div className="fc-container py-24">
          <div className="text-center"><span className="fc-pill">FAQ</span></div>
          <div className="mx-auto mt-14 max-w-[780px]"><Faq items={t.faq} /></div>
        </div>
      </section>

      {/* 9. Teach on FinCoursa: subject matter experts and practitioners who'd like to host a course */}
      <section id="teach" className="scroll-mt-24 bg-surface-dark">
        <div className="fc-container grid gap-10 py-20 lg:grid-cols-[1fr_1.15fr] lg:items-start">
          <div>
            <span className="fc-pill fc-pill-dark">Teach on FinCoursa</span>
            <h2 className="fc-h2 mt-4 text-white">Are you a subject matter expert?</h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/80">
              Practitioners and charterholders host live masterclasses and courses on FinCoursa. If you&apos;d like to teach, tell us a little about
              yourself and the subject you have in mind. We&apos;ll get back to you within a few working days.
            </p>
            <Link href="/pages/contact-us" className="mt-5 inline-block text-sm text-white/70 underline underline-offset-4 hover:text-white">Prefer to talk first? Contact us</Link>
          </div>
          <TeachForm />
        </div>
      </section>
    </>
  );
}
