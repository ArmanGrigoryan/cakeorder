import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { CheckoutForm } from "./CheckoutForm";
import { dayString, formatMinute, parseDay } from "@/lib/common";
import { readCart } from "@/lib/cart";
import { pickupOptions, priceCart } from "@/lib/bakery";
import { windowAllowed, windowStarts } from "@/lib/rules";
import { AppError } from "@/lib/svc";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";
// Private to the visitor: never indexed.
export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function Checkout({ params, searchParams }: PageProps<"/[lang]/checkout">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.ck;
  const cart = await readCart();
  if (cart.length === 0) redirect(`/${lang}/cart`);
  let options: { day: string; ok: boolean }[] = [];
  let priced: Awaited<ReturnType<typeof priceCart>>;
  try {
    priced = await priceCart(cart);
    options = await pickupOptions(cart);
  } catch (e) {
    if (e instanceof AppError) return <div className="mx-auto max-w-3xl px-4 py-12"><p className="err" role="alert" data-testid="cart-problem">{(d.ckerr as Record<string, string>)[e.code] ?? d.ckerr.generic}</p><p className="mt-4"><Link className="underline" href={`/${lang}/cart`}>{d.nav.order}</Link></p></div>;
    throw e;
  }
  const free = options.filter((o) => o.ok);
  const chosen = parseDay(one(sp.day)) && free.some((o) => o.day === one(sp.day)) ? one(sp.day) : free[0]?.day;
  const day = chosen ? parseDay(chosen)! : null;
  const now = new Date();
  const windows = day ? windowStarts(day).filter((s) => windowAllowed(day, s, now)) : [];
  const fmt = (s: string) => new Intl.DateTimeFormat(`${lang}-BE`, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(parseDay(s)!);
  const eur = (n: number) => formatPrice(n, lang);
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-4xl md:text-5xl">{t.title}</h1>
      <p className="mt-2 font-bold" data-testid="checkout-total">{d.cart.total}: {eur(priced.totalCents)}{priced.hasCustom ? ` · ${d.cart.deposit}: ${eur(priced.depositCents)}` : ""}</p>
      {options.length === 0 ? <p className="err mt-4" role="alert" data-testid="no-days">{t.noDays}</p> : (
        <form method="get" className="card mt-6 flex flex-wrap items-end gap-3">
          <div><label className="label" htmlFor="day">{t.day}</label>
            <select id="day" name="day" className="field" defaultValue={chosen} data-testid="pick-day">{options.map((o) => <option key={o.day} value={o.day} disabled={!o.ok}>{fmt(o.day)}{o.ok ? "" : ` ${t.soldOut}`}</option>)}</select></div>
          <button className="btn btn-ghost" data-testid="show">{t.show}</button>
        </form>
      )}
      {day && windows.length > 0 && <div className="mt-6"><CheckoutForm lang={lang} day={dayString(day)} windows={windows.map((m) => ({ m, label: formatMinute(m) }))} t={t} errors={d.ckerr} /></div>}
      {day && windows.length === 0 && <p className="err mt-4" role="alert" data-testid="no-windows">{t.noDays}</p>}
    </div>
  );
}
