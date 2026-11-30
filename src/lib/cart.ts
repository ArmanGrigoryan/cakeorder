// The basket lives in a cookie in the visitor's browser (ids, choices and quantities only). The server prices it from the database every time,
// so editing the cookie cannot change a price or skip a lead time.
import { cookies } from "next/headers";
import type { CartLine } from "@/lib/bakery";

const CART = "basket";
const OPTS = { path: "/", httpOnly: true, sameSite: "lax" as const, maxAge: 60 * 60 * 24 * 3 };

export async function readCart(): Promise<CartLine[]> {
  try {
    const raw = (await cookies()).get(CART)?.value;
    const v = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(v)) return [];
    return v
      .filter((l): l is CartLine => l && typeof l.productId === "string" && typeof l.variantId === "string" && Number.isInteger(l.qty) && (l.flavour === null || typeof l.flavour === "string") && typeof l.inscription === "string")
      .slice(0, 10);
  } catch {
    return [];
  }
}
export async function writeCart(cart: CartLine[]) {
  const jar = await cookies();
  if (cart.length === 0) jar.delete(CART);
  else jar.set(CART, JSON.stringify(cart), OPTS);
}
/** Merges identical lines (same product, size, flavour and text) by adding their quantities. */
export function addLine(cart: CartLine[], line: CartLine): CartLine[] {
  const key = (l: CartLine) => `${l.productId}|${l.variantId}|${l.flavour ?? ""}|${l.inscription}`;
  const found = cart.find((l) => key(l) === key(line));
  if (found) return cart.map((l) => (l === found ? { ...l, qty: Math.min(50, l.qty + line.qty) } : l));
  return [...cart, line];
}
