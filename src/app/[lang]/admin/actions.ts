"use server";

import { on, run, str } from "@/lib/admin-run";
import { saveProduct, setProductActive, setProductAvailable, setStatus } from "@/lib/bakery";

const ALL = ["OWNER", "STAFF"] as ("OWNER" | "STAFF")[];
const euros = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);

export async function orderAction(lang: string, id: string, to: "READY" | "COLLECTED" | "CANCELLED", day: string, fd: FormData) {
  await run(lang, `/orders?day=${day}`, ALL, (actor) => setStatus(id, to, actor, str(fd, "reason")));
}
export async function pauseAction(lang: string, id: string, available: boolean) {
  await run(lang, "/products", ALL, (actor) => setProductAvailable(id, available, actor));
}
export async function activeAction(lang: string, id: string, active: boolean) {
  await run(lang, "/products", ["OWNER"], (actor) => setProductActive(id, active, actor));
}
export async function saveProductAction(lang: string, id: string | null, fd: FormData) {
  await run(lang, "/products", ["OWNER"], (actor) => saveProduct(id, {
    categoryId: str(fd, "categoryId"), nameEn: str(fd, "nameEn"), nameNl: str(fd, "nameNl"), nameFr: str(fd, "nameFr"), descEn: str(fd, "descEn"), descNl: str(fd, "descNl"), descFr: str(fd, "descFr"),
    leadDays: str(fd, "leadDays"), cutoffHour: str(fd, "cutoffHour"), dailyMax: str(fd, "dailyMax"), custom: on(fd, "custom"), priceCents: euros(str(fd, "price")),
  }, actor));
}
