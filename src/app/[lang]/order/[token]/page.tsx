import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { cancelAction, payAction } from "./actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { canCancel } from "@/lib/rules";
import { orderByToken } from "@/lib/bakery";
import { formatPrice, formatTime } from "@/lib/site";

export const dynamic = "force-dynamic";
// Private link: never indexed.
export const metadata: Metadata = { title: "Order", robots: { index: false, follow: false } };

export default async function OrderPage({ params, searchParams }: PageProps<"/[lang]/order/[token]">) {
  const { lang, token } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  const o = await orderByToken(token);
  if (!o) notFound();
  const d = await getDictionary(lang);
  const t = d.od;
  const err = typeof sp.err === "string" ? sp.err : null;
  const eur = (c: number) => formatPrice(c, lang);
  const live = o.status === "PENDING_DEPOSIT" || o.status === "CONFIRMED" || o.status === "READY";
  const cancellable = (o.status === "PENDING_DEPOSIT" || o.status === "CONFIRMED") && canCancel(o.pickupDay, new Date());
  const pickup = `${new Intl.DateTimeFormat(`${lang}-BE`, { dateStyle: "full", timeZone: "UTC" }).format(o.pickupDay)}, ${String(Math.floor(o.windowStart / 60)).padStart(2, "0")}:${String(o.windowStart % 60).padStart(2, "0")}`;
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      {live && <AutoRefresh seconds={30} />}
      <h1 className="text-4xl md:text-5xl" data-testid="order-number">{t.number.replace("{n}", String(o.number))}</h1>
      {sp.new && <p className="card mt-4" role="status" data-testid="new-note">{t.newNote}</p>}
      {sp.cancelled && <p className="mt-4 font-bold text-ok" role="status" data-testid="cancelled-note">{t.cancelled}</p>}
      {err && <p className="err mt-4" role="alert" data-testid="order-error">{(t.err as Record<string, string>)[err] ?? t.err.BAD_STATE}</p>}
      <p className="mt-4"><span className="chip" data-testid="order-status" data-status={o.status}>{t.status[o.status]}</span></p>
      <dl className="card mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
        <dt className="text-muted">{t.pickup}</dt><dd data-testid="order-pickup">{pickup}</dd>
        {o.cancelReason && <><dt className="text-muted">{t.reason}</dt><dd>{o.cancelReason}</dd></>}
      </dl>
      <ul className="mt-4 grid gap-2" data-testid="order-lines">
        {o.lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-3 border-b border-line py-1" data-testid="order-line"><span>{l.qty} × {l.name} ({l.variantName}){(l.flavour || l.inscription) && <span className="byline"> · {[l.flavour, l.inscription ? `“${l.inscription}”` : null].filter(Boolean).join(" · ")}</span>}</span><span>{eur(l.lineCents)}</span></li>
        ))}
      </ul>
      <table className="sum mt-4"><tbody><tr className="total"><td>{d.cart.total}</td><td data-testid="order-total">{eur(o.totalCents)}</td></tr></tbody></table>
      {o.status === "PENDING_DEPOSIT" && o.expiresAt && (
        <section className="card mt-6" aria-labelledby="dep" data-testid="deposit-box">
          <h2 id="dep" className="text-xl">{t.depositTitle}</h2>
          <p className="mt-2">{t.depositText.replace("{time}", `${new Intl.DateTimeFormat(`${lang}-BE`, { dateStyle: "medium", timeZone: "Europe/Brussels" }).format(o.expiresAt)} ${formatTime(o.expiresAt, lang)}`).replace("{amount}", eur(o.depositCents))}</p>
          <form action={payAction.bind(null, lang, token)} className="mt-3"><button className="btn" data-testid="pay-deposit">{t.pay}</button></form>
        </section>
      )}
      {o.depositPaidAt && o.depositCents > 0 && <p className="mt-4 text-sm" data-testid="deposit-paid">{t.paid.replace("{amount}", eur(o.depositCents))}</p>}
      {(o.status === "PENDING_DEPOSIT" || o.status === "CONFIRMED") && (cancellable ? (
        <form action={cancelAction.bind(null, lang, token)} className="mt-6"><button className="btn btn-ghost" data-testid="cancel-order">{t.cancel}</button><p className="byline mt-1">{t.cancelHint}</p></form>
      ) : <p className="mt-6 text-muted" data-testid="too-late">{t.late}</p>)}
    </div>
  );
}
