// The farm, in a real page (ported from tests/e2e-farm.mjs, issue #56).
// Drives the real UI: plant, persistence across reloads, growth while the page is closed (the
// saved clock is wound back, then the page reopened), diamond speed-up, land, harvesting (never
// chopping) a grown tree, a shed log onto the lathe, and play with storage blocked.
// Served over http (the `site` fixture): file:// localStorage can read empty after a reload.
import { test, expect } from "./game.mjs";

test.use({ viewport: { width: 420, height: 800 } });   // phone-sized
const MIN = 60 * 1000;

const reload = async (page) => { await page.reload(); await page.waitForFunction(() => window.__farm); };   // a same-URL goto can be a no-op
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("woodturning.save")));
const plot = (page, i) => page.locator(`.plot[data-i="${i}"]`);
const logs = (page, wood) => page.evaluate((w) => window.__farm.farm.logCount(w), wood);

/* A brand new player on the farm with an empty shed (so log counts are the farm's alone).
   Pretend the page was closed for a while with windBack(ms): the page rewrites its save as it
   unloads, so an init script ages the save on the NEXT load, before the game starts. */
async function fresh(page, site, { keepShed = false } = {}) {
  await page.addInitScript(() => {
    const ms = Number(localStorage.getItem("__windOnce") || 0);
    if (!ms) return;
    localStorage.removeItem("__windOnce");
    const s = JSON.parse(localStorage.getItem("woodturning.save"));
    s.farm.lastSeen -= ms;
    for (const p of s.farm.plots) if (p) p.plantedAt -= ms;
    localStorage.setItem("woodturning.save", JSON.stringify(s));
  });
  await page.goto(site + "?tutorial=off&view=2d#farm");
  await page.evaluate(() => localStorage.clear());
  await reload(page);
  if (!keepShed) await page.evaluate(() => { __farm.game.inventory.stacks = {}; __farm.persist(); });
}
const windBack = (page, ms) => page.evaluate((ms) => localStorage.setItem("__windOnce", String(ms)), ms);

test("a new player: two plots, land for sale, starting wallet, three pine logs in the shed", async ({ page, site }) => {
  await fresh(page, site, { keepShed: true });
  expect(await logs(page, "pine"), "three pine logs in the shed").toBe(3);
  await expect(page.locator("#farmScreen"), "#farm opens the farm screen").toBeVisible();
  await expect(page.locator("#latheScreen")).toBeHidden();
  await expect(page.locator(".plot[data-i]"), "two plots").toHaveCount(2);
  await expect(page.locator("#buyLand"), "a buy-land tile").toBeVisible();
  await expect(page.locator("#walletCoins")).toHaveText("250");
  await expect(page.locator("#walletDiamonds")).toHaveText("10");
});

test("planting costs coins, is saved, survives a reload, and grows while the page is closed", async ({ page, site }) => {
  await fresh(page, site);
  await plot(page, 0).click();
  await page.click('[data-plant="pine"]');
  await expect(plot(page, 0), "planting pine starts it growing").toHaveClass(/growing/);
  const s = await saved(page);
  expect(s.farm.plots[0] && s.farm.plots[0].wood === "pine" && s.farm.plots[0].plantedAt > 0, "saved with a growth timestamp").toBe(true);
  await plot(page, 1).click();
  await page.click('[data-plant="oak"]');
  expect((await saved(page)).farm.plots[1].wood, "a second wood grows beside it").toBe("oak");
  await expect(page.locator("#walletCoins"), "seeds cost coins: pine 10, oak 30").toHaveText("210");

  await reload(page);
  await expect(plot(page, 0), "reload: still growing").toHaveClass(/growing/);
  await expect(plot(page, 1)).toHaveClass(/growing/);
  await expect(page.locator('.plot[data-i="0"] .plot-time'), "a countdown is shown").toHaveText(/^\d+:\d\d$/);

  await windBack(page, 4 * MIN);   // pine takes 3 min, oak 8
  await reload(page);
  await expect(plot(page, 0), "closed 4 minutes: the pine is mature").toHaveClass(/mature/);
  await expect(plot(page, 1), "the oak is still growing").toHaveClass(/growing/);
  await expect(page.locator("#toast"), "a welcome-back message").toContainText("While you were away");
});

