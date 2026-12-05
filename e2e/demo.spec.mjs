// The browser demo (platform.js, issue #69): off by default; ?demo previews it.
//  - the mine is a locked door: no way in, no unlock to buy
//  - at rank 5 the order board takes no new customers and shows where they went (the app)
//  - below rank 5, and without ?demo, nothing changes
import { test, expect, gameUrl } from "./game.mjs";

test.use({ viewport: { width: 360, height: 800 } });

async function open(page, query, hash) {
  await page.goto(gameUrl("tutorial=off&view=2d&testclock&reset" + (query ? "&" + query : ""), hash));
  await page.waitForFunction(() => window.__orders && window.__farm && window.__farm.board && window.MineUI);
}
const setStars = (page, n) => page.evaluate((n) => {
  window.__farm.progress.state.totalStars = n;
  if (!document.getElementById("ordersScreen").hidden) window.__orders.ui.render(true);
}, n);

test("the demo is off unless asked for: the mine opens and the board refills at any rank", async ({ page }) => {
  await open(page, "", "mine");
  expect(await page.evaluate(() => window.Game.Platform.demo)).toBe(false);
  await expect(page.locator('#mineBody [data-act="enter-mine"]')).toBeVisible();
  await expect(page.locator('#mineBody [data-act="unlock"]')).toBeVisible();
  await page.click("#tabOrders");
  await setStars(page, 40);
  await expect(page.locator("#orderList [data-app]")).toHaveCount(0);
  await page.locator('#orderList [data-act="decline"]').first().click();
  await expect(page.locator("#orderList .order.empty")).toHaveCount(1);
});

test("?demo: the mine is a locked door, with nothing to enter or buy", async ({ page }) => {
  await open(page, "demo", "mine");
  expect(await page.evaluate(() => window.Game.Platform.demo)).toBe(true);
  await expect(page.locator("#mineBody .door")).toContainText("The mine is in the app");
  await expect(page.locator('#mineBody [data-act="enter-mine"]')).toHaveCount(0);
  await expect(page.locator('#mineBody [data-act="unlock"]')).toHaveCount(0);
  await expect(page.locator("#mineBody [data-app-link]")).toHaveCount(0);   // no store link until it exists
});

test("?demo: below rank 5 the board works as usual; at rank 5 new customers wait in the app", async ({ page }) => {
  await open(page, "demo", "orders");
  await setStars(page, 24);   // rank 4
  await expect(page.locator("#orderList [data-app]")).toHaveCount(0);
  await setStars(page, 25);   // rank 5
  const card = page.locator("#orderList [data-app]");
  await expect(card).toContainText("Bowls and your next customers are waiting in the app");
  await expect(page.locator("#orderList .order.teaser")).toHaveCount(0);
  const n = await page.locator("#orderList [data-order]").count();
  expect(n).toBeGreaterThan(0);
  // the orders already there can still be handled; a freed slot stays free
  await page.locator('#orderList [data-act="decline"]').first().click();
  await expect(page.locator("#orderList [data-order]")).toHaveCount(n - 1);
  await expect(page.locator("#orderList .order.empty")).toHaveCount(0);
  const after = await page.evaluate(() => { const b = window.__farm.board; b.refill(); return { orders: b.state.orders.length, rush: b.rushNext().reason }; });
  expect(after).toEqual({ orders: n - 1, rush: "closed" });
});

test("?demo at rank 5: DECLINE doesn't promise a new order", async ({ page }) => {
  await open(page, "demo", "orders");
  await setStars(page, 25);
  await expect(page.locator('#orderList [data-act="decline"]').first()).toContainText("No new order takes its place here");
});
