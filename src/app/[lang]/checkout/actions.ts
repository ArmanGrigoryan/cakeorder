"use server";

import { redirect } from "next/navigation";
import { readCart, writeCart } from "@/lib/cart";
import { placeOrder } from "@/lib/bakery";
import { AppError } from "@/lib/svc";

export type OrderState = { error?: string; values?: Record<string, string> } | null;

/** Places the order from the basket cookie (priced again on the server). The basket is emptied only when the order is accepted. */
export async function orderAction(lang: string, _p: OrderState, fd: FormData): Promise<OrderState> {
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const values = { name: s("name"), email: s("email"), phone: s("phone"), note: s("note") };
  let token = "";
  try {
    const o = await placeOrder({ cart: await readCart(), pickupDay: s("day"), windowStart: s("windowStart"), ...values, website: String(fd.get("website") ?? "") });
    token = o.token;
  } catch (e) {
    if (e instanceof AppError) return { error: e.code, values }; // keep what was typed
    throw e;
  }
  await writeCart([]);
  redirect(`/${lang}/order/${token}?new=1`);
}
