// The bakery's service layer: server-side cart pricing, pickup days from lead times, daily production limits that can never be exceeded,
// deposits for custom cakes that expire when unpaid, orders with their status flow and the admin changes.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { addDays, dayString, isSpam, parseDay, slugify, todayIn, validEmail, validName, validPhone } from "@/lib/common";
import { AppError, inTx, lock, log, text, isUnique, type Tx } from "@/lib/svc";
import { MAX_LINES, MAX_QTY, canCancel, depositFor, expiryFor, flavourOk, isStale, pickupDays, validInscription, windowAllowed } from "@/lib/rules";

export const MAX_OPEN = 3;
export type CartLine = { productId: string; variantId: string; qty: number; flavour: string | null; inscription: string };
export type Flavour = { id: string; en: string; nl: string; fr: string };

export const menu = () => db.category.findMany({ orderBy: { position: "asc" }, include: { products: { where: { active: true }, orderBy: { position: "asc" }, include: { variants: { orderBy: { position: "asc" } } } } } });

/** Gives the stock back for the days of an order's lines (cancelled, expired). */
async function release(tx: Tx, orderId: string) {
  const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
  const perProduct = new Map<string, number>();
  for (const l of o.lines) perProduct.set(l.productId, (perProduct.get(l.productId) ?? 0) + l.qty);
  for (const [productId, qty] of perProduct) await tx.$executeRaw`UPDATE "DayStock" SET "ordered" = GREATEST("ordered" - ${qty}, 0) WHERE "productId" = ${productId} AND "day" = ${dayString(o.pickupDay)}::date`;
}

