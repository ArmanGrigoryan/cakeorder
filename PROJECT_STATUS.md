# PROJECT_STATUS – 044 Zoet & Zout (Cake & Bakery Ordering Platform)

**Status:** complete except the limitations below.

## Links
- Repo: https://github.com/ArmanGrigoryan/cakeorder (branch `main`)
- Live demo: https://cakeorder-eosin.vercel.app (Vercel Hobby + Neon free Postgres)
- Demo logins (fake, password `demo1234`): `owner@cakeorder.demo`, `staff@cakeorder.demo`; order pages `/en/order/demo-order-token`, `/en/order/demo-deposit-token`

## Architecture
Category / Product (lead days, cut-off hour, daily limit, custom, flavours) / Variant / DayStock (units promised per product and pickup day) / Order / OrderLine (snapshot) plus the shell (User, Message, ActivityLog). Pure rules in `src/lib/rules.ts` (opening days and windows, earliest pickup from lead time and cut-off, deposit, expiry, inscription and flavour checks, production limits, cancel window); `src/lib/bakery.ts` is the service layer (server-side basket pricing, guarded stock updates in one transaction, lazy expiry of unpaid deposits with stock release, per-day locks, status-guarded moves); `src/lib/cart.ts` keeps the basket in a cookie. Database: CHECK `ordered <= max` on daily stock, order and line totals that add up, a deposit never above the total, an unpaid deposit order always has an expiry time.

## Verified (actually run)
- `npx vitest run`: 23 passed (12 rules: opening days and windows, same-day window rule, cut-off and lead days, closed days, earliest pickup of a basket and the 30-day list, deposit and expiry boundary, inscription and flavour rules, production limit, cancel boundary; 11 integration: server pricing with every error, pickup days with sold-out days, exact daily limit, same product over lines, all-or-nothing across products and the database ceiling, 8 racers for 3 places, lead times with cut-off and window rules, deposit flow with expiry and stock release, pay-versus-expire race, customer cancel boundary, bakery moves with reasons, validation and open-order limit, daily limit guard and product validation).
- Playwright e2e locally: 6 passed (languages, SEO files, structured data, noindex private pages; custom cake with size, flavour, text errors, basket totals, deposit and earliest pickup; custom cake order with typed values kept, deposit payment and free cancellation; a sold-out day greyed out for the next customer; ready-too-early, production counts, cancel with a reason and units returned; roles, pausing, limit guard and new product).
- Playwright e2e against the production URL: 6 passed.
- `npm run build`, `npx tsc --noEmit`, `npx eslint src prisma e2e` clean; `node scripts/check-i18n.mjs` ok (190 keys per language). axe-core: 0 violations on /en /nl /fr, menu (English and Dutch), basket, contact, login, privacy and both private order pages.

## Known limitations
- No emails, real payments, delivery or changing an order; the 24-hour expiry runs when the site reads orders; flavours come from the seed; price editing in admin only for single-size products.
- Lighthouse not run. Demo and production share one Neon database; `npx prisma db seed` resets it.
