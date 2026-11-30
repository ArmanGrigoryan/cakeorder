import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { addDays, todayIn } from "../src/lib/common";
import { depositFor, openDay } from "../src/lib/rules";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL }) });

type V = [string, string, string, number]; // EN, NL, FR, cents
type P = { slug: string; en: string; nl: string; fr: string; den: string; dnl: string; dfr: string; lead: number; cutoff: number; max: number; custom?: boolean; variants: V[] };
const FLAVOURS = [{ id: "choc", en: "Chocolate", nl: "Chocolade", fr: "Chocolat" }, { id: "vanilla", en: "Vanilla", nl: "Vanille", fr: "Vanille" }, { id: "velvet", en: "Red velvet", nl: "Red velvet", fr: "Red velvet" }];
const MENU: [string, string, string, string, P[]][] = [
  ["cakes", "Cakes", "Taarten", "Gâteaux", [
    { slug: "celebration-cake", en: "Celebration cake", nl: "Feesttaart", fr: "Gâteau de fête", den: "Layered cake in your flavour with a message on top. Made to order.", dnl: "Gelaagde taart in jouw smaak met een boodschap erop. Op bestelling gemaakt.", dfr: "Gâteau en couches à votre saveur avec un message dessus. Fait sur commande.", lead: 3, cutoff: 14, max: 4, custom: true, variants: [["6 persons", "6 personen", "6 personnes", 3200], ["10 persons", "10 personen", "10 personnes", 4800], ["16 persons", "16 personen", "16 personnes", 7200]] },
    { slug: "apple-pie", en: "Apple pie", nl: "Appeltaart", fr: "Tarte aux pommes", den: "Classic apple pie with cinnamon and raisins.", dnl: "Klassieke appeltaart met kaneel en rozijnen.", dfr: "Tarte aux pommes classique à la cannelle et aux raisins.", lead: 1, cutoff: 16, max: 8, variants: [["Whole pie", "Hele taart", "Tarte entière", 1800]] },
  ]],
  ["pastries", "Pastries", "Gebak", "Pâtisseries", [
    { slug: "croissant", en: "Croissant", nl: "Croissant", fr: "Croissant", den: "Butter croissant, baked this morning.", dnl: "Boterkoek-croissant, vanochtend gebakken.", dfr: "Croissant au beurre, cuit ce matin.", lead: 0, cutoff: 11, max: 60, variants: [["Piece", "Stuk", "Pièce", 180]] },
    { slug: "eclair", en: "Coffee éclair", nl: "Koffie-éclair", fr: "Éclair au café", den: "Choux pastry with coffee cream.", dnl: "Soezendeeg met koffiecrème.", dfr: "Pâte à choux à la crème au café.", lead: 1, cutoff: 16, max: 20, variants: [["Piece", "Stuk", "Pièce", 340]] },
  ]],
  ["bread", "Bread", "Brood", "Pain", [
    { slug: "sourdough", en: "Sourdough loaf", nl: "Zuurdesembrood", fr: "Pain au levain", den: "Slow-fermented sourdough, crisp crust.", dnl: "Langzaam gefermenteerd zuurdesem, krokante korst.", dfr: "Levain à fermentation lente, croûte croustillante.", lead: 1, cutoff: 17, max: 20, variants: [["Loaf", "Brood", "Pain", 520]] },
  ]],
];

