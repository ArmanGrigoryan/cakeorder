// Pure rules for the bakery (no database): earliest pickup day from lead times and cut-off hours, opening days and pickup windows, the deposit
// for custom cakes and when an unpaid one expires, inscriptions and flavours, daily production limits and the cancel window.
import { addDays, brusselsInput, brusselsToUtc, dayString, todayIn, weekdayOf } from "@/lib/common";

export const MAX_DAYS = 30; // pickup up to 30 days ahead
export const DEPOSIT_PERCENT = 30;
export const DEPOSIT_HOURS = 24; // an unpaid deposit holds the order for 24 hours
export const CANCEL_HOURS = 48; // free cancelling until 48 hours before the pickup day opens
export const MAX_INSCRIPTION = 30;
export const MAX_QTY = 50;
export const MAX_LINES = 10;

/** Closed on Mondays, Christmas Day and New Year's Day. */
export function openDay(day: Date): boolean {
  const md = `${day.getUTCMonth() + 1}-${day.getUTCDate()}`;
  return weekdayOf(day) !== 1 && md !== "12-25" && md !== "1-1";
}
const nextOpen = (d: Date) => { let x = d; while (!openDay(x)) x = addDays(x, 1); return x; };
const hourOf = (now: Date) => Number(brusselsInput(now).slice(11, 13));

/**
 * The earliest pickup day for one product: order before today's cut-off hour and the lead time counts from today, order after it and it counts
 * from tomorrow; if that day is closed, the next open day.
 */
export function earliestDay(now: Date, leadDays: number, cutoffHour: number): Date {
  const base = hourOf(now) >= cutoffHour ? addDays(todayIn(now), 1) : todayIn(now);
  return nextOpen(addDays(base, leadDays));
}
/** An order has one pickup day, so it is the latest of the earliest days of its products. */
export function earliestPickup(now: Date, lines: { leadDays: number; cutoffHour: number }[]): Date {
  return lines.map((l) => earliestDay(now, l.leadDays, l.cutoffHour)).reduce((a, b) => (b > a ? b : a));
}
export function pickupDays(now: Date, lines: { leadDays: number; cutoffHour: number }[]): Date[] {
  const last = addDays(todayIn(now), MAX_DAYS);
  const out: Date[] = [];
  for (let d = earliestPickup(now, lines); d <= last; d = addDays(d, 1)) if (openDay(d)) out.push(d);
  return out;
}

/** Pickup windows of 30 minutes: Tuesday to Saturday 08:00 to 17:00, Sunday 08:00 to 13:00. Returns the start minutes. */
export function windowStarts(day: Date): number[] {
  if (!openDay(day)) return [];
  const last = weekdayOf(day) === 7 ? 12 * 60 + 30 : 16 * 60 + 30;
  const out: number[] = [];
  for (let t = 8 * 60; t <= last; t += 30) out.push(t);
  return out;
}
/** On the same day a window must start at least an hour from now. */
export function windowAllowed(day: Date, start: number, now: Date): boolean {
  if (!windowStarts(day).includes(start)) return false;
  if (dayString(day) !== dayString(todayIn(now))) return true;
  const [h, m] = brusselsInput(now).slice(11).split(":").map(Number);
  return start >= h * 60 + m + 60;
}

// ---- Deposit ----
/** Orders with a custom cake need a 30% deposit; other orders are paid at pickup. */
export const depositFor = (totalCents: number, hasCustom: boolean) => (hasCustom ? Math.round((totalCents * DEPOSIT_PERCENT) / 100) : 0);
export const expiryFor = (placedAt: Date) => new Date(placedAt.getTime() + DEPOSIT_HOURS * 3_600_000);
export const isStale = (o: { status: string; expiresAt: Date | null }, now: Date) => o.status === "PENDING_DEPOSIT" && o.expiresAt !== null && o.expiresAt.getTime() <= now.getTime();

// ---- Custom details ----
export const validInscription = (s: string) => s.length <= MAX_INSCRIPTION && /^[\p{L}\p{N} .,!?'’&-]*$/u.test(s);
/** A custom cake needs one of its flavours; other products take none. */
export function flavourOk(custom: boolean, flavours: { id: string }[], chosen: string | null): boolean {
  return custom ? chosen !== null && flavours.some((f) => f.id === chosen) : chosen === null;
}

// ---- Production limits and cancelling ----
export const unitsFit = (ordered: number, max: number, qty: number) => qty >= 1 && ordered + qty <= max;
/** Cancelling is free until 48 hours before the pickup day starts (08:00 Brussels time). */
export function canCancel(pickupDay: Date, now: Date): boolean {
  const opens = brusselsToUtc(`${dayString(pickupDay)}T08:00`)!;
  return opens.getTime() - now.getTime() >= CANCEL_HOURS * 3_600_000;
}
