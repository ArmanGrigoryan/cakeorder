import "dotenv/config";
import pg from "pg";

const client = () => new pg.Client({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL });

/** Removes what an e2e run created and gives back the production slots its open orders still hold. */
export async function cleanup() {
  const c = client();
  await c.connect();
  try {
    const open = (await c.query(`select o."pickupDay", l."productId", l.qty from "Order" o join "OrderLine" l on l."orderId" = o.id where o.email like '%@e2e.example' and o.status in ('PENDING_DEPOSIT', 'CONFIRMED', 'READY')`)).rows;
    for (const r of open) await c.query(`update "DayStock" set ordered = greatest(ordered - $3, 0) where "productId" = $1 and day = $2`, [r.productId, r.pickupDay, r.qty]);
    await c.query(`delete from "Order" where email like '%@e2e.example'`);
    await c.query(`delete from "DayStock" where ordered = 0`);
    await c.query(`delete from "Product" where "nameEn" like 'E2E%'`);
    await c.query(`delete from "Message" where name like 'E2E%'`);
    await c.query(`update "Product" set available = true, active = true`);
  } finally {
    await c.end();
  }
}
