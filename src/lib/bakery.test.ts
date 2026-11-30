import { afterAll, describe, expect, it } from "vitest";
import { parseDay } from "./common";
import { db } from "./db";
import { customerCancel, expireStale, payDeposit, pickupOptions, placeOrder, priceCart, production, saveProduct, setProductAvailable, setStatus, type CartLine } from "./bakery";
import { codeOf } from "./svc";

const stamp = Date.now().toString(36);
let n = 0;
const mail = () => `c${++n}-${stamp}@it.example`;
const now = new Date("2040-03-13T10:00:00Z"); // Tuesday 11:00 in Brussels
const FRI = "2040-03-16", SAT = "2040-03-17", SUN = "2040-03-18", MON = "2040-03-19", TUE = "2040-03-20";
const H = 3_600_000;
let catId = "";

async function product(label: string, o: { lead?: number; cutoff?: number; max?: number; custom?: boolean; price?: number } = {}) {
  const p = await db.product.create({
    data: {
      slug: `it-${label.toLowerCase()}-${++n}-${stamp}`, categoryId: catId, nameEn: `IT ${label}`, nameNl: `IT ${label}`, nameFr: `IT ${label}`, descEn: "A bake for the tests.", descNl: "Een bakproduct voor de tests.", descFr: "Un produit pour les tests.",
      leadDays: o.lead ?? 0, cutoffHour: o.cutoff ?? 12, dailyMax: o.max ?? 10, custom: !!o.custom, flavours: o.custom ? [{ id: "choc", en: "Chocolate", nl: "Chocolade", fr: "Chocolat" }, { id: "vanilla", en: "Vanilla", nl: "Vanille", fr: "Vanille" }] : [],
      variants: { create: [{ nameEn: "Standard", nameNl: "Standaard", nameFr: "Standard", priceCents: o.price ?? 500 }] },
    },
    include: { variants: true },
  });
  return { p, v: p.variants[0].id };
}
const line = (x: { p: { id: string }; v: string }, qty = 1, o: Partial<CartLine> = {}): CartLine => ({ productId: x.p.id, variantId: x.v, qty, flavour: null, inscription: "", ...o });
const order = (cart: CartLine[], over: Record<string, unknown> = {}, at = now) =>
  placeOrder({ cart, pickupDay: FRI, windowStart: 10 * 60, name: "IT Customer", email: mail(), phone: "0470 12 34 56", ...over }, at);
const stock = async (id: string, day: string) => (await db.dayStock.findUnique({ where: { productId_day: { productId: id, day: parseDay(day)! } } }))?.ordered ?? 0;

afterAll(async () => {
  await db.order.deleteMany({ where: { email: { endsWith: "@it.example" } } });
  await db.product.deleteMany({ where: { slug: { startsWith: "it-" } } });
  await db.category.deleteMany({ where: { slug: { startsWith: "it-" } } });
  await db.activityLog.deleteMany({ where: { actor: { in: ["it-admin", "system", "customer"] }, entity: "Order" } });
  await db.activityLog.deleteMany({ where: { actor: "it-admin" } });
});

describe("cart pricing and customisation", () => {
  it("is priced on the server; flavour and inscription rules are enforced", async () => {
    catId = (await db.category.create({ data: { slug: `it-cat-${stamp}`, nameEn: "IT Cat", nameNl: "IT Cat", nameFr: "IT Cat" } })).id;
    const roll = await product("Roll", { price: 350 });
    const cake = await product("Cake", { custom: true, price: 4800, lead: 3, cutoff: 14 });
    const other = await product("Other");
    const p = await priceCart([line(roll, 4), line(cake, 1, { flavour: "choc", inscription: "Happy Birthday Léa!" })]);
    expect([p.totalCents, p.hasCustom, p.depositCents]).toEqual([4 * 350 + 4800, true, Math.round((4 * 350 + 4800) * 0.3)]);
    expect(p.lines[1]).toMatchObject({ flavour: "Chocolate", inscription: "Happy Birthday Léa!" });
    expect(await codeOf(priceCart([line(cake, 1)]))).toBe("BAD_FLAVOUR"); // a custom cake needs a flavour
    expect(await codeOf(priceCart([line(cake, 1, { flavour: "mango" })]))).toBe("BAD_FLAVOUR");
    expect(await codeOf(priceCart([line(roll, 1, { flavour: "choc" })]))).toBe("BAD_FLAVOUR"); // other products take none
    expect(await codeOf(priceCart([line(cake, 1, { flavour: "choc", inscription: "x".repeat(31) })]))).toBe("BAD_INSCRIPTION");
    expect(await codeOf(priceCart([line(cake, 1, { flavour: "choc", inscription: "<b>hi</b>" })]))).toBe("BAD_INSCRIPTION");
    expect(await codeOf(priceCart([line(roll, 1, { inscription: "Hello" })]))).toBe("BAD_INSCRIPTION"); // only custom cakes carry text
    expect(await codeOf(priceCart([{ ...line(roll, 1), variantId: other.v }]))).toBe("BAD_VARIANT");
    expect(await codeOf(priceCart([line(roll, 0)]))).toBe("INVALID");
    expect(await codeOf(priceCart([line(roll, 51)]))).toBe("INVALID");
    expect(await codeOf(priceCart([{ ...line(roll, 1), productId: "missing" }]))).toBe("PRODUCT_GONE");
    expect(await codeOf(priceCart([]))).toBe("EMPTY_CART");
    await setProductAvailable(roll.p.id, false, "it-admin");
    expect(await codeOf(priceCart([line(roll, 1)]))).toBe("PRODUCT_PAUSED");
    await setProductAvailable(roll.p.id, true, "it-admin");
  });
});

