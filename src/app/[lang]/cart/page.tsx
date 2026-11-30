import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { changeQtyAction, removeLineAction } from "./actions";
import { readCart } from "@/lib/cart";
import { priceCart } from "@/lib/bakery";
import { dayString } from "@/lib/common";
import { earliestPickup } from "@/lib/rules";
import { AppError } from "@/lib/svc";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";
// A basket is private to the visitor: never indexed.
export const metadata: Metadata = { title: "Basket", robots: { index: false, follow: false } };

export default async function CartPage({ params }: PageProps<"/[lang]/cart">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const d = await getDictionary(lang);
  const t = d.cart;
  const cart = await readCart();
  let c: Awaited<ReturnType<typeof priceCart>> | null = null;
  let problem: string | null = null;
  if (cart.length) {
    try {
      c = await priceCart(cart);
    } catch (e) {
      if (e instanceof AppError) problem = (d.ckerr as Record<string, string>)[e.code] ?? d.ckerr.generic;
      else throw e;
    }
  }
  const eur = (n: number) => formatPrice(n, lang);
  const btn = "btn btn-ghost !min-h-[34px] !px-3";
  const earliest = c ? earliestPickup(new Date(), c.lines) : null;
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-4xl md:text-5xl">{t.title}</h1>
      {cart.length === 0 && <p className="mt-6" data-testid="empty-cart">{t.empty} <Link className="underline" href={`/${lang}/menu`}>{d.nav.menu}</Link></p>}
      {problem && <p className="err mt-4" role="alert" data-testid="cart-problem">{t.fix.replace("{msg}", problem)}</p>}
      {cart.length > 0 && (
        <ul className="mt-6 grid gap-3" data-testid="cart-lines">
          {cart.map((l, idx) => {
            const p = c?.lines[idx];
            return (
              <li key={`${l.productId}-${idx}`} className="card flex flex-wrap items-center justify-between gap-3 !py-3" data-testid="cart-line">
                <div><p className="font-bold">{p ? `${l.qty} × ${p.name} (${p.variantName})` : `${l.qty} ×`}</p>{p && (p.flavour || p.inscription) && <p className="byline">{[p.flavour, p.inscription ? `“${p.inscription}”` : null].filter(Boolean).join(" · ")}</p>}</div>
                <div className="flex flex-wrap items-center gap-2">
                  {p && <span className="price !text-lg" data-testid="line-total">{eur(p.lineCents)}</span>}
                  <form action={changeQtyAction.bind(null, lang, idx, -1)}><button className={btn} aria-label={t.minus}>−</button></form>
                  <form action={changeQtyAction.bind(null, lang, idx, 1)}><button className={btn} aria-label={t.plus} data-testid="plus">+</button></form>
                  <form action={removeLineAction.bind(null, lang, idx)}><button className={btn} data-testid="remove">{t.remove}</button></form>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {c && earliest && (
        <>
          <table className="sum mt-6" data-testid="cart-totals"><tbody>
            <tr className="total"><td>{t.total}</td><td data-testid="cart-total">{eur(c.totalCents)}</td></tr>
            {c.hasCustom && <tr><td>{t.deposit}</td><td data-testid="cart-deposit">{eur(c.depositCents)}</td></tr>}
          </tbody></table>
          <p className="mt-3" data-testid="earliest">{t.earliest.replace("{day}", new Intl.DateTimeFormat(`${lang}-BE`, { dateStyle: "full", timeZone: "UTC" }).format(earliest))}</p>
          <p className="mt-6"><Link href={`/${lang}/checkout`} className="btn" data-testid="to-checkout" data-earliest={dayString(earliest)}>{t.checkout}</Link></p>
        </>
      )}
    </div>
  );
}
