import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { addToCartAction } from "./actions";
import { readCart } from "@/lib/cart";
import { menu, priceCart, type Flavour } from "@/lib/bakery";
import { alternates, formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]/menu">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const d = await getDictionary(lang);
  return { title: d.meta.menuTitle, description: d.meta.menuDesc, alternates: alternates(lang, "/menu") };
}

export default async function Menu({ params, searchParams }: PageProps<"/[lang]/menu">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.menu;
  const cats = await menu();
  const cart = await readCart();
  const summary = cart.length ? await priceCart(cart).then((p) => ({ n: p.lines.reduce((s, l) => s + l.qty, 0), total: p.totalCents }), () => ({ n: cart.reduce((s, l) => s + l.qty, 0), total: 0 })) : null;
  const err = typeof sp.err === "string" ? sp.err : null;
  const errItem = typeof sp.item === "string" ? sp.item : null;
  const eur = (c: number) => formatPrice(c, lang);
  const ld = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: cats.flatMap((c) => c.products).map((p, i) => ({ "@type": "ListItem", position: i + 1, item: { "@type": "Product", name: pick(p, "name", lang), description: pick(p, "desc", lang), offers: { "@type": "Offer", price: (Math.min(...p.variants.map((v) => v.priceCents)) / 100).toFixed(2), priceCurrency: "EUR" } } })) };
  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <h1 className="text-4xl md:text-5xl">{t.title}</h1>
      <p className="mt-3 text-lg text-muted">{t.lead}</p>
      {sp.added && <p className="mt-4 font-bold text-ok" role="status" data-testid="added-note">{t.added}</p>}
      {summary && <p className="mt-4"><Link href={`/${lang}/cart`} className="btn" data-testid="cart-link">{t.cartLink.replace("{n}", String(summary.n)).replace("{total}", eur(summary.total))}</Link></p>}
      {cats.map((c) => (
        <section key={c.id} className="mt-10" aria-labelledby={`c-${c.slug}`}>
          <h2 id={`c-${c.slug}`} className="text-3xl">{pick(c, "name", lang)}</h2>
          <ul className="mt-4 grid gap-4">
            {c.products.map((p) => (
              <li key={p.id} className="card" data-testid="product" data-slug={p.slug} data-available={p.available ? "1" : "0"}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="max-w-xl"><h3 className="text-xl">{pick(p, "name", lang)}</h3><p className="mt-1">{pick(p, "desc", lang)}</p>
                    <p className="byline mt-1">{p.leadDays === 0 ? t.leadSame.replace("{h}", String(p.cutoffHour)) : t.leadDays.replace("{n}", String(p.leadDays)).replace("{h}", String(p.cutoffHour))}{p.custom ? ` · ${t.custom}` : ""}</p></div>
                </div>
                {!p.available ? <p className="err mt-3" data-testid="paused">{t.paused}</p> : (
                  <form action={addToCartAction.bind(null, lang, p.id)} className="mt-4 grid gap-3">
                    <fieldset>
                      <legend className="font-bold">{t.size}</legend>
                      <div className="mt-1 grid gap-2 sm:grid-cols-3">
                        {p.variants.map((v, k) => <label key={v.id} className="check-row"><input type="radio" name="variant" value={v.id} defaultChecked={k === 0} data-testid="variant" /><span>{pick(v, "name", lang)} · {eur(v.priceCents)}</span></label>)}
                      </div>
                    </fieldset>
                    {p.custom && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div><label className="label" htmlFor={`f-${p.id}`}>{t.flavour}</label>
                          <select id={`f-${p.id}`} name="flavour" className="field" data-testid="flavour">{(p.flavours as Flavour[]).map((f) => <option key={f.id} value={f.id}>{lang === "nl" ? f.nl : lang === "fr" ? f.fr : f.en}</option>)}</select></div>
                        <div><label className="label" htmlFor={`i-${p.id}`}>{t.inscription}</label><input id={`i-${p.id}`} name="inscription" className="field" maxLength={40} data-testid="inscription" /></div>
                      </div>
                    )}
                    <div className="flex flex-wrap items-end gap-3">
                      <div><label className="label" htmlFor={`q-${p.id}`}>{t.qty}</label><input id={`q-${p.id}`} name="qty" type="number" min={1} max={50} defaultValue={1} className="field !w-24" /></div>
                      <button className="btn" data-testid="add">{t.add}</button>
                    </div>
                    {errItem === p.id && err && <p className="err" role="alert" data-testid="product-error">{(d.ckerr as Record<string, string>)[err] ?? d.ckerr.generic}</p>}
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
