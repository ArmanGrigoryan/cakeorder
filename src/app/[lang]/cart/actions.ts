"use server";

import { redirect } from "next/navigation";
import { readCart, writeCart } from "@/lib/cart";

export async function changeQtyAction(lang: string, index: number, delta: number) {
  const cart = await readCart();
  if (cart[index]) cart[index] = { ...cart[index], qty: Math.min(50, Math.max(1, cart[index].qty + delta)) };
  await writeCart(cart);
  redirect(`/${lang}/cart`);
}
export async function removeLineAction(lang: string, index: number) {
  await writeCart((await readCart()).filter((_, i) => i !== index));
  redirect(`/${lang}/cart`);
}