/** Orders whose deposit was not paid within 24 hours expire and give their production slots back. Runs before availability checks and listings. */
export async function expireStale(now = new Date()) {
  const stale = await db.order.findMany({ where: { status: "PENDING_DEPOSIT", expiresAt: { lte: now } }, select: { id: true } });
  for (const { id } of stale) {
    await inTx(async (tx) => {
      const u = await tx.order.updateMany({ where: { id, status: "PENDING_DEPOSIT", expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
      if (u.count === 0) return; // paid or cancelled in the meantime
      await release(tx, id);
      await log(tx, "system", "order.expired", "Order", id);
    });
  }
  return stale.length;
}

export type PricedLine = { productId: string; variantId: string; name: string; variantName: string; flavour: string | null; inscription: string | null; qty: number; unitCents: number; lineCents: number; custom: boolean; leadDays: number; cutoffHour: number };

/** Prices a cart from the database; refuses unknown, unavailable or badly customised lines with a code. */
export async function priceCart(cart: CartLine[], tx: Tx | typeof db = db) {
  if (cart.length === 0 || cart.length > MAX_LINES) throw new AppError("EMPTY_CART");
  const products = await tx.product.findMany({ where: { id: { in: cart.map((l) => l.productId) } }, include: { variants: true } });
  const lines: PricedLine[] = [];
  for (const l of cart) {
    const p = products.find((x) => x.id === l.productId);
    if (!p || !p.active) throw new AppError("PRODUCT_GONE");
    if (!p.available) throw new AppError("PRODUCT_PAUSED");
    const v = p.variants.find((x) => x.id === l.variantId);
    if (!v) throw new AppError("BAD_VARIANT");
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > MAX_QTY) throw new AppError("INVALID");
    const flavours = p.flavours as Flavour[];
    if (!flavourOk(p.custom, flavours, l.flavour)) throw new AppError("BAD_FLAVOUR");
    const inscription = l.inscription.trim();
    if (!validInscription(inscription) || (inscription && !p.custom)) throw new AppError("BAD_INSCRIPTION");
    lines.push({ productId: p.id, variantId: v.id, name: p.nameEn, variantName: v.nameEn, flavour: l.flavour ? flavours.find((f) => f.id === l.flavour)!.en : null, inscription: inscription || null, qty: l.qty, unitCents: v.priceCents, lineCents: v.priceCents * l.qty, custom: p.custom, leadDays: p.leadDays, cutoffHour: p.cutoffHour });
  }
  const totalCents = lines.reduce((s, l) => s + l.lineCents, 0);
  const hasCustom = lines.some((l) => l.custom);
  return { lines, totalCents, hasCustom, depositCents: depositFor(totalCents, hasCustom) };
}

const unitsByProduct = (lines: PricedLine[]) => { const m = new Map<string, number>(); for (const l of lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty); return m; };

/** Pickup days for a cart: every open day from the earliest one (lead times, cut-offs) up to 30 days ahead, marked as possible or sold out. */
export async function pickupOptions(cart: CartLine[], now = new Date()): Promise<{ day: string; ok: boolean }[]> {
  await expireStale(now);
  const priced = await priceCart(cart);
  const days = pickupDays(now, priced.lines);
  const units = unitsByProduct(priced.lines);
  const products = await db.product.findMany({ where: { id: { in: [...units.keys()] } }, select: { id: true, dailyMax: true } });
  const stock = days.length ? await db.dayStock.findMany({ where: { productId: { in: [...units.keys()] }, day: { gte: days[0], lte: days[days.length - 1] } } }) : [];
  return days.map((d) => ({
    day: dayString(d),
    ok: [...units].every(([id, qty]) => {
      const row = stock.find((s) => s.productId === id && dayString(s.day) === dayString(d));
      const max = row?.max ?? products.find((p) => p.id === id)!.dailyMax;
      return (row?.ordered ?? 0) + qty <= max;
    }),
  }));
}

const orderInput = z.object({
  cart: z.array(z.object({ productId: z.string().min(1), variantId: z.string().min(1), qty: z.coerce.number().int(), flavour: z.string().nullable(), inscription: z.string().max(60) })).max(MAX_LINES),
  pickupDay: z.string(), windowStart: z.coerce.number().int(),
  name: z.string().trim(), email: z.string().trim(), phone: z.string().trim(), note: z.string().trim().max(300).optional(), website: z.string().optional(),
});

/** Takes production capacity for the pickup day in one guarded statement per product; the transaction is all or nothing. */
async function takeUnits(tx: Tx, day: Date, units: Map<string, number>) {
  const products = await tx.product.findMany({ where: { id: { in: [...units.keys()] } }, select: { id: true, dailyMax: true } });
  await tx.dayStock.createMany({ data: products.map((p) => ({ productId: p.id, day, max: p.dailyMax, ordered: 0 })), skipDuplicates: true });
  for (const [productId, qty] of units) {
    const n = await tx.$executeRaw`UPDATE "DayStock" SET "ordered" = "ordered" + ${qty} WHERE "productId" = ${productId} AND "day" = ${dayString(day)}::date AND "ordered" + ${qty} <= "max"`;
    if (n !== 1) throw new AppError("SOLD_OUT");
  }
}

/**
 * Places an order for one pickup day. Prices come from the database; the day must respect every product's lead time and cut-off; production
 * limits are taken in guarded statements; a custom cake makes the order wait for a 30% deposit that expires after 24 hours.
 */
export async function placeOrder(raw: unknown, now = new Date()) {
  const p = orderInput.safeParse(raw);
  if (!p.success) throw new AppError("INVALID");
  const i = p.data;
  if (isSpam(i.website)) throw new AppError("SPAM");
  if (!validName(i.name) || !validEmail(i.email) || !validPhone(i.phone) || i.phone === "") throw new AppError("INVALID");
  const day = parseDay(i.pickupDay);
  if (!day) throw new AppError("INVALID");
  await expireStale(now);
  const email = i.email.toLowerCase();
  if ((await db.order.count({ where: { email, status: { in: ["PENDING_DEPOSIT", "CONFIRMED", "READY"] } } })) >= MAX_OPEN) throw new AppError("TOO_MANY");
  const lines = i.cart.map((l) => ({ ...l, flavour: l.flavour || null }));
  return inTx(async (tx) => {
    await lock(tx, `day:${i.pickupDay}`);
    const c = await priceCart(lines, tx);
    if (!pickupDays(now, c.lines).some((d) => dayString(d) === i.pickupDay)) throw new AppError(day < todayIn(now) || day > addDays(todayIn(now), 30) ? "OUT_OF_WINDOW" : "TOO_SOON");
    if (!windowAllowed(day, i.windowStart, now)) throw new AppError("BAD_WINDOW");
    await takeUnits(tx, day, unitsByProduct(c.lines));
    const o = await tx.order.create({
      data: {
        token: randomBytes(18).toString("base64url"), name: i.name, email, phone: i.phone, pickupDay: day, windowStart: i.windowStart, status: c.hasCustom ? "PENDING_DEPOSIT" : "CONFIRMED",
        totalCents: c.totalCents, depositCents: c.depositCents, expiresAt: c.hasCustom ? expiryFor(now) : null, note: i.note || null, placedAt: now,
        lines: { create: c.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, name: l.name, variantName: l.variantName, flavour: l.flavour, inscription: l.inscription, qty: l.qty, unitCents: l.unitCents, lineCents: l.lineCents })) },
      },
    });
    await log(tx, "customer", "order.placed", "Order", o.id, `#${o.number} ${i.pickupDay} ${c.totalCents}`);
    return o;
  });
}

