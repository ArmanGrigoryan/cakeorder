import type { Role } from "@/lib/session";

/** The one project-specific file of the shell: brand, public navigation and the admin menu per role. */
export const brand = { name: "Zoet & Zout", initial: "Z", tagline: "Bakery · Leuven" };

export const publicNav: { path: string; key: string }[] = [
  { path: "/menu", key: "menu" },
  { path: "/cart", key: "order" },
  { path: "/contact", key: "contact" },
];

export function adminItems(role: Role): [string, string][] {
  const base: [string, string][] = [["", "dashboard"], ["/orders", "orders"], ["/production", "production"], ["/messages", "messages"]];
  if (role === "OWNER") return [...base, ["/products", "products"], ["/activity", "activity"]];
  return base;
}
