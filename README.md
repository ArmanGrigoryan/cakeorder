# Zoet & Zout – cake and bakery ordering (Leuven)

A demo bakery in three languages where everything is made to order: custom cakes with a size, a flavour and a message, pastries and bread. The basket shows the earliest pickup day for everything in it, daily production limits stop a day from being overpromised, and custom cakes hold their place for 24 hours while the customer pays a deposit.

The bakery, products and people are fictional. Nothing is baked, no email is sent and the deposit is only simulated.

## Features

**Public site (EN / NL / FR)**
- Home, the bakery menu (categories, sizes with prices, lead time and cut-off per product, paused products marked, ItemList structured data), contact form, privacy page (placeholder).
- **Basket in a cookie:** product, size, flavour and text for custom cakes, quantity, merging of identical lines, +/- and remove. The server prices the basket from the database every time, so editing the cookie cannot change a price or skip a lead time.
- **Checkout:** choose a pickup day (only open days from the earliest possible one up to 30 days ahead; sold-out days are greyed out) and a 30-minute pickup window (Tuesday to Saturday 08:00–17:00, Sunday until 13:00). The form keeps what was typed after an error.
- **Private order page** (noindex, refreshes itself): status, pickup, lines with flavour and text, total, the deposit box with a "pay deposit (demo)" button and its deadline, and a cancel button until 48 hours before the pickup day opens.
- The sitemap lists public pages only; basket, checkout, order links, admin and login are noindex and excluded.

**Bakery (`/{lang}/admin`, roles OWNER and STAFF)**
- Dashboard (to hand over today, waiting for deposit, later orders, order value today), orders per pickup day with Ready / Collected / Cancel (with a reason), the production overview (units ordered against the daily limit for each product), messages inbox.
- Owner only: products (names and descriptions in three languages, price, lead time, cut-off hour, daily limit, custom cake, pause or hide), activity log.

## Rules (tested)
- **Earliest pickup day:** order before a product's cut-off hour and its lead time counts from today, after it from tomorrow; a closed day (Monday, Christmas Day, New Year's Day) moves it to the next open day. An order takes the latest of its products' earliest days.
- **Production limits:** each product can only be promised up to its daily limit for a pickup day. Capacity is taken with one guarded statement per product inside a transaction, so an order is all or nothing and a sold-out product leaves the others untouched. Eight customers racing for six units, two each: exactly three win; the database also refuses a count above the limit.
- **Custom cakes:** need a flavour and may carry a text of at most 30 letters, digits and simple punctuation (no markup); other products take neither. Orders with a custom cake need a 30% deposit and wait in "waiting for deposit" for 24 hours; if the deposit is not paid the order expires and gives its places back (checked whenever availability or orders are read, and exactly at the 24-hour mark). Paying and expiring at the same moment: one wins and the stock stays right.
- **Cancelling:** free until 48 hours before the pickup day opens at 08:00 (exactly 48 is allowed); production places come back at once. The bakery cancels with a reason until the order is collected.
- **Bakery moves:** ready from the day before the pickup day, collected on or after it; one change wins.
- Prices, names, flavours and texts are copied into the order, so later menu changes never rewrite history. The daily limit of a product cannot be lowered below what is already promised for a coming day. At most three open orders per email; honeypot against bots.

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL + Prisma 7 · Auth.js v5 · Zod · Vitest · Playwright. Domain code: `src/lib/rules.ts` (pure), `src/lib/bakery.ts` (service) and `src/lib/cart.ts` (the cookie). Dictionaries are generated from `scripts/dictionary.py`.

## Run locally
```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, DIRECT_URL, AUTH_SECRET
npx prisma migrate deploy
npx prisma db seed          # demo data; also resets it (dates relative to today)
npm run dev
```
Demo logins (fake, password `demo1234`): `owner@cakeorder.demo`, `staff@cakeorder.demo`. Demo order pages: `/en/order/demo-order-token` (confirmed) and `/en/order/demo-deposit-token` (a custom cake waiting for its deposit; the seeded hold lasts seven days instead of 24 hours so the demo link keeps working).

## Tests
```bash
npx vitest run              # 12 rule unit tests + 11 integration tests (use the configured database)
npm run build && npx playwright test
BASE_URL=https://your-deployment.vercel.app npx playwright test
node scripts/check-i18n.mjs
```

## Deploy
Vercel (Hobby) + Neon (free Postgres). Set `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `NEXT_PUBLIC_SITE_URL`.

## Limitations
No emails, real payments or delivery; no changing an order (cancel and order again); a product has sizes but admin edits the price only for single-size products; the 24-hour expiry runs when the site reads orders (there is no background job); flavours come from the seed.
