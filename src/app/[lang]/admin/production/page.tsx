import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { dayString, parseDay, todayIn } from "@/lib/common";
import { production } from "@/lib/bakery";
import { requireUser } from "@/lib/session";
import { pick } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Production({ params, searchParams }: PageProps<"/[lang]/admin/production">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang, ["OWNER", "STAFF"]);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.pd;
  const day = parseDay(typeof sp.day === "string" ? sp.day : "") ?? todayIn(new Date());
  const rows = await production(dayString(day));
  return (
    <div>
      <h1 className="text-4xl md:text-5xl">{t.title}</h1>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="day">{t.day}</label><input id="day" name="day" type="date" className="field" defaultValue={dayString(day)} data-testid="prod-day" /></div>
        <button className="btn" data-testid="prod-show">{t.show}</button>
      </form>
      <ul className="mt-6 grid gap-3" data-testid="production">
        {rows.map((r) => (
          <li key={r.product.id} className="card flex flex-wrap items-center justify-between gap-3 !py-3" data-testid="prod-row" data-slug={r.product.slug} data-ordered={r.ordered} data-max={r.max}>
            <strong>{pick(r.product, "name", lang)}</strong>
            <span className="chip">{t.units.replace("{ordered}", String(r.ordered)).replace("{max}", String(r.max))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