export async function orderByToken(token: string, now = new Date()) {
  await expireStale(now);
  return db.order.findUnique({ where: { token }, include: { lines: { orderBy: { id: "asc" } } } });
}

/** The customer pays the deposit (a demo button): the order becomes confirmed, unless the 24 hours have passed. */
export async function payDeposit(token: string, now = new Date()) {
  await expireStale(now);
  const o = await db.order.findUnique({ where: { token } });
  if (!o) throw new AppError("NOT_FOUND");
  if (o.status === "EXPIRED") throw new AppError("EXPIRED");
  if (o.status !== "PENDING_DEPOSIT" || isStale(o, now)) throw new AppError("BAD_STATE");
  const u = await db.order.updateMany({ where: { id: o.id, status: "PENDING_DEPOSIT" }, data: { status: "CONFIRMED", depositPaidAt: now, expiresAt: null } });
  if (u.count === 0) throw new AppError("BAD_STATE");
  await log(db, "customer", "deposit.paid", "Order", o.id);
}

async function cancel(id: string, from: ("PENDING_DEPOSIT" | "CONFIRMED" | "READY")[], actor: string, reason: string | null) {
  await inTx(async (tx) => {
    const o = await tx.order.findUniqueOrThrow({ where: { id } });
    await lock(tx, `day:${dayString(o.pickupDay)}`);
    const u = await tx.order.updateMany({ where: { id, status: { in: from } }, data: { status: "CANCELLED", cancelReason: reason } });
    if (u.count === 0) throw new AppError("BAD_STATE");
    await release(tx, id);
    await log(tx, actor, "order.cancelled", "Order", id);
  });
}
/** The customer cancels until 48 hours before the pickup day opens; the production slots are free again at once. */
export async function customerCancel(token: string, now = new Date()) {
  const o = await db.order.findUnique({ where: { token } });
  if (!o) throw new AppError("NOT_FOUND");
  if (o.status !== "PENDING_DEPOSIT" && o.status !== "CONFIRMED") throw new AppError("BAD_STATE");
  if (!canCancel(o.pickupDay, now)) throw new AppError("LATE");
  await cancel(o.id, ["PENDING_DEPOSIT", "CONFIRMED"], "customer", "Cancelled by the customer");
}

/**
 * The bakery: mark an order ready (from the day before the pickup day), collected (on or after the pickup day), or cancel it with a reason
 * (until it is collected). One change wins.
 */
export async function setStatus(id: string, to: "READY" | "COLLECTED" | "CANCELLED", actor: string, reason = "", now = new Date()) {
  const o = await db.order.findUnique({ where: { id } });
  if (!o) throw new AppError("NOT_FOUND");
  const today = todayIn(now);
  if (to === "READY") {
    if (o.status !== "CONFIRMED") throw new AppError("BAD_STATE");
    if (today < addDays(o.pickupDay, -1)) throw new AppError("TOO_EARLY");
    const u = await db.order.updateMany({ where: { id, status: "CONFIRMED" }, data: { status: "READY" } });
    if (u.count === 0) throw new AppError("BAD_STATE");
  } else if (to === "COLLECTED") {
    if (o.status !== "READY") throw new AppError("BAD_STATE");
    if (today < o.pickupDay) throw new AppError("TOO_EARLY");
    const u = await db.order.updateMany({ where: { id, status: "READY" }, data: { status: "COLLECTED" } });
    if (u.count === 0) throw new AppError("BAD_STATE");
  } else {
    if (reason.trim().length < 2 || reason.length > 200) throw new AppError("INVALID");
    if (!["PENDING_DEPOSIT", "CONFIRMED", "READY"].includes(o.status)) throw new AppError("BAD_STATE");
    return cancel(id, ["PENDING_DEPOSIT", "CONFIRMED", "READY"], actor, reason.trim());
  }
  await log(db, actor, `order.${to.toLowerCase()}`, "Order", id);
}

