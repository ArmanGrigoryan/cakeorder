import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { orderAction } from "../actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Flash } from "@/components/Flash";
import { dayString, parseDay, todayIn } from "@/lib/common";
import { db } from "@/lib/db";
import { expireStale } from "@/lib/bakery";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function Orders({ params, searchParams }: PageProps<"/[lang]/admin/orders">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang, ["OWNER", "STAFF"]);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.od;
  await expireStale();
  const day = parseDay(typeof sp.day === "string" ? sp.day : "") ?? todayIn(new Date());
  const ds = dayString(day);
  const rows = await db.order.findMany({ where: { pickupDay: day }, orderBy: [{ windowStart: "asc" }, { number: "asc" }], include: { lines: { orderBy: { id: "asc" } } } });
  const btn = "btn btn-ghost !min-h-[34px] !px-3";
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return (
    <div>
      <AutoRefresh seconds={20} />
      <h1 className="text-4xl md:text-5xl">{t.title}</h1>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="day">{t.day}</label><input id="day" name="day" type="date" className="field" defaultValue={ds} data-testid="admin-day" /></div>
        <button className="btn" data-testid="admin-show">{t.show}</button>
      </form>
      <Flash sp={sp} errors={d.admin.errors} ok={d.admin.done} />
      {rows.length === 0 ? <p className="mt-6 text-muted" data-testid="none">{t.none}</p> : (
        <ul className="mt-6 grid gap-4" data-testid="orders">
          {rows.map((o) => (
            <li key={o.id} className="card" data-testid="order-row" data-status={o.status} data-customer={o.email} data-number={o.number}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="text-xl font-bold">#{o.number} · {t.at.replace("{time}", hm(o.windowStart))} · {formatPrice(o.totalCents, lang)}{o.depositCents > 0 ? ` · ${t.deposit.replace("{amount}", formatPrice(o.depositCents, lang))}` : ""}</p><p className="byline">{o.name} · {o.phone} · {o.email}</p></div>
                <span className="chip">{d.od.status[o.status]}</span>
              </div>
              <ul className="mt-2">{o.lines.map((l) => <li key={l.id}>{l.qty} × {l.name} ({l.variantName}){(l.flavour || l.inscription) && <span className="byline"> · {[l.flavour, l.inscription ? `“${l.inscription}”` : null].filter(Boolean).join(" · ")}</span>}</li>)}</ul>
              {o.note && <p className="mt-1 text-sm"><strong>!</strong> {o.note}</p>}
              <div className="mt-3 flex flex-wrap items-end gap-3">
                {o.status === "CONFIRMED" && <form action={orderAction.bind(null, lang, o.id, "READY", ds)}><button className="btn !min-h-[38px]" data-testid="ready">{t.ready}</button></form>}
                {o.status === "READY" && <form action={orderAction.bind(null, lang, o.id, "COLLECTED", ds)}><button className="btn !min-h-[38px]" data-testid="collected">{t.collected}</button></form>}
                {(o.status === "PENDING_DEPOSIT" || o.status === "CONFIRMED" || o.status === "READY") && (
                  <form action={orderAction.bind(null, lang, o.id, "CANCELLED", ds)} className="flex flex-wrap items-end gap-2">
                    <div><label className="sr-only" htmlFor={`r-${o.id}`}>{t.reason}</label><input id={`r-${o.id}`} name="reason" className="field !min-h-[38px]" placeholder={t.reason} maxLength={200} data-testid="cancel-reason" /></div>
                    <button className={btn} data-testid="cancel">{t.cancel}</button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
