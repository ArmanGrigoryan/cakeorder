import { expect, test, type Browser, type Page } from "@playwright/test";
import { cleanup } from "./db";

const stamp = String(Date.now()).slice(-6);
test.describe.configure({ mode: "serial" });
test.afterAll(async () => {
  await cleanup();
});

const login = async (page: Page, who: string) => {
  await page.goto("/en/login");
  await page.getByLabel("Email").fill(`${who}@cakeorder.demo`);
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en\/admin$/);
};
const newPage = async (browser: Browser) => (await browser.newContext()).newPage();

const product = (page: Page, slug: string) => page.locator(`[data-testid=product][data-slug="${slug}"]`);
/** Adds a product to the basket through the menu page. `size` is the visible size label; `flavour` a visible flavour. */
async function add(page: Page, slug: string, o: { qty?: number; size?: string; flavour?: string; text?: string } = {}) {
  await page.goto("/en/menu");
  const p = product(page, slug);
  if (o.size) await p.getByLabel(new RegExp("^" + o.size)).check();
  if (o.flavour) await p.getByTestId("flavour").selectOption({ label: o.flavour });
  if (o.text !== undefined) await p.getByTestId("inscription").fill(o.text);
  await p.getByLabel("Quantity").fill(String(o.qty ?? 1));
  await p.getByTestId("add").click();
}
const added = (page: Page) => expect(page.getByTestId("added-note")).toBeVisible();
const fill = async (page: Page, name: string, email: string) => {
  await page.locator("#name").fill(name);
  await page.locator("#email").fill(email);
  await page.locator("#phone").fill("0470 12 34 56");
};
/** The day value of the first selectable (not sold out) pickup day on the checkout page. */
async function firstDay(page: Page): Promise<string> {
  return page.getByTestId("pick-day").locator("option:not([disabled])").first().getAttribute("value") as Promise<string>;
}
async function checkout(page: Page, email: string, name = "E2E Customer") {
  await page.goto("/en/checkout");
  await fill(page, name, email);
  await page.getByTestId("place-order").click();
  await expect(page).toHaveURL(/\/en\/order\//);
}

test("public site: languages, SEO files, structured data; private pages are noindex", async ({ page, request }) => {
  await page.goto("/nl");
  await expect(page.getByTestId("hero-order")).toBeVisible();
  await page.goto("/en/menu");
  await expect(page.getByTestId("product")).toHaveCount(5);
  const ld = (await page.locator('script[type="application/ld+json"]').first().textContent())!;
  expect(ld).toContain("ItemList");
  await page.goto("/en");
  expect(await page.locator('script[type="application/ld+json"]').first().textContent()).toContain("Bakery");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /*/order/");
  expect(robots).toContain("Disallow: /*/checkout");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/en/menu");
  expect(sitemap).not.toContain("/order/");
  expect(await (await request.get("/en/order/demo-order-token")).text()).toContain("noindex");
  expect((await request.get("/en/order/does-not-exist")).status()).toBe(404);
});

test("a custom cake: size, flavour and text are priced and checked on the server; the basket shows the deposit and the earliest pickup", async ({ page }) => {
  await add(page, "celebration-cake", { size: "10 persons", flavour: "Chocolate", text: "x".repeat(35) });
  await expect(product(page, "celebration-cake").getByTestId("product-error")).toBeVisible(); // more than 30 characters
  await add(page, "celebration-cake", { size: "10 persons", flavour: "Chocolate", text: "<b>hi</b>" });
  await expect(product(page, "celebration-cake").getByTestId("product-error")).toBeVisible(); // only letters, digits and simple punctuation
  await add(page, "celebration-cake", { size: "10 persons", flavour: "Chocolate", text: "Happy Birthday Dana!" });
  await added(page);
  await add(page, "croissant", { qty: 4 });
  await added(page);
  await page.goto("/en/cart");
  await expect(page.getByTestId("cart-line")).toHaveCount(2);
  await expect(page.getByTestId("cart-total")).toContainText("55.20"); // 48.00 + 4 x 1.80
  await expect(page.getByTestId("cart-deposit")).toContainText("16.56"); // 30% of 55.20
  await expect(page.getByTestId("earliest")).toBeVisible();
  const earliest = await page.getByTestId("to-checkout").getAttribute("data-earliest");
  const minDay = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  expect(earliest! >= minDay).toBe(true); // the cake needs three days
  await page.getByTestId("plus").first().click();
  await expect(page.getByTestId("cart-total")).toContainText("103.20"); // two cakes
});

test("order a custom cake: it waits for the deposit, paying confirms it, and it can be cancelled for free well ahead", async ({ page }) => {
  await add(page, "celebration-cake", { size: "6 persons", flavour: "Vanilla", text: "Mazel tov" });
  await added(page);
  await page.goto("/en/checkout");
  await fill(page, "E2E Cake", `cake${stamp}@e2e.example`);
  await page.locator("#phone").fill("not a phone");
  await page.getByTestId("place-order").click();
  await expect(page.getByTestId("order-error")).toBeVisible();
  expect(await page.locator("#name").inputValue()).toBe("E2E Cake"); // typed values kept
  await page.locator("#phone").fill("0470 12 34 56");
  await page.getByTestId("place-order").click();
  await expect(page).toHaveURL(/\/en\/order\//);
  await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "PENDING_DEPOSIT");
  await expect(page.getByTestId("deposit-box")).toContainText("9.60"); // 30% of 32.00
  await expect(page.getByTestId("order-lines")).toContainText("Mazel tov");
  await page.getByTestId("pay-deposit").click();
  await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "CONFIRMED");
  await expect(page.getByTestId("deposit-paid")).toBeVisible();
  await page.goto("/en/cart");
  await expect(page.getByTestId("empty-cart")).toBeVisible(); // a placed order empties the basket
  await page.goBack();
  await page.getByTestId("cancel-order").click();
  await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "CANCELLED");
});

