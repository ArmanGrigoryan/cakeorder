import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "./dictionaries";
import { alternates } from "@/lib/site";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const d = await getDictionary(lang);
  return { title: { absolute: d.meta.homeTitle }, description: d.meta.homeDesc, alternates: alternates(lang), openGraph: { title: d.meta.homeTitle, description: d.meta.homeDesc } };
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const d = await getDictionary(lang);
  const h = d.home;
  const ld = { "@context": "https://schema.org", "@type": "Bakery", name: "Zoet & Zout (demo)", description: d.meta.homeDesc, address: { "@type": "PostalAddress", streetAddress: "Demo street 1", postalCode: "3000", addressLocality: "Leuven", addressCountry: "BE" }, openingHours: ["Tu-Sa 08:00-17:00", "Su 08:00-13:00"] };
  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <section className="hero-bake">
        <div className="mx-auto max-w-6xl px-4 py-16 md:py-24">
          <p className="eyebrow">{h.kicker}</p>
          <h1 className="mt-3 max-w-3xl text-5xl md:text-7xl">{h.title}</h1>
          <p className="mt-6 max-w-xl text-lg">{h.lead}</p>
          <p className="mt-8"><Link href={`/${lang}/menu`} className="btn btn-accent" data-testid="hero-order">{h.cta}</Link></p>
        </div>
      </section>
      <section className="mx-auto my-12 grid max-w-6xl gap-4 px-4 md:grid-cols-2">
        <div className="card"><h2 className="text-3xl">{h.hoursTitle}</h2><p className="mt-2">{h.hours}</p></div>
        <div className="card"><h2 className="text-3xl">{h.rulesTitle}</h2><p className="mt-2">{h.rules}</p></div>
      </section>
    </div>
  );
}