async function main() {
  await db.activityLog.deleteMany();
  await db.message.deleteMany();
  await db.orderLine.deleteMany();
  await db.order.deleteMany();
  await db.dayStock.deleteMany();
  await db.variant.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.user.deleteMany();

  const hash = await bcrypt.hash("demo1234", 10);
  await db.user.create({ data: { email: "owner@cakeorder.demo", name: "Demo Owner", passwordHash: hash, role: "OWNER" } });
  await db.user.create({ data: { email: "staff@cakeorder.demo", name: "Demo Baker", passwordHash: hash, role: "STAFF" } });

  const prod: Record<string, { id: string; name: string; max: number; variants: { id: string; name: string; cents: number }[] }> = {};
  for (const [ci, [slug, en, nl, fr, products]] of MENU.entries()) {
    const cat = await db.category.create({ data: { slug, nameEn: en, nameNl: nl, nameFr: fr, position: ci * 10 } });
    for (const [pi, p] of products.entries()) {
      const row = await db.product.create({
        data: { slug: p.slug, categoryId: cat.id, nameEn: p.en, nameNl: p.nl, nameFr: p.fr, descEn: p.den, descNl: p.dnl, descFr: p.dfr, leadDays: p.lead, cutoffHour: p.cutoff, dailyMax: p.max, custom: !!p.custom, flavours: p.custom ? FLAVOURS : [], position: pi * 10, variants: { create: p.variants.map(([ve, vn, vf, cents], vi) => ({ nameEn: ve, nameNl: vn, nameFr: vf, priceCents: cents, position: vi * 10 })) } },
        include: { variants: { orderBy: { position: "asc" } } },
      });
      prod[p.slug] = { id: row.id, name: p.en, max: p.max, variants: row.variants.map((v) => ({ id: v.id, name: v.nameEn, cents: v.priceCents })) };
    }
  }

  const today = todayIn(new Date());
  const open = (from: number) => { for (let n = from; n < 40; n++) { const d = addDays(today, n); if (openDay(d)) return d; } throw new Error("no day"); };
  type L = { slug: string; variant?: number; qty: number; flavour?: string; inscription?: string };
  const mk = async (name: string, email: string, token: string, day: Date, window: number, lines: L[], status: "PENDING_DEPOSIT" | "CONFIRMED" | "READY" | "COLLECTED") => {
    const priced = lines.map((l) => { const p = prod[l.slug]; const v = p.variants[l.variant ?? 0]; return { l, p, v }; });
    const total = priced.reduce((s, x) => s + x.v.cents * x.l.qty, 0);
    const custom = priced.some((x) => x.l.flavour);
    const units = new Map<string, number>();
    for (const x of priced) units.set(x.p.id, (units.get(x.p.id) ?? 0) + x.l.qty);
    for (const [productId, qty] of units) {
      const max = Object.values(prod).find((p) => p.id === productId)!.max;
      await db.dayStock.upsert({ where: { productId_day: { productId, day } }, update: { ordered: { increment: qty } }, create: { productId, day, max, ordered: qty } });
    }
    await db.order.create({
      data: {
        token, name, email, phone: "0470 12 34 56", pickupDay: day, windowStart: window, status, totalCents: total, depositCents: custom ? depositFor(total, true) : 0,
        depositPaidAt: custom && status !== "PENDING_DEPOSIT" ? new Date() : null, expiresAt: status === "PENDING_DEPOSIT" ? addDays(new Date(), 7) : null, // the demo hold is longer than the real 24 hours so the demo link keeps working
        lines: { create: priced.map((x) => ({ productId: x.p.id, variantId: x.v.id, name: x.p.name, variantName: x.v.name, flavour: x.l.flavour ?? null, inscription: x.l.inscription ?? null, qty: x.l.qty, unitCents: x.v.cents, lineCents: x.v.cents * x.l.qty })) },
      },
    });
  };
  await mk("Demo Customer", "demo@example.com", "demo-order-token", open(3), 10 * 60, [{ slug: "eclair", qty: 4 }, { slug: "sourdough", qty: 1 }], "CONFIRMED");
  await mk("Dana Deposit", "dana@example.com", "demo-deposit-token", open(5), 14 * 60, [{ slug: "celebration-cake", variant: 1, qty: 1, flavour: "Chocolate", inscription: "Happy Birthday Dana!" }], "PENDING_DEPOSIT");
  await mk("Ruth Ready", "ruth@example.com", "seed-ready", open(1), 9 * 60, [{ slug: "croissant", qty: 6 }], "READY");
  await mk("Piet Past", "piet@example.com", "seed-collected", addDays(today, -7), 11 * 60, [{ slug: "apple-pie", qty: 1 }], "COLLECTED");
  console.log("Seeded.");
}

main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