describe("pickup days and production limits", () => {
  it("shows open days from the earliest one, marking those where the products are sold out", async () => {
    const roll = await product("Bun", { max: 4 });
    const days = await pickupOptions([line(roll, 3)], now);
    expect(days[0]).toEqual({ day: "2040-03-13", ok: true }); // same-day product, ordered before its 12:00 cut-off
    expect(days.map((d) => d.day)).not.toContain(MON); // closed
    await order([line(roll, 3)], { pickupDay: SAT, windowStart: 9 * 60 });
    const after = await pickupOptions([line(roll, 2)], now);
    expect(after.find((d) => d.day === SAT)).toEqual({ day: SAT, ok: false }); // 3 of 4 are taken: two more do not fit
    expect(after.find((d) => d.day === FRI)?.ok).toBe(true);
    expect((await pickupOptions([line(roll, 1)], now)).find((d) => d.day === SAT)?.ok).toBe(true); // one more does
  });

  it("promises exactly the daily limit, sums the same product over lines, and is all or nothing across products", async () => {
    const a = await product("Tart", { max: 6 });
    const b = await product("Scone", { max: 2 });
    await order([line(a, 4)], { pickupDay: SUN, windowStart: 9 * 60 });
    await order([line(a, 1), line(a, 1, { })], { pickupDay: SUN, windowStart: 9 * 60 + 30 }); // two lines of the same product: 2 units, exactly the limit
    expect(await stock(a.p.id, SUN)).toBe(6);
    expect(await codeOf(order([line(a, 1)], { pickupDay: SUN, windowStart: 10 * 60 }))).toBe("SOLD_OUT");
    expect(await codeOf(order([line(a, 1), line(b, 3)], { pickupDay: TUE }))).toBe("SOLD_OUT"); // the scones do not fit
    expect([await stock(a.p.id, TUE), await stock(b.p.id, TUE)]).toEqual([0, 0]); // and the tarts were not taken either
    await db.dayStock.findFirstOrThrow({ where: { productId: a.p.id } });
    await expect(db.$executeRaw`UPDATE "DayStock" SET "ordered" = 7 WHERE "productId" = ${a.p.id}`).rejects.toThrow(); // the database holds the ceiling
  });

  it("8 customers racing for 6 units, 2 each: exactly three win", async () => {
    const x = await product("Eclair", { max: 6 });
    const r = await Promise.all(Array.from({ length: 8 }, () => order([line(x, 2)], { pickupDay: TUE, windowStart: 11 * 60 }).then(() => "ok", (e) => e.code)));
    expect(r.filter((v) => v === "ok")).toHaveLength(3);
    expect(r.filter((v) => v === "SOLD_OUT")).toHaveLength(5);
    expect(await stock(x.p.id, TUE)).toBe(6);
  });

  it("lead times, cut-off hours, closed Mondays, windows and the 30-day limit are enforced", async () => {
    const cake = await product("Lead", { lead: 3, cutoff: 14, custom: true, price: 4000 });
    const l = [line(cake, 1, { flavour: "vanilla" })];
    expect(await codeOf(order(l, { pickupDay: "2040-03-15" }))).toBe("TOO_SOON"); // needs three days
    await order(l, { pickupDay: FRI }); // Tuesday + 3 days, ordered before the 14:00 cut-off
    const late = new Date("2040-03-13T14:00:00Z"); // 15:00 in Brussels: after the cut-off the lead time counts from tomorrow
    expect(await codeOf(order(l, { pickupDay: FRI }, late))).toBe("TOO_SOON");
    await order(l, { pickupDay: SAT }, late);
    expect(await codeOf(order(l, { pickupDay: MON }))).toBe("TOO_SOON"); // closed Monday is never offered
    expect(await codeOf(order(l, { pickupDay: "2040-05-20" }))).toBe("OUT_OF_WINDOW");
    expect(await codeOf(order(l, { pickupDay: "2040-03-10" }))).toBe("OUT_OF_WINDOW");
    expect(await codeOf(order(l, { pickupDay: SAT, windowStart: 7 * 60 }))).toBe("BAD_WINDOW");
    expect(await codeOf(order(l, { pickupDay: SUN, windowStart: 14 * 60 }))).toBe("BAD_WINDOW"); // Sundays close at 13:00
    const bun = await product("Same", { cutoff: 12 });
    expect(await codeOf(order([line(bun, 1)], { pickupDay: "2040-03-13", windowStart: 11 * 60 + 30 }))).toBe("BAD_WINDOW"); // same day: window at least an hour away
    await order([line(bun, 1)], { pickupDay: "2040-03-13", windowStart: 12 * 60 });
  });
});

