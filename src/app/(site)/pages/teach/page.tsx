import type { Metadata } from "next";
import { TeachForm } from "@/components/site/TeachForm";

export const metadata: Metadata = {
  title: "Teach on FinCoursa",
  description: "Subject matter experts and practitioners: host a live masterclass or course on FinCoursa.",
};

const POINTS = [
  "Host live masterclasses on Zoom, with recordings for your students",
  "We look after the course page, payments, enrolment and promotion",
  "Earn a share of every enrolment in your course",
];

export default function TeachPage() {
  return (
    <section className="bg-surface">
      <div className="fc-container grid gap-6 py-10 lg:grid-cols-2 lg:gap-10 lg:py-24">
        <div className="flex flex-col rounded-3xl bg-black p-8 text-white lg:min-h-[634px]">
          <span className="fc-pill fc-pill-dark self-start">Teach on FinCoursa</span>
          <h1 className="fc-h2 mt-4">Share your expertise with <span className="text-accent">finance professionals.</span></h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/80">
            Practitioners and charterholders teach on FinCoursa. If you are a subject matter expert, we would like to hear from you.
          </p>
          <ul className="mt-8 grid gap-4">
            {POINTS.map((p) => (
              <li key={p} className="flex gap-3 text-[15px] leading-relaxed text-white/85">
                <span aria-hidden className="mt-2 h-2 w-2 flex-none rounded-full bg-accent" />{p}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-3xl bg-white p-8">
          <span className="fc-pill">Apply</span>
          <h2 className="fc-h2 mt-4 text-ink">Tell us about yourself</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-ink/90">Share the subject you would teach and a link to your LinkedIn profile. We will review your details and get back to you within a few working days.</p>
          <TeachForm light />
        </div>
      </div>
    </section>
  );
}
