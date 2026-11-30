import { describe, expect, it } from "vitest";
import { parseDay } from "@/lib/common";
import { canCancel, depositFor, earliestDay, earliestPickup, expiryFor, flavourOk, isStale, openDay, pickupDays, unitsFit, validInscription, windowAllowed, windowStarts } from "./rules";

const day = (s: string) => parseDay(s)!;
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("opening days and windows", () => {
  it("is closed on Mondays, Christmas Day and New Year's Day", () => {
    expect(openDay(day("2040-06-04"))).toBe(false); // Monday
    expect(openDay(day("2040-06-05"))).toBe(true);
    expect(openDay(day("2040-12-25"))).toBe(false);
    expect(openDay(day("2040-01-01"))).toBe(false);
    expect(openDay(day("2040-05-01"))).toBe(true); // other public holidays are open
  });
  it("30-minute pickup windows: Tuesday to Saturday until 17:00, Sunday until 13:00", () => {
    const w = windowStarts(day("2040-06-06")); // Wednesday
    expect([w[0], w[w.length - 1], w.length]).toEqual([480, 990, 18]);
    const s = windowStarts(day("2040-06-10")); // Sunday
    expect([s[0], s[s.length - 1], s.length]).toEqual([480, 750, 10]);
    expect(windowStarts(day("2040-06-04"))).toEqual([]);
  });
  it("on the same day a window must start an hour from now", () => {
    const now = new Date("2040-06-06T08:00:00Z"); // 10:00 Brussels (summer), a Wednesday
    expect(windowAllowed(day("2040-06-06"), 11 * 60, now)).toBe(true); // exactly an hour away
    expect(windowAllowed(day("2040-06-06"), 10 * 60 + 30, now)).toBe(false);
    expect(windowAllowed(day("2040-06-07"), 8 * 60, now)).toBe(true); // tomorrow: any window
    expect(windowAllowed(day("2040-06-07"), 8 * 60 + 15, now)).toBe(false); // not on the grid
  });
});

describe("lead times and cut-off hours", () => {
  const before = new Date("2040-06-05T08:00:00Z"); // Tuesday 10:00 Brussels
  const after = new Date("2040-06-05T13:00:00Z"); // Tuesday 15:00 Brussels
  it("a same-day product is available today before its cut-off, tomorrow after it", () => {
    expect(iso(earliestDay(before, 0, 12))).toBe("2040-06-05");
    expect(iso(earliestDay(after, 0, 12))).toBe("2040-06-06");
  });
  it("lead days count from today before the cut-off and from tomorrow after it", () => {
    expect(iso(earliestDay(before, 3, 14))).toBe("2040-06-08"); // Tuesday + 3 = Friday
    expect(iso(earliestDay(after, 3, 14))).toBe("2040-06-09"); // Saturday
  });
  it("a closed day moves the pickup to the next open day", () => {
    expect(iso(earliestDay(before, 6, 14))).toBe("2040-06-12"); // Monday 11 June is closed: Tuesday
    expect(iso(earliestDay(new Date("2040-06-09T08:00:00Z"), 1, 14))).toBe("2040-06-10"); // Saturday + 1 = Sunday, which is open
    expect(iso(earliestDay(new Date("2040-06-09T08:00:00Z"), 2, 14))).toBe("2040-06-12"); // Saturday + 2 = Monday, closed: Tuesday
  });
  it("an order takes the latest earliest day of its products and offers open days up to 30 days ahead", () => {
    const lines = [{ leadDays: 0, cutoffHour: 12 }, { leadDays: 3, cutoffHour: 14 }];
    expect(iso(earliestPickup(before, lines))).toBe("2040-06-08");
    const days = pickupDays(before, lines);
    expect(iso(days[0])).toBe("2040-06-08");
    expect(days.every((d) => openDay(d))).toBe(true);
    expect(iso(days[days.length - 1])).toBe("2040-07-05"); // 30 days after Tuesday 5 June is Thursday 5 July, which is open
    expect(days.map(iso)).not.toContain("2040-06-11"); // the Monday
    expect(pickupDays(before, [{ leadDays: 40, cutoffHour: 14 }])).toEqual([]); // nothing within 30 days
  });
});

describe("deposit, expiry, custom details, limits and cancelling", () => {
  it("custom cakes need a 30% deposit; the order is held for 24 hours", () => {
    expect(depositFor(10_000, true)).toBe(3_000);
    expect(depositFor(3_333, true)).toBe(1_000);
    expect(depositFor(10_000, false)).toBe(0);
    const placed = new Date("2040-06-05T10:00:00Z");
    expect(expiryFor(placed)).toEqual(new Date("2040-06-06T10:00:00Z"));
    expect(isStale({ status: "PENDING_DEPOSIT", expiresAt: expiryFor(placed) }, new Date("2040-06-06T09:59:59Z"))).toBe(false);
    expect(isStale({ status: "PENDING_DEPOSIT", expiresAt: expiryFor(placed) }, new Date("2040-06-06T10:00:00Z"))).toBe(true);
    expect(isStale({ status: "CONFIRMED", expiresAt: null }, new Date("2041-01-01T00:00:00Z"))).toBe(false);
  });
  it("inscriptions are at most 30 characters of letters, digits and simple punctuation", () => {
    expect(validInscription("Happy Birthday Léa!")).toBe(true);
    expect(validInscription("")).toBe(true);
    expect(validInscription("x".repeat(30))).toBe(true);
    expect(validInscription("x".repeat(31))).toBe(false);
    expect(validInscription("<script>")).toBe(false);
    expect(validInscription("Ça va, l'ami & co.")).toBe(true);
  });
  it("a custom cake needs one of its flavours, other products take none", () => {
    const fl = [{ id: "choc" }, { id: "vanilla" }];
    expect(flavourOk(true, fl, "choc")).toBe(true);
    expect(flavourOk(true, fl, null)).toBe(false);
    expect(flavourOk(true, fl, "mango")).toBe(false);
    expect(flavourOk(false, [], null)).toBe(true);
    expect(flavourOk(false, fl, "choc")).toBe(false);
  });
  it("a product holds at most its daily limit", () => {
    expect(unitsFit(4, 6, 2)).toBe(true);
    expect(unitsFit(4, 6, 3)).toBe(false);
    expect(unitsFit(0, 6, 0)).toBe(false);
  });
  it("cancelling is free until 48 hours before the pickup day opens at 08:00", () => {
    const pickup = day("2040-06-08"); // opens 08:00 summer time = 06:00 UTC
    expect(canCancel(pickup, new Date("2040-06-06T06:00:00Z"))).toBe(true);
    expect(canCancel(pickup, new Date("2040-06-06T06:01:00Z"))).toBe(false);
  });
});