describe("custom cakes and the deposit", () => {
  it("a custom cake waits for a 30% deposit; paying confirms it; an unpaid one expires after 24 hours and gives its place back", async () => {
    const cake = await product("Wedding", { custom: true, price: 6000, max: 2, lead: 2 });
    const o = await order([line(cake, 1, { flavour: "choc", inscription: "Mazel tov" })], { pickupDay: FRI });
    expect([o.status, o.depositCents, o.totalCents]).toEqual(["PENDING_DEPOSIT", 1800, 6000]);
    expect(o.expiresAt?.getTime()).toBe(now.getTime() + 24 * H);
    expect(await stock(cake.p.id, FRI)).toBe(1);
    await payDeposit(o.token, new Date(now.getTime() + H));
    const paid = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect([paid.status, paid.expiresAt, paid.depositPaidAt === null]).toEqual(["CONFIRMED", null, false]);
    expect(await codeOf(payDeposit(o.token, now))).toBe("BAD_STATE");
    const unpaid = await order([line(cake, 1, { flavour: "choc" })], { pickupDay: FRI });
    expect(await stock(cake.p.id, FRI)).toBe(2);
    expect(await codeOf(order([line(cake, 1, { flavour: "choc" })], { pickupDay: FRI }))).toBe("SOLD_OUT"); // the unpaid cake still holds its place
    const later = new Date(now.getTime() + 24 * H); // exactly 24 hours later
    expect(await expireStale(new Date(later.getTime() - 1000))).toBe(0);
    expect(await expireStale(later)).toBeGreaterThanOrEqual(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: unpaid.id } })).status).toBe("EXPIRED");
    expect(await stock(cake.p.id, FRI)).toBe(1); // the place is free again
    expect(await codeOf(payDeposit(unpaid.token, later))).toBe("EXPIRED");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("CONFIRMED"); // the paid order is untouched
  });
  it("paying and expiring at the same moment: one wins and the stock stays right", async () => {
    const cake = await product("Race", { custom: true, price: 5000, max: 3, lead: 1 });
    const o = await order([line(cake, 1, { flavour: "vanilla" })], { pickupDay: FRI });
    const at = new Date(now.getTime() + 24 * H - 1000); // one second before it would expire
    const r = await Promise.all([payDeposit(o.token, at), expireStale(new Date(now.getTime() + 24 * H))].map((p) => p.then(() => "ok", (e) => e.code)));
    expect(r).toContain("ok");
    const row = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(["CONFIRMED", "EXPIRED"]).toContain(row.status);
    expect(await stock(cake.p.id, FRI)).toBe(row.status === "CONFIRMED" ? 1 : 0);
  });
});

