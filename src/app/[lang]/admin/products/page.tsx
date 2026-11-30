import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { activeAction, pauseAction, saveProductAction } from "../actions";
import { Flash } from "@/components/Flash";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Products({ params, searchParams }: PageProps<"/[lang]/admin/products">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang, ["OWNER"]);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.pr;
  const cats = await db.category.findMany({ orderBy: { position: "asc" }, include: { products: { orderBy: { position: "asc" }, include: { variants: { orderBy: { position: "asc" } } } } } });
  const btn = "btn btn-ghost !min-h-[34px] !px-3";
  return (
    <div>
      <h1 className="text-4xl md:text-5xl">{t.title}</h1>
      <Flash sp={sp} errors={d.admin.errors} ok={d.admin.done} />
      {cats.map((c) => (
        <section key={c.id} className="mt-8" aria-labelledby={`c-${c.slug}`}>
          <h2 id={`c-${c.slug}`} className="text-2xl">{pick(c, "name", lang)}</h2>
          <ul className="mt-3 grid gap-3">
            {c.products.map((p) => (
              <li key={p.id} className="card" data-testid="product-row" data-slug={p.slug} data-available={p.available ? "1" : "0"} data-active={p.active ? "1" : "0"}>
                <form action={saveProductAction.bind(null, lang, p.id)} className="grid gap-3 sm:grid-cols-4 sm:items-end">
                  <input type="hidden" name="categoryId" value={c.id} />
                  {(["nameEn", "nameNl", "nameFr"] as const).map((k) => <div key={k}><label className="label" htmlFor={`${p.slug}-${k}`}>{t[k]}</label><input id={`${p.slug}-${k}`} name={k} className="field" required minLength={2} maxLength={60} defaultValue={p[k]} /></div>)}
                  {(["descEn", "descNl", "descFr"] as const).map((k) => <input key={k} type="hidden" name={k} value={p[k]} />)}
                  <div><label className="label" htmlFor={`${p.slug}-price`}>{t.price}{p.variants.length > 1 ? " *" : ""}</label><input id={`${p.slug}-price`} name="price" inputMode="decimal" className="field" required defaultValue={(p.variants[0].priceCents / 100).toFixed(2)} disabled={p.variants.length > 1} /></div>
                  <div><label className="label" htmlFor={`${p.slug}-lead`}>{t.lead}</label><input id={`${p.slug}-lead`} name="leadDays" type="number" min={0} max={14} className="field" required defaultValue={p.leadDays} /></div>
                  <div><label className="label" htmlFor={`${p.slug}-cut`}>{t.cutoff}</label><input id={`${p.slug}-cut`} name="cutoffHour" type="number" min={6} max={20} className="field" required defaultValue={p.cutoffHour} /></div>
                  <div><label className="label" htmlFor={`${p.slug}-max`}>{t.max}</label><input id={`${p.slug}-max`} name="dailyMax" type="number" min={0} max={500} className="field" required defaultValue={p.dailyMax} data-testid={`${p.slug}-max`} /></div>
                  <label className="check-row"><input type="checkbox" name="custom" defaultChecked={p.custom} /><span>{t.custom}</span></label>
                  <button className="btn w-fit !min-h-[38px]" data-testid="product-save" disabled={p.variants.length > 1}>{d.admin.save}</button>
                </form>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="byline">{p.variants.map((v) => `${pick(v, "name", lang)} ${formatPrice(v.priceCents, lang)}`).join(" · ")}</span>
                  <form action={pauseAction.bind(null, lang, p.id, !p.available)}><button className={btn} data-testid="product-pause">{p.available ? t.pause : t.resume}</button></form>
                  <form action={activeAction.bind(null, lang, p.id, !p.active)}><button className={btn} data-testid="product-hide">{p.active ? t.hide : t.show}</button></form>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <h2 className="mt-10 text-2xl">{t.new}</h2>
      <form action={saveProductAction.bind(null, lang, null)} className="card mt-3 grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor="n-cat">{t.category}</label><select id="n-cat" name="categoryId" className="field">{cats.map((c) => <option key={c.id} value={c.id}>{pick(c, "name", lang)}</option>)}</select></div>
        {(["nameEn", "nameNl", "nameFr"] as const).map((k) => <div key={k}><label className="label" htmlFor={`n-${k}`}>{t[k]}</label><input id={`n-${k}`} name={k} className="field" required minLength={2} maxLength={60} data-testid={`new-${k}`} /></div>)}
        {(["descEn", "descNl", "descFr"] as const).map((k) => <div key={k}><label className="label" htmlFor={`n-${k}`}>{t[k]}</label><input id={`n-${k}`} name={k} className="field" required minLength={2} maxLength={200} /></div>)}
        <div><label className="label" htmlFor="n-price">{t.price}</label><input id="n-price" name="price" inputMode="decimal" className="field" required data-testid="new-price" /></div>
        <div><label className="label" htmlFor="n-lead">{t.lead}</label><input id="n-lead" name="leadDays" type="number" min={0} max={14} defaultValue={1} className="field" required /></div>
        <div><label className="label" htmlFor="n-cut">{t.cutoff}</label><input id="n-cut" name="cutoffHour" type="number" min={6} max={20} defaultValue={14} className="field" required /></div>
        <div><label className="label" htmlFor="n-max">{t.max}</label><input id="n-max" name="dailyMax" type="number" min={0} max={500} defaultValue={10} className="field" required /></div>
        <label className="check-row"><input type="checkbox" name="custom" /><span>{t.custom}</span></label>
        <button className="btn w-fit sm:col-span-3" data-testid="product-create">{t.new}</button>
      </form>
    </div>
  );
}