test("diamonds speed a tree up or grow it now, and too few diamonds changes nothing", async ({ page, site }) => {
  await fresh(page, site);
  await plot(page, 1).click();
  await page.click('[data-plant="oak"]');
  await plot(page, 1).click();
  const rem = () => page.evaluate(() => __farm.farm.remainingMs(__farm.farm.plotAt(1)));
  const rem0 = await rem();
  await page.click('[data-act="speedup"]');
  const rem1 = await rem();
  expect(Math.abs(rem0 - rem1 - 2 * MIN), `speed up skips 2 minutes (${Math.round(rem0 / 1000)}s to ${Math.round(rem1 / 1000)}s)`).toBeLessThan(3000);
  await expect(page.locator("#walletDiamonds"), "for one diamond").toHaveText("9");
  await page.click('[data-act="grownow"]');
  await expect(plot(page, 1), "grow now finishes the oak").toHaveClass(/mature/);
  const dia = Number(await page.textContent("#walletDiamonds"));
  expect(dia >= 0 && dia < 9, `grow now spent the rest (${dia} left)`).toBe(true);
  expect((await saved(page)).wallet.diamonds, "the balance is saved").toBe(dia);

  await page.evaluate(() => { __farm.game.wallet.diamonds = 0; const f = __farm.farm; f.plant(0, "walnut", { free: true }); __farm.select(0); __farm.tick(); });
  await page.click('[data-act="grownow"]', { force: true });   // aria-disabled, still tappable to explain why
  await expect(page.locator("#toast"), "too few diamonds: told what it costs").toContainText("You have 0");
  await expect(plot(page, 0), "the tree is untouched").toHaveClass(/growing/);
  await expect(page.locator("#walletDiamonds")).toHaveText("0");
});

test("land costs 100 coins; short of coins for a seed, one finished ad plants it free", async ({ page, site }) => {
  await fresh(page, site);
  await page.evaluate(() => { __farm.game.wallet.coins = 90; __farm.tick(); });
  await page.click("#buyLand");
  await expect(page.locator(".plot[data-i]"), "not enough coins: no land").toHaveCount(2);
  await expect(page.locator("#toast"), "told what it costs").toContainText("100 coins");
  await page.evaluate(() => { __farm.game.wallet.coins = 150; __farm.tick(); });
  await page.click("#buyLand");
  await expect(page.locator(".plot[data-i]"), "a third plot appears").toHaveCount(3);
  await expect(page.locator("#walletCoins"), "for 100 coins").toHaveText("50");
  expect((await saved(page)).farm.plots.length, "the land is saved").toBe(3);

  await page.evaluate(() => { __farm.game.wallet.coins = 5; __mine.adProvider.seconds = 0.2; __farm.tick(); });
  await page.click('[data-plant="walnut"]', { force: true });
  expect((await saved(page)).farm.plots[2], "too few coins: nothing planted").toBeNull();
  await expect(page.locator("#toast"), "told the price").toContainText("50 coins");
  await expect(page.locator('[data-act="adplant"]'), "an ad to plant is offered").toBeVisible();
  await page.click('[data-act="adplant"]');
  await page.waitForFunction(() => document.getElementById("adOverlay").hidden && __farm.farm.plotAt(2));
  await expect(page.locator("#walletCoins"), "the ad planted it for free").toHaveText("5");
  expect((await saved(page)).farm.plots[2].wood, "new land grows a third wood").toBe("walnut");
  await reload(page);
  await expect(page.locator(".plot[data-i]"), "reload: the land is still owned").toHaveCount(3);
});

test("a grown tree is harvested in the forest, never chopped on the farm", async ({ page, site }) => {
  await fresh(page, site);
  await page.evaluate(() => { const f = __farm.farm; f.plant(0, "pine", { free: true }); f.state.plots[0].plantedAt -= 10 * 60 * 1000; __farm.tick(); });
  await expect(plot(page, 0), "a mature pine").toHaveClass(/mature/);
  await expect(plot(page, 0), "says it is ready to harvest").toContainText("Ready to harvest");
  await expect(page.locator("#tabHarvest"), "no HARVEST tab").toHaveCount(0);
  const box = await plot(page, 0).boundingBox();
  for (const fromLeft of [true, false, true, false, true]) {
    const y = box.y + box.height * 0.6, a = box.x + box.width * (fromLeft ? 0.15 : 0.85), b = box.x + box.width * (fromLeft ? 0.7 : 0.3);
    await page.mouse.move(a, y); await page.mouse.down();
    for (let k = 1; k <= 6; k++) { await page.mouse.move(a + ((b - a) * k) / 6, y); await page.waitForTimeout(15); }
    await page.mouse.up(); await page.waitForTimeout(60);
  }
  expect(await page.evaluate(() => __farm.farm.plotAt(0) && __farm.farm.plotAt(0).wood), "swiping a grown tree does not chop it").toBe("pine");
  expect(await logs(page, "pine"), "no log from swiping").toBe(0);
  await page.evaluate(() => { __farm.select(0); __farm.tick(); });
  await expect(page.locator('[data-act="chop"]'), "no CHOP button").toHaveCount(0);
  await expect(page.locator('[data-act="harvest"].primary'), "HARVEST is the main action").toHaveCount(1);
  await expect(page.locator("#ctx"), "the panel points to the forest").toContainText("forest");
  await page.evaluate(() => { __farm.farm.plant(1, "oak", { free: true }); __farm.select(1); __farm.tick(); });
  await expect(page.locator('[data-act="harvest"]'), "a growing tree has no HARVEST").toHaveCount(0);
  expect(await page.evaluate(() => { window.Game.harvestPlot = 1; window.Game.showScreen("harvest"); return document.getElementById("harvestScreen").hidden; }), "the forest will not open on a growing tree").toBe(true);
  await page.evaluate(() => { __farm.select(0); __farm.tick(); });
  await page.click('[data-act="harvest"]');
  await page.waitForFunction(() => window.__harvest && window.__harvest.running);
  expect(await page.evaluate(() => window.__harvest.source), "HARVEST opens the forest on the tapped tree").toMatchObject({ plot: 0, wood: "pine" });
});