test("a day that is sold out cannot be chosen: 8 of 8 apple pies for one day, the next customer sees the day greyed out", async ({ page, browser }) => {
  await add(page, "apple-pie", { qty: 8 });
  await added(page);
  await page.goto("/en/checkout");
  const day = await firstDay(page);
  await fill(page, "E2E Pies", `pies${stamp}@e2e.example`);
  await page.getByTestId("place-order").click();
  await expect(page).toHaveURL(/\/en\/order\//);
  const other = await newPage(browser);
  await add(other, "apple-pie", { qty: 1 });
  await added(other);
  await other.goto("/en/checkout");
  await expect(other.locator(`[data-testid=pick-day] option[value="${day}"]`)).toBeDisabled();
  expect(await firstDay(other)).not.toBe(day);
  await other.goto(`/en/checkout?day=${day}`); // asking for the sold-out day anyway shows another day instead
  expect(await other.getByTestId("pick-day").inputValue()).not.toBe(day);
});

test("the bakery: ready only from the day before pickup, production counts follow orders, cancelling needs a reason and gives the units back", async ({ page, browser }) => {
  await add(page, "eclair", { qty: 3 });
  await added(page);
  await checkout(page, `bake${stamp}@e2e.example`, "E2E Baker");
  const orderUrl = page.url();
  await page.goto("/en/checkout");
  const staff = await newPage(browser);
  await login(staff, "staff");
  await page.goto(orderUrl);
  const pickup = (await page.getByTestId("order-pickup").textContent())!;
  expect(pickup.length).toBeGreaterThan(5);
  await staff.goto("/en/admin/orders");
  // find the pickup day of the order from the customer's checkout choice: use the production page for tomorrow and the day after
  const days = [1, 2, 3].map((n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10));
  let found = "";
  for (const d of days) {
    await staff.goto(`/en/admin/orders?day=${d}`);
    if (await staff.locator("[data-testid=order-row]", { hasText: "E2E Baker" }).count()) { found = d; break; }
  }
  expect(found).not.toBe("");
  const row = () => staff.locator("[data-testid=order-row]", { hasText: "E2E Baker" });
  await staff.goto(`/en/admin/production?day=${found}`);
  await expect(staff.locator("[data-testid=prod-row][data-slug=eclair]")).toHaveAttribute("data-ordered", "3");
  await staff.goto(`/en/admin/orders?day=${found}`);
  if (found > days[0]) {
    await row().getByTestId("ready").click(); // two or more days ahead: too early
    await expect(staff.getByTestId("flash-error")).toContainText("Too early");
  }
  await row().getByTestId("cancel").click(); // no reason: refused
  await expect(staff.getByTestId("flash-error")).toBeVisible();
  await row().getByTestId("cancel-reason").fill("Oven broke down");
  await row().getByTestId("cancel").click();
  await expect(row()).toHaveAttribute("data-status", "CANCELLED");
  await staff.goto(`/en/admin/production?day=${found}`);
  await expect(staff.locator("[data-testid=prod-row][data-slug=eclair]")).toHaveAttribute("data-ordered", "0");
  await page.goto(orderUrl);
  await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "CANCELLED");
  await expect(page.getByText("Oven broke down")).toBeVisible();
});

test("roles: staff cannot edit products; the owner pauses a product, cannot lower a limit below what is promised, and adds a product", async ({ page, browser }) => {
  await page.goto("/en/admin/orders");
  await expect(page).toHaveURL(/\/en\/login/);
  const staff = await newPage(browser);
  await login(staff, "staff");
  await staff.goto("/en/admin/products");
  await expect(staff).toHaveURL(/\/en\/admin\?forbidden/);
  const owner = await newPage(browser);
  await login(owner, "owner");
  await owner.goto("/en/admin/products");
  await owner.locator("[data-testid=product-row][data-slug=croissant]").getByTestId("product-pause").click();
  await expect(owner.locator("[data-testid=product-row][data-slug=croissant]")).toHaveAttribute("data-available", "0");
  await page.goto("/en/menu");
  await expect(product(page, "croissant").getByTestId("paused")).toBeVisible();
  await owner.locator("[data-testid=product-row][data-slug=croissant]").getByTestId("product-pause").click();
  await expect(owner.locator("[data-testid=product-row][data-slug=croissant]")).toHaveAttribute("data-available", "1");
  // the seeded demo order promises 4 éclairs for a coming day: the limit cannot drop below that
  await owner.getByTestId("eclair-max").fill("2");
  await owner.locator("[data-testid=product-row][data-slug=eclair]").getByTestId("product-save").click();
  await expect(owner.getByTestId("flash-error")).toContainText("already promised");
  await owner.getByTestId("new-nameEn").fill(`E2E Scone ${stamp}`);
  await owner.getByTestId("new-nameNl").fill("E2E Scone");
  await owner.getByTestId("new-nameFr").fill("E2E Scone");
  await owner.locator("#n-descEn").fill("A test scone.");
  await owner.locator("#n-descNl").fill("Een testscone.");
  await owner.locator("#n-descFr").fill("Un scone de test.");
  await owner.getByTestId("new-price").fill("2,50");
  await owner.getByTestId("product-create").click();
  await expect(owner.getByTestId("flash-ok")).toBeVisible();
  await page.goto("/en/menu");
  await expect(page.getByTestId("product")).toHaveCount(6);
});