describe("cancelling and the bakery's moves", () => {
  it("customers cancel until 48 hours before the pickup day opens; the production slots come back; late and repeated cancels are refused", async () => {
    const x = await product("Cancel", { max: 2 });
    const o = await order([line(x, 2)], { pickupDay: FRI });
    expect(await stock(x.p.id, FRI)).toBe(2);
    await customerCancel(o.token, new Date("2040-03-14T07:00:00Z")); // Friday opens 08:00 CET = 07:00 UTC: exactly 48 hours before is Wednesday 07:00
    expect(await codeOf(customerCancel(o.token, now))).toBe("BAD_STATE");
    expect(await stock(x.p.id, FRI)).toBe(0);
    expect(await codeOf(customerCancel("missing", now))).toBe("NOT_FOUND");
    const late = await order([line(x, 1)], { pickupDay: FRI });
    expect(await codeOf(customerCancel(late.token, new Date("2040-03-14T07:01:00Z")))).toBe("LATE");
    await order([line(x, 2)], { pickupDay: FRI }).catch(() => undefined);
  });
  it("ready from the day before, collected on the day; cancelling needs a reason and is not possible after collection", async () => {
    const x = await product("Floor", { max: 5 });
    const o = await order([line(x, 1)], { pickupDay: FRI });
    expect(await codeOf(setStatus(o.id, "READY", "it-admin", "", new Date("2040-03-14T20:00:00Z")))).toBe("TOO_EARLY"); // two days before
    expect(await codeOf(setStatus(o.id, "COLLECTED", "it-admin", "", now))).toBe("BAD_STATE"); // not ready yet
    await setStatus(o.id, "READY", "it-admin", "", new Date("2040-03-15T09:00:00Z")); // the day before
    expect(await codeOf(setStatus(o.id, "COLLECTED", "it-admin", "", new Date("2040-03-15T09:00:00Z")))).toBe("TOO_EARLY");
    await setStatus(o.id, "COLLECTED", "it-admin", "", new Date("2040-03-16T09:00:00Z"));
    expect(await codeOf(setStatus(o.id, "CANCELLED", "it-admin", "Too late", now))).toBe("BAD_STATE");
    const c = await order([line(x, 2)], { pickupDay: FRI });
    expect(await codeOf(setStatus(c.id, "CANCELLED", "it-admin", " ", now))).toBe("INVALID");
    await setStatus(c.id, "CANCELLED", "it-admin", "Oven broke", now);
    expect(await stock(x.p.id, FRI)).toBe(1); // only the collected unit remains
    expect((await db.order.findUniqueOrThrow({ where: { id: c.id } })).cancelReason).toBe("Oven broke");
    expect(await codeOf(setStatus("missing", "READY", "it-admin", "", now))).toBe("NOT_FOUND");
    const pr = await production(FRI, now);
    expect(pr.find((r) => r.product.id === x.p.id)).toMatchObject({ ordered: 1, max: 5 });
  });
});

describe("validation and admin", () => {
  it("refuses spam, bad contact details and a fourth open order", async () => {
    const x = await product("Valid", { max: 50 });
    expect(await codeOf(order([line(x)], { website: "http://x.example" }))).toBe("SPAM");
    expect(await codeOf(order([line(x)], { email: "nope" }))).toBe("INVALID");
    expect(await codeOf(order([line(x)], { phone: "" }))).toBe("INVALID");
    expect(await codeOf(order([]))).toBe("EMPTY_CART");
    const email = mail();
    for (let k = 0; k < 3; k++) await order([line(x)], { email, windowStart: (9 + k) * 60 });
    expect(await codeOf(order([line(x)], { email }))).toBe("TOO_MANY");
  });
  it("the daily limit cannot drop below what is promised; products validate their input", async () => {
    const x = await product("Edit", { max: 6, price: 500 });
    await order([line(x, 4)], { pickupDay: FRI });
    const base = { categoryId: catId, nameEn: "IT Edit", nameNl: "IT Edit", nameFr: "IT Edit", descEn: "Updated.", descNl: "Aangepast.", descFr: "Modifié.", leadDays: 0, cutoffHour: 12, dailyMax: 6, priceCents: 500 };
    expect(await codeOf(saveProduct(x.p.id, { ...base, dailyMax: 3 }, "it-admin", now))).toBe("HAS_ORDERS"); // four are promised for Friday
    await saveProduct(x.p.id, { ...base, dailyMax: 8, priceCents: 650 }, "it-admin", now);
    expect((await db.dayStock.findUniqueOrThrow({ where: { productId_day: { productId: x.p.id, day: parseDay(FRI)! } } })).max).toBe(8);
    expect((await db.variant.findUniqueOrThrow({ where: { id: x.v } })).priceCents).toBe(650);
    expect(await codeOf(saveProduct(x.p.id, { ...base, leadDays: 20 }, "it-admin", now))).toBe("INVALID");
    expect(await codeOf(saveProduct(x.p.id, { ...base, priceCents: 5 }, "it-admin", now))).toBe("INVALID");
    expect(await codeOf(saveProduct("missing", base, "it-admin", now))).toBe("NOT_FOUND");
    await saveProduct(null, { ...base, nameEn: "IT Brand new" }, "it-admin", now);
    expect(await db.product.count({ where: { nameEn: "IT Brand new" } })).toBe(1);
  });
});