test("a shed log goes on the lathe; DONE turns it into a saved piece", async ({ page, site }) => {
  await fresh(page, site);
  await page.evaluate(() => { const f = __farm.farm; f.plant(0, "pine", { free: true }); f.state.plots[0].plantedAt -= 10 * 60 * 1000; f.fell(0); __farm.tick(); });
  await expect(page.locator("#shed"), "a felled pine shows in the shed").toContainText("Pine");
  expect((await saved(page)).inventory.stacks.log.pine, "the log is saved in the shared inventory").toBe(1);

  await page.click("#tabLathe");
  await expect(page.locator("#stage"), "LATHE tab shows the lathe").toBeVisible();
  await expect(page.locator("#farmScreen")).toBeHidden();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => { const l = window.__lathe.views.current.layout(); return l.right - l.left; }), "the lathe sized itself to the stage").toBeGreaterThan(100);
  await expect(page.locator("#stockLabel"), "the lathe starts empty").toHaveText("PICK WOOD");
  expect(await page.evaluate(() => window.__lathe.empty)).toBe(true);
  await page.click("#stockBtn");
  await expect(page.locator("#stockMenu"), "STOCK opens the shed's list").toBeVisible();
  await expect(page.locator("#stockMenu"), "the pine log is offered").toContainText("Pine log");
  await page.click('#stockMenu [data-stock="log"][data-key="pine"]');
  await expect(page.locator("#stockMenu")).toBeHidden();
  await expect(page.locator("#stockLabel"), "the pine log is mounted").toHaveText("PINE LOG");
  expect(await logs(page, "pine"), "the log stays in the shed until DONE").toBe(1);
  await page.click("#doneBtn");
  await expect(page.locator("#ltoast"), "DONE before any cut says why").toContainText("Turn it first");
  expect(await logs(page, "pine"), "and keeps the log").toBe(1);
  const at = await page.evaluate(() => { const l = window.__lathe.views.current.layout(), r = document.getElementById("stage").getBoundingClientRect(); return { x: r.left + (l.left + l.right) / 2, y: Math.min(r.bottom - 30, r.top + l.cy + l.rPx + 70) }; });
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(at.x, at.y - 4 * i); await page.waitForTimeout(25); }
  await page.waitForTimeout(900); await page.mouse.up();
  await page.click("#doneBtn");
  const turned = await page.evaluate(() => { const inv = __farm.state.inventory; return { logs: inv.count("log", "pine"), pieces: inv.list("piece").map((p) => ({ wood: p.wood, from: p.from })) }; });
  expect(turned, "the log left the shed and a pine piece went in").toEqual({ logs: 0, pieces: [{ wood: "pine", from: "log" }] });
  await expect(page.locator("#stockLabel"), "the lathe is empty again, asking what to turn next").toHaveText("PICK WOOD");
  expect((await saved(page)).inventory.items.filter((i) => i.kind === "piece").length, "the piece is saved").toBe(1);
  await page.click("#tabFarm");
  await expect(page.locator("#farmScreen")).toBeVisible();
  await expect(page.locator("#shed"), "the shed lists the turned piece").toContainText("Pieces");
});

test("with storage blocked the page still plays", async ({ page, site }) => {
  await page.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
  await page.goto(site + "?tutorial=off&view=2d#farm");
  await page.waitForFunction(() => window.__farm);
  await plot(page, 0).click();
  await page.click('[data-plant="pine"]');
  await expect(plot(page, 0), "planting still works").toHaveClass(/growing/);
});