// ---- Admin ----
export async function setProductAvailable(id: string, available: boolean, actor: string) {
  const r = await db.product.updateMany({ where: { id }, data: { available } });
  if (r.count === 0) throw new AppError("NOT_FOUND");
  await log(db, actor, available ? "product.on" : "product.paused", "Product", id);
}
const productInput = z.object({
  categoryId: z.string().min(1), nameEn: text(2, 60), nameNl: text(2, 60), nameFr: text(2, 60), descEn: text(2, 200), descNl: text(2, 200), descFr: text(2, 200),
  leadDays: z.coerce.number().int().min(0).max(14), cutoffHour: z.coerce.number().int().min(6).max(20), dailyMax: z.coerce.number().int().min(0).max(500), custom: z.boolean().default(false),
  priceCents: z.coerce.number().int().min(100).max(100_000),
});
/** Adds a product (one variant) or edits one. The daily limit cannot drop below what is already promised for a coming day; stock limits follow. */
export async function saveProduct(id: string | null, raw: unknown, actor: string, now = new Date()) {
  const p = productInput.safeParse(raw);
  if (!p.success) throw new AppError("INVALID");
  if (!(await db.category.findUnique({ where: { id: p.data.categoryId } }))) throw new AppError("INVALID");
  const { priceCents, ...data } = p.data;
  if (id) {
    const old = await db.product.findUnique({ where: { id }, include: { variants: true } });
    if (!old) throw new AppError("NOT_FOUND");
    await inTx(async (tx) => {
      const peak = await tx.dayStock.aggregate({ where: { productId: id, day: { gte: todayIn(now) } }, _max: { ordered: true } });
      if ((peak._max.ordered ?? 0) > data.dailyMax) throw new AppError("HAS_ORDERS");
      await tx.product.update({ where: { id }, data });
      await tx.dayStock.updateMany({ where: { productId: id, day: { gte: todayIn(now) } }, data: { max: data.dailyMax } });
      if (old.variants.length === 1) await tx.variant.update({ where: { id: old.variants[0].id }, data: { priceCents } });
      await log(tx, actor, "product.updated", "Product", id);
    });
    return;
  }
  const base = slugify(p.data.nameEn) || "product";
  for (let n = 0; n < 5; n++) {
    try {
      const x = await db.product.create({ data: { ...data, slug: n === 0 ? base : `${base}-${n + 1}`, position: (await db.product.count()) * 10, variants: { create: [{ nameEn: "Standard", nameNl: "Standaard", nameFr: "Standard", priceCents }] } } });
      await log(db, actor, "product.created", "Product", x.id);
      return;
    } catch (e) {
      if (!isUnique(e)) throw e;
    }
  }
  throw new AppError("INVALID");
}
export async function setProductActive(id: string, active: boolean, actor: string) {
  const r = await db.product.updateMany({ where: { id }, data: { active } });
  if (r.count === 0) throw new AppError("NOT_FOUND");
  await log(db, actor, active ? "product.shown" : "product.hidden", "Product", id);
}

/** What has to be made for a pickup day: units ordered against the daily limit for each product. */
export async function production(dayStr: string, now = new Date()) {
  await expireStale(now);
  const day = parseDay(dayStr);
  if (!day) throw new AppError("INVALID");
  const [products, stock] = await Promise.all([db.product.findMany({ where: { active: true }, orderBy: { position: "asc" } }), db.dayStock.findMany({ where: { day } })]);
  return products.map((p) => ({ product: p, ordered: stock.find((s) => s.productId === p.id)?.ordered ?? 0, max: stock.find((s) => s.productId === p.id)?.max ?? p.dailyMax }));
}

export async function stats(now = new Date()) {
  await expireStale(now);
  const today = todayIn(now);
  const [dueToday, pending, upcoming, value] = await Promise.all([
    db.order.count({ where: { pickupDay: today, status: { in: ["CONFIRMED", "READY"] } } }),
    db.order.count({ where: { status: "PENDING_DEPOSIT" } }),
    db.order.count({ where: { status: { in: ["CONFIRMED", "READY"] }, pickupDay: { gt: today } } }),
    db.order.aggregate({ where: { pickupDay: today, status: { in: ["CONFIRMED", "READY", "COLLECTED"] } }, _sum: { totalCents: true } }),
  ]);
  return { dueToday, pending, upcoming, valueCents: value._sum.totalCents ?? 0 };
}

