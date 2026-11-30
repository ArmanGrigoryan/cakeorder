"use server";

import { redirect } from "next/navigation";
import { customerCancel, payDeposit } from "@/lib/bakery";
import { AppError } from "@/lib/svc";

async function act(lang: string, token: string, fn: () => Promise<unknown>, ok: string) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AppError) redirect(`/${lang}/order/${token}?err=${e.code}`);
    throw e;
  }
  redirect(`/${lang}/order/${token}?${ok}=1`);
}
export async function payAction(lang: string, token: string) {
  await act(lang, token, () => payDeposit(token), "paid");
}
export async function cancelAction(lang: string, token: string) {
  await act(lang, token, () => customerCancel(token), "cancelled");
}
