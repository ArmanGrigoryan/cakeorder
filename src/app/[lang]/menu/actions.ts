"use server";

import { redirect } from "next/navigation";
import { addLine, readCart, writeCart } from "@/lib/cart";
import { priceCart } from "@/lib/bakery";
import { AppError } from "@/lib/svc";

/** Adds a product with its size, flavour and text to the basket cookie, after the server has checked them against the product. */
export async function addToCartAction(lang: string, productId: string, fd: FormData) {
  const flavour = String(fd.get("flavour") ?? "");
  const line = { productId, variantId: String(fd.get("variant") ?? ""), qty: Number(fd.get("qty") ?? 1), flavour: flavour || null, inscription: String(fd.get("inscription") ?? "") };
  try {
    await priceCart([line]);
  } catch (e) {
    if (e instanceof AppError) redirect(`/${lang}/menu?err=${e.code}&item=${productId}`);
    throw e;
  }
  await writeCart(addLine(await readCart(), line));
  redirect(`/${lang}/menu?added=1`);
}
