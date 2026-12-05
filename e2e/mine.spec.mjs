// The mine and the money model, in a real page (ported from tests/e2e-mine.mjs, issue #56).
// Drives the real UI: the ad gate (finish and close early), the mine scene (swipe the vein until it
// cracks, 5 diamonds), no gems, diamonds buying land, the full unlock removing ads and timers,
// persistence, and that the free game's core loop is never gated.
// Served over http (the old script did too), so reloads and storage behave as on the web.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "./game.mjs";

test.use({ viewport: { width: 420, height: 800 }, trace: "off" });   // swings read real swipe speed; tracing slows every move

let server, url;
test.beforeAll(async () => {
  const file = resolve("lathe.html");
  server = createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(readFileSync(file)); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${server.address().port}/`;
});
test.afterAll(() => new Promise((ok) => server.close(ok)));

const reload = async (page) => { await page.reload(); await page.waitForFunction(() => window.__mine); };
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("woodturning.save")));
const wallet = async (page) => ({ coins: Number(await page.textContent("#walletCoins")), diamonds: Number(await page.textContent("#walletDiamonds")) });
const setAdSeconds = (page, s) => page.evaluate((s) => { window.__mine.adProvider.seconds = s; }, s);
const VEIN = 5;   // Monetize.CFG.DIAMONDS_PER_VEIN, checked against the page below

/* A brand new player at the mine entrance: 250 coins, 10 diamonds. */
async function fresh(page) {
  await page.goto(url + "?tutorial=off&view=2d#mine");
  await page.evaluate(() => localStorage.clear());
  await reload(page);
}
/* Watch the ad to the end and walk in. */
async function enter(page) {
  await setAdSeconds(page, 0.3);
  await page.click('[data-act="enter-mine"]');
  await page.waitForSelector("#adOverlay", { state: "hidden" });
}
const pt = (page, x, y) => page.evaluate(([x, y]) => window.__mine.scene.clientPoint(x, y), [x, y]);
const vein = (page) => page.evaluate(() => { const v = window.__mine.scene.vein; return { hp: v.hp, max: v.maxHp, strikes: v.strikes, tinks: v.tinks, cracks: v.cracks.length, broken: v.broken }; });
async function swing(page, i, steps = 6) {
  const off = ((i % 3) - 1) * 0.25;
  const a = await pt(page, -1.3, 0.2 + off), b = await pt(page, 1.3, -0.2 - off);
  const [p, q] = i % 2 ? [b, a] : [a, b];
  await page.mouse.move(p.x, p.y); await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps }); await page.mouse.up();
}
async function crack(page) {
  let n = 0;
  while (!(await vein(page)).broken && n < 20) await swing(page, n++);
  return vein(page);
}

test("the entrance: mine screen, coins and diamonds only, and the trade printed plainly", async ({ page }) => {
  await fresh(page);
  await expect(page.locator("#mineScreen"), "#mine opens the mine screen").toBeVisible();
  await expect(page.locator("#farmScreen")).toBeHidden();
  await expect(page.locator("#latheScreen")).toBeHidden();
  await expect(page.locator("#tabMine"), "the MINE tab is selected").toHaveAttribute("aria-selected", "true");
  expect(await wallet(page), "a new wallet").toEqual({ coins: 250, diamonds: 10 });
  await expect(page.locator("#walletGems"), "the wallet has no gems").toHaveCount(0);
  await expect(page.locator(".wallet .coin-chip")).toHaveCount(2);
  const text = await page.textContent("#mineBody");
  const cfg = await page.evaluate(() => ({ v: Game.Monetize.CFG.DIAMONDS_PER_VEIN, s: Game.Monetize.CFG.AD_SECONDS, p: Game.Monetize.priceLabel() }));
  expect(cfg.v, "cracking the vein is worth 5 diamonds").toBe(VEIN);
  expect(text).toContain(`pays exactly ${cfg.v} diamonds`);
  expect(text, "how long the ad is").toContain(`about ${cfg.s} seconds`);
  expect(text, "diamonds only, no gems").not.toMatch(/\bgems?\b/i);
  await expect(page.locator('[data-act="mine-gems"], [data-act="sell-gems"], [data-act="mine-diamonds"]'), "no gem buttons, no direct ad payout").toHaveCount(0);
  expect(text, "no randomness").toContain("No dice, no hidden rates");
  expect(text, "the free-game promise").toContain("complete game");
  expect(text).toContain("only skip waiting");
  expect(text, "the unlock's price").toContain(cfg.p);
  expect(text, "and what it does").toContain("removes every ad and every timer");
});

test("closing the ad early keeps you outside and costs nothing", async ({ page }) => {
  await fresh(page);
  await setAdSeconds(page, 30);
  await page.click('[data-act="enter-mine"]');
  const ad = page.locator("#adOverlay");
  await expect(ad, "entering the mine shows an ad").toBeVisible();
  await expect(ad, "labelled as an ad").toContainText("AD");
  await expect(ad, "saying what it is for").toContainText("get into the mine");
  await expect(page.locator("#adClose"), "the close button is there from the first moment").toBeVisible();
  await page.click("#adClose");
  await expect(ad).toBeHidden();
  await expect(page.locator("#mineScene"), "not let into the mine").toBeHidden();
  expect((await wallet(page)).diamonds, "no diamonds paid").toBe(10);
  await expect(page.locator("#mineNote"), "told it cost nothing").toContainText("nothing is spent");
  expect((await saved(page)).mine.adsWatched, "not counted as watched").toBe(0);
  await page.click('[data-act="enter-mine"]');
  await page.keyboard.press("Escape");
  await expect(ad, "Escape also closes the ad").toBeHidden();
  await expect(page.locator("#mineScene"), "still outside").toBeHidden();
});

test("a finished ad lets you in; a slow drag tinks, swings crack the vein", async ({ page }) => {
  await fresh(page);
  await enter(page);
  await expect(page.locator("#mineScene"), "in the mine").toBeVisible();
  await expect(page.locator("#mineBody"), "the entrance is out of the way").toBeHidden();
  const s = await saved(page);
  expect([s.mine.adsWatched, s.mine.pass], "the visit and the ad count are saved").toEqual([1, true]);
  expect((await wallet(page)).diamonds, "getting in pays nothing yet: the vein does").toBe(10);
  const box = await page.locator("#mcanvas").boundingBox();
  expect(box.width > 300 && box.height > 300, `the mine fills the screen (${Math.round(box.width)}x${Math.round(box.height)})`).toBe(true);
  const contrast = await page.evaluate(() => {
    const c = document.getElementById("mcanvas"), g = c.getContext("2d");
    const d = g.getImageData(c.width * 0.3, c.height * 0.45, c.width * 0.4, c.height * 0.2).data;
    let min = 255, max = 0;
    for (let i = 0; i < d.length; i += 4 * 37) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; if (l < min) min = l; if (l > max) max = l; }
    return max - min;
  });
  expect(contrast, "the vein is drawn: rock, not one flat colour").toBeGreaterThan(40);

  const v0 = await vein(page);
  expect(v0.hp === v0.max && v0.cracks === 0 && !v0.broken, "a fresh vein: full health, no cracks").toBe(true);
  const a = await pt(page, -1.3, 0), b = await pt(page, 1.3, 0);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let k = 1; k <= 50; k++) { await page.mouse.move(a.x + (b.x - a.x) * k / 50, a.y); await page.waitForTimeout(45); }
  await page.mouse.up();
  let v1 = await vein(page);
  expect([v1.hp, v1.tinks], "a slow drag just tinks off the rock, no damage").toEqual([v1.max, 1]);
  await swing(page, 0);
  v1 = await vein(page);
  expect(v1.strikes === 1 && v1.hp < v1.max && v1.cracks >= 1, `one swing: one strike, a crack opens (hp ${Math.round(v1.hp)})`).toBe(true);
  const bar = await page.evaluate(() => parseFloat(document.getElementById("veinBar").style.width));
  expect(Math.abs(bar - 100 * v1.hp / v1.max), "the vein bar shows what is left").toBeLessThan(0.5);
  await expect(page.locator("#mSwings"), "the swing count shows").toHaveText("1");
  await page.waitForTimeout(40);
  await swing(page, 1);
  const v2 = await vein(page);
  expect(v2.strikes === 2 && v2.cracks > v1.cracks, "a second swing: more cracks").toBe(true);
});

test("leaving halfway keeps the visit, even across a reload: back in with no second ad", async ({ page }) => {
  await fresh(page);
  await enter(page);
  await swing(page, 0);
  await page.click("#mLeaveBtn");
  await expect(page.locator("#mineBody"), "LEAVE goes back to the entrance").toBeVisible();
  await expect(page.locator("#mineScene")).toBeHidden();
  await expect(page.locator("#mineNote"), "told the visit is kept").toContainText("visit is saved");
  await expect(page.locator('[data-act="enter-mine"]'), "the way back in").toContainText("BACK TO THE VEIN");
  await reload(page);
  expect((await saved(page)).mine.pass, "the visit survives a reload").toBe(true);
  await setAdSeconds(page, 30);
  await page.click('[data-act="enter-mine"]');
  await expect(page.locator("#adOverlay"), "no second ad").toBeHidden();
  await expect(page.locator("#mineScene")).toBeVisible();
});

test("cracking the vein pays exactly 5 diamonds once, and the next visit takes another ad", async ({ page }) => {
  await fresh(page);
  await enter(page);
  const vb = await crack(page);
  expect(vb.broken, `the vein cracks open (${vb.strikes} swings)`).toBe(true);
  const w = await wallet(page);
  expect(w.diamonds, "pays exactly 5 diamonds").toBe(10 + VEIN);
  const s = await saved(page);
  expect([s.wallet.diamonds, s.mine.pass], "the diamonds are saved and the visit is used up").toEqual([w.diamonds, false]);
  await page.waitForSelector("#mresult", { state: "visible", timeout: 6000 });
  await expect(page.locator("#mresult"), "the result shows the diamonds won").toContainText(`+${VEIN}`);
  await swing(page, 0);
  expect((await wallet(page)).diamonds, "swinging at the rubble pays nothing more").toBe(10 + VEIN);
  await page.click('[data-act="mine-leave"]');
  await expect(page.locator("#mineBody"), "back at the entrance").toBeVisible();
  await expect(page.locator('[data-act="enter-mine"]'), "another visit takes another ad").toContainText("ENTER THE MINE");
  await expect(page.locator("#mineNote"), "no stale visit message").not.toContainText("visit is saved");
});

test("diamonds buy land, and too few points at the mine", async ({ page }) => {
  await fresh(page);
  await page.click("#tabFarm");
  await expect(page.locator('[data-act="landdiamonds"]'), "the farm offers land for diamonds").toBeVisible();
  await page.evaluate(() => { __farm.game.wallet.diamonds = 3; __farm.tick(); });
  await page.click('[data-act="landdiamonds"]', { force: true });   // aria-disabled, still tappable to explain why
  await expect(page.locator(".plot[data-i]"), "too few diamonds: no land").toHaveCount(2);
  expect((await wallet(page)).diamonds, "nothing spent").toBe(3);
  await expect(page.locator("#toast"), "points at the mine").toContainText("The mine has more");
  await page.evaluate(() => { __farm.game.wallet.diamonds = 15; __farm.tick(); });
  await page.click('[data-act="landdiamonds"]');
  await expect(page.locator(".plot[data-i]"), "land bought").toHaveCount(3);
  expect((await wallet(page)).diamonds, "for 10 diamonds").toBe(5);
  expect((await saved(page)).farm.plots.length, "the land is saved").toBe(3);
});

test("the free game: trees grow on real timers, and no ad gates planting, growing, chopping or turning", async ({ page }) => {
  await fresh(page);
  await page.click("#tabFarm");
  await page.evaluate(() => { __farm.game.wallet.coins = Math.max(__farm.game.wallet.coins, 500); __farm.tick(); });
  await page.click('.plot[data-i="0"]');
  await page.click('[data-plant="walnut"]');
  await expect(page.locator('.plot[data-i="0"]'), "a planted tree grows over time").toHaveClass(/growing/);
  await expect(page.locator("#adOverlay"), "planting never shows an ad").toBeHidden();
  expect(await page.textContent("body")).not.toMatch(/watch an ad to (plant|grow|chop|turn|continue)/i);
  await page.click("#tabLathe");
  await expect(page.locator("#stage"), "the lathe is there with no gate").toBeVisible();
});

test("the full unlock removes every ad and timer, keeps the vein's pay, and survives a reload", async ({ page }) => {
  await fresh(page);
  await page.click("#tabFarm");
  await page.evaluate(() => { __farm.game.wallet.coins = Math.max(__farm.game.wallet.coins, 500); __farm.tick(); });
  await page.click('.plot[data-i="0"]');
  await page.click('[data-plant="walnut"]');   // growing while free; ready once unlocked

  await page.click("#tabMine");
  await expect(page.locator("#fullBadge"), "locked: no FULL badge").toBeHidden();
  await page.click('[data-act="unlock"]');
  await expect(page.locator("#mineBody"), "the preview unlock says no money is taken").toContainText("no money is taken");
  await page.click('[data-act="unlock-cancel"]');
  expect((await saved(page)).mine.unlocked, "cancelling leaves the game free").toBe(false);
  await page.click('[data-act="unlock"]');
  await page.click('[data-act="unlock-confirm"]');
  await expect(page.locator("#fullBadge"), "unlocked: a FULL badge").toBeVisible();
  expect((await saved(page)).mine.unlocked, "the unlock is saved").toBe(true);
  await expect(page.locator("#mineBody")).toContainText("Full game unlocked");
  await expect(page.locator("#mineBody")).toContainText("no ads");

  const d0 = (await wallet(page)).diamonds, adsBefore = (await saved(page)).mine.adsWatched;
  await page.click('[data-act="enter-mine"]');
  await expect(page.locator("#adOverlay"), "entering the mine shows no ad").toBeHidden();
  await expect(page.locator("#mineScene")).toBeVisible();
  await crack(page);
  expect((await wallet(page)).diamonds, "the vein still pays the same").toBe(d0 + VEIN);
  await page.waitForSelector('[data-act="mine-again"]', { state: "visible", timeout: 6000 });
  await page.click('[data-act="mine-again"]');
  const v = await vein(page);
  expect(!v.broken && v.hp === v.max, "crack another: a fresh vein").toBe(true);
  await crack(page);
  expect((await wallet(page)).diamonds, "the second vein pays too").toBe(d0 + 2 * VEIN);
  expect((await saved(page)).mine.adsWatched, "no ad counted").toBe(adsBefore);
  await page.waitForSelector("#mresult", { state: "visible", timeout: 6000 });
  await page.click('[data-act="mine-leave"]');

  await page.click("#tabFarm");
  await expect(page.locator('.plot[data-i="0"]'), "the walnut that was growing is ready").toHaveClass(/mature/);
  await expect(page.locator('.plot[data-i="0"] .plot-time'), "no countdown").toContainText("Ready");
  await page.click('.plot[data-i="1"]');
  await expect(page.locator("#ctx"), "planting says ready right away").toContainText(/ready right away/i);
  await page.click('[data-plant="oak"]');
  await expect(page.locator('.plot[data-i="1"]'), "a new tree is ready the moment it is planted").toHaveClass(/mature/);
  await expect(page.locator('[data-act="speedup"], [data-act="grownow"]'), "no speed-up buttons to sell").toHaveCount(0);

  await reload(page);
  await expect(page.locator("#fullBadge"), "reload: still unlocked").toBeVisible();
  await expect(page.locator('.plot[data-i="1"]'), "reload: trees are still ready").toHaveClass(/mature/);
  await expect(page.locator("#toast"), "reload: no stale welcome-back message").not.toContainText("While you were away");
});

test("at phone width nothing spills sideways, and no em dashes on screen", async ({ page }) => {
  await fresh(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "the mine screen does not scroll sideways").toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => { const n = document.getElementById("tabs"); return n.scrollWidth - n.clientWidth; }), "the tab bar and wallet fit at 420px").toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.body.innerText)).not.toContain("—");
});
