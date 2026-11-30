"use client";

import { useActionState } from "react";
import { orderAction, type OrderState } from "./actions";

type D = Record<string, string>;

/** Pickup time and the customer's details. The server re-prices the basket and re-checks lead times and production limits. */
export function CheckoutForm({ lang, day, windows, t, errors }: { lang: string; day: string; windows: { m: number; label: string }[]; t: D; errors: D }) {
  const [state, action, pending] = useActionState<OrderState, FormData>(orderAction.bind(null, lang), null);
  const msg = state?.error ? (errors[state.error] ?? errors.generic) : null;
  const v = state?.values;
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="day" value={day} />
      <div><label className="label" htmlFor="window">{t.window}</label>
        <select id="window" name="windowStart" className="field max-w-xs" defaultValue={windows[0]?.m} data-testid="pick-window">{windows.map((w) => <option key={w.m} value={w.m}>{w.label}</option>)}</select></div>
      <h2 className="text-xl">{t.details}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="name">{t.name}</label><input id="name" name="name" autoComplete="name" className="field" required minLength={2} maxLength={80} defaultValue={v?.name} /></div>
        <div><label className="label" htmlFor="email">{t.email}</label><input id="email" name="email" type="email" autoComplete="email" className="field" required maxLength={120} defaultValue={v?.email} /></div>
        <div><label className="label" htmlFor="phone">{t.phone}</label><input id="phone" name="phone" type="tel" autoComplete="tel" className="field" required maxLength={20} defaultValue={v?.phone} /></div>
        <div><label className="label" htmlFor="note">{t.note}</label><input id="note" name="note" className="field" maxLength={300} defaultValue={v?.note} /></div>
      </div>
      <p className="text-sm text-muted">{t.pay}</p>
      <div className="hp" aria-hidden><label htmlFor="website">{t.hp}</label><input id="website" name="website" tabIndex={-1} autoComplete="off" /></div>
      {msg && <p className="err" role="alert" data-testid="order-error">{msg}</p>}
      <button className="btn w-fit" disabled={pending} data-testid="place-order">{pending ? t.submitting : t.submit}</button>
    </form>
  );
}
