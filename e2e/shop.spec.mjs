// Arbor Freight, the tool store (ported from tests/e2e-shop.mjs, issue #56).
// Every test starts a fresh player with the tutorial off, on the 2D view, on the test clock.
import { test, expect, gameUrl, ready, tick, coins } from "./game.mjs";

const OPEN = "tutorial=off&view=2d&testclock";

/* A fresh player on the shop screen, optionally with playtest money (?coins). */
async function openShop(page, money) {
  await page.goto(gameUrl(OPEN + (money ? `&coins=${money}` : ""), "shop"));
  await ready(page);
  await tick(page, 0.3);
}
/* Spends down to `left` coins and redraws the shop. */
const spendTo = (page, left) => page.evaluate((left) => {
  const w = window.__farm.state.wallet; w.spend("coins", w.balance("coins") - left); window.__shop.ui.render(true);
}, left);
/* Buys lines in the shop by tapping their buttons. */
async function buy(page, ...lines) {
  await page.evaluate(() => window.Game.showScreen("shop"));
  for (const k of lines) await page.click(`[data-buy="${k}"]`);
  await tick(page, 0.2);
}
const toast = (page) => page.locator("#stoast").textContent();
const toLathe = async (page) => { await page.evaluate(() => window.Game.showScreen("lathe")); await tick(page, 0.2); };

test("the store shows every line, what is installed and the next rung's price", async ({ page }) => {
  await openShop(page);
  await expect(page.locator("#screenTitle")).toContainText("ARBOR");
  await expect(page.locator("#tabOrders")).toHaveText("ORDERS");
  await expect(page.locator("#tabShop")).toHaveText("SHOP");
  await expect(page.locator(".af-line[data-line]"), "lighting, motor, chisels, sandpaper, brushes, finishing").toHaveCount(6);
  await expect(page.locator(".bp-card"), "a blueprint card for every piece").toHaveCount(5);
  await expect(page.locator(".bp-card .bp-art"), "each with its drawing").toHaveCount(5);
  await expect(page.locator('[data-blueprint="rolling_pin"]'), "the rolling pin comes with the shed").toContainText("OWNED");
  await expect(page.locator(".af-line[data-line] .af-price"), "each line shows the next rung's price").toHaveCount(6);
  const grit = page.locator('.af-line[data-line="abrasives"]');
  await expect(grit, "80 grit installed").toContainText("80 grit");
  await expect(grit, "150 grit next").toContainText("150 grit");
});

test("short of coins: SAVE UP, and a tap buys nothing", async ({ page }) => {
  await openShop(page);
  await spendTo(page, 100);
  await expect(page.locator('[data-buy="light"]'), "with 100 coins the 150 halogen says SAVE UP").toContainText("SAVE UP");
  await page.click('[data-buy="light"]', { force: true });   // a real tap still lands on a greyed button
  await expect(page.locator("#stoast"), "the store says what it costs").toContainText("150 coins and you have 100");
  expect(await coins(page)).toBe(100);
  expect(await page.evaluate(() => window.__shop.shop.level("light")), "a tap buys nothing").toBe(0);
});

test("blueprints: buying the walking stick's brings its orders, and the board teases the next", async ({ page }) => {
  await openShop(page);
  await spendTo(page, 100);
  // the skip pack has the bat blueprint and the rolling pin is free: the walking stick is next
  await expect(page.locator('[data-blueprint="baseball_bat"]'), "the skip pack came with the bat blueprint").toContainText("OWNED");
  await expect(page.locator('[data-blueprint="walking_stick"]'), "100 coins: the 250 walking stick says SAVE UP").toContainText("SAVE UP");
  expect(await page.evaluate(() => document.querySelector(".bp-card").getAttribute("data-bp-card")), "the cheapest still for sale is at the top").toBe("walking_stick");
  await page.click('[data-blueprint="walking_stick"]', { force: true });
  expect(await coins(page)).toBe(100);
  expect(await page.evaluate(() => window.__orders.board.ownsBlueprint("walking_stick")), "a tap on SAVE UP buys nothing").toBe(false);

  await page.evaluate(() => { window.__farm.state.wallet.earn("coins", 150); window.__shop.ui.render(true); });
  await expect(page.locator('[data-blueprint="walking_stick"]'), "with 250 it says BUY IT").toContainText("BUY IT");
  await page.click('[data-blueprint="walking_stick"]');
  await tick(page, 0.2);
  expect(await coins(page), "BUY IT takes the 250 coins").toBe(0);
  expect(await page.evaluate(() => window.__orders.board.ownsBlueprint("walking_stick")), "and the blueprint is owned").toBe(true);
  await expect(page.locator('[data-bp-card="walking_stick"]'), "its card is stamped OWNED").toContainText("OWNED");
  await expect(page.locator("#stoast"), "the store says so").toContainText("Blueprint bought");

  await page.evaluate(() => window.Game.showScreen("orders"));
  const turned = await page.evaluate(() => {
    const b = window.__orders.board;
    for (let i = 0; i < 60 && !b.state.orders.some((o) => o.kind === "walking_stick"); i++) {
      b.state.orders.slice().forEach((o) => b.decline(o.id));
      b.state.nextAt = 0; b.refill();
    }
    window.__orders.ui.render(true);
    return b.state.orders.map((o) => o.kind);
  });
  expect(turned, "walking stick orders turn up on the board now").toContain("walking_stick");
  for (const k of turned) expect(["walking_stick", "rolling_pin", "baseball_bat"], "and nothing unowned").toContain(k);
  expect(await page.locator('.order[data-kind="walking_stick"] [data-act="take"]').count(), "they can be taken").toBeGreaterThan(0);
  await expect(page.locator(".order.locked"), "nothing on the board is locked").toHaveCount(0);
  await expect(page.locator(".order.teaser"), "the board teases the next blueprint").toHaveCount(1);
  await expect(page.locator(".order.teaser"), "the chair leg").toContainText("Chair leg");
  await expect(page.locator(".order[data-order]"), "the teaser takes no slot").toHaveCount(3);
  await page.click('.order.teaser [data-act="teaser"]');
  await tick(page, 0.2);
  expect(await page.evaluate(() => window.Game.currentScreen()), "its button opens the shop").toBe("shop");
});

test("buying the halogen, and new chisels on the rack; the lathe starts empty", async ({ page }) => {
  await openShop(page, 5000);
  const c0 = await coins(page);
  await buy(page, "light");
  expect(await coins(page), "the halogen costs 150 coins").toBe(c0 - 150);
  expect(await page.evaluate(() => window.__lathe.lightLevel), "and hangs over the lathe").toBe(1);
  await expect(page.locator("#stoast"), "the store says so").toContainText("Installed: Halogen");
  await expect(page.locator('.af-line[data-line="light"]'), "the next rung is offered").toContainText("LED shop panel");
  await expect(page.locator("#walletCoins"), "the wallet shows the new balance").toHaveText(String(await coins(page)));

  await buy(page, "chisels");
  await page.click("#tabLathe");
  await tick(page, 0.4);
  const empty = await page.evaluate(() => ({ empty: window.__lathe.empty, pick: !document.getElementById("lathePick").hidden, done: document.getElementById("doneBtn").getAttribute("aria-disabled") }));
  expect(empty, "the lathe starts empty and asks what to turn").toEqual({ empty: true, pick: true, done: "true" });
  await expect(page.locator("#stockLabel")).toHaveText("PICK WOOD");
  const box = await page.locator("#stage").boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.9); await page.mouse.down(); await tick(page, 0.3); await page.mouse.up();
  expect(await page.evaluate(() => window.__lathe.work.removedFraction()), "a touch on the empty lathe cuts nothing").toBe(0);
  await page.click('#lathePick [data-stock="practice"]');
  await tick(page, 0.1);
  expect(await page.evaluate(() => !window.__lathe.empty && document.getElementById("lathePick").hidden), "picking the practice blank mounts it").toBe(true);
  await expect(page.locator('#toolsCut [data-tip="parting"]'), "a parting tool is on the rack").toBeVisible();
  await page.locator('#toolsCut [data-tip="parting"]').click();
  expect(await page.evaluate(() => window.__lathe.tip), "and can be picked").toBe("parting");
});

test("the tool row: four slots, then MORE and the drawer", async ({ page }) => {
  await openShop(page, 5000);
  await buy(page, "chisels");
  await toLathe(page);
  await page.click('#lathePick [data-stock="practice"]');
  await tick(page, 0.1);
  const row = () => page.evaluate(() => ({ row: window.__lathe.row.slice(), more: !document.getElementById("tipMore").hidden, tip: window.__lathe.tip, cols: getComputedStyle(document.getElementById("toolsCut")).gridTemplateColumns.split(" ").length }));
  let r = await row();
  expect(r.cols, "four slots").toBe(4);
  expect(r.row, "four tools fit: no MORE").toHaveLength(4);
  expect(r.more).toBe(false);
  await expect(page.locator("#toolsCut .tdesc"), "the row is icon and name only").toHaveCount(0);
  expect((await page.locator("#tipGouge").boundingBox()).height, "the buttons are compact").toBeLessThanOrEqual(56);

  await buy(page, "chisels");      // the detail gouge: five tools, four slots
  await toLathe(page);
  r = await row();
  expect(r.more && r.row.length === 3, `five tools: three in the row and MORE (${r.row.join(", ")})`).toBe(true);
  expect(r.row, "the new detail gouge goes in the row").toContain("detail");
  await expect(page.locator("#tipDetail.is-new"), "glowing NEW").toHaveCount(1);
  const hidden = ["gouge", "skew", "sand", "parting", "detail"].find((k) => !r.row.includes(k) && k !== r.tip);
  await page.click("#tipMore");
  await expect(page.locator("#toolDrawer"), "MORE opens the drawer").toBeVisible();
  await expect(page.locator("#toolDrawer .td-card"), "every tool is in it as a full card").toHaveCount(6);
  await expect(page.locator("#toolDrawer .td-card small"), "with its description").toHaveCount(6);
  await expect(page.locator("#toolDrawer .td-card.locked"), "the roughing gouge, not bought yet, is greyed").toHaveCount(1);
  await expect(page.locator("#toolDrawer .td-card.locked"), "with its price").toContainText("2500 coins");
  await page.click(`#toolDrawer [data-pick="${hidden}"]`);
  await tick(page, 0.1);
  r = await row();
  expect(r.tip === hidden && r.row.includes(hidden) && r.row.length === 3 && r.more, `picking the ${hidden} from the drawer selects it and puts it in the row`).toBe(true);
  await expect(page.locator("#toolDrawer"), "and closes the drawer").toBeHidden();
  await page.click("#tipMore");
  await page.mouse.click(200, 60);                // a tap outside the sheet
  await expect(page.locator("#toolDrawer"), "a tap outside closes it").toBeHidden();
  await page.click("#tipMore");
  const sb = await page.locator("#toolSheet").boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 20); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(sb.x + sb.width / 2, sb.y + 20 + i * 20);
  await page.mouse.up();
  await expect(page.locator("#toolDrawer"), "so does a swipe down").toBeHidden();
  await page.click("#tipMore");
  await page.click("#toolDrawer .td-card.locked");
  await tick(page, 0.1);
  expect(await page.evaluate(() => window.Game.currentScreen()), "a tool you don't own opens its line in the store").toBe("shop");
});

/* The same short stroke on a fresh blank, in a mode, returning what it achieved. */
async function stroke(page, mode, hold) {
  await page.evaluate((m) => { window.Lathe.mountBlank(null); window.__lathe.setMode(m); }, mode);
  await tick(page, 0.2);
  const box = await page.locator("#stage").boundingBox();
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.8;
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y - 4 * i); await tick(page, 0.016); }
  await tick(page, hold);
  await page.mouse.up();
  await tick(page, 0.1);
  return page.evaluate((m) => m === "cut" ? window.__lathe.work.removedFraction() : m === "paint" ? window.__lathe.coat.coverage() : window.__lathe.coat.avgGloss(), mode);
}

test("a bigger motor: the same pass takes more wood off", async ({ page }) => {
  await openShop(page, 5000);
  await toLathe(page);
  await page.evaluate(() => window.__lathe.setTip("gouge"));
  const before = await stroke(page, "cut", 0.6);
  await buy(page, "motor");
  await toLathe(page);
  expect(await page.evaluate(() => window.__lathe.cutBoost), "the one horse motor is installed").toBeGreaterThan(0.5);
  const after = await stroke(page, "cut", 0.6);
  expect(after, `more off with the bigger motor (${(before * 100).toFixed(2)}% -> ${(after * 100).toFixed(2)}%)`).toBeGreaterThan(before);
});

test("a better brush and sprayer: more paint and more sheen per stroke", async ({ page }) => {
  await openShop(page, 5000);
  await toLathe(page);
  const paint0 = await stroke(page, "paint", 0.15), sheen0 = await stroke(page, "finish", 0.15);
  await buy(page, "brushes");
  await expect(page.locator("#stoast"), "the sash brush is installed").toContainText("Installed: Sash brush");
  await buy(page, "finish");
  await expect(page.locator("#stoast"), "the trigger sprayer is installed").toContainText("Installed: Trigger sprayer");
  await toLathe(page);
  const paint1 = await stroke(page, "paint", 0.15), sheen1 = await stroke(page, "finish", 0.15);
  await expect(page.locator("#finishName"), "the finish panel names the trigger sprayer").toHaveText("TRIGGER SPRAYER");
  expect(paint1, `more paint with the sash brush (${paint0.toFixed(3)} -> ${paint1.toFixed(3)})`).toBeGreaterThan(paint0 * 1.2);
  expect(sheen1, `more sheen with the trigger sprayer (${sheen0.toFixed(3)} -> ${sheen1.toFixed(3)})`).toBeGreaterThan(sheen0 * 1.2);
});

test("what was bought is saved: a reload keeps it", async ({ page }) => {
  await openShop(page, 5000);
  await buy(page, "light", "chisels", "motor", "brushes", "finish");
  await page.evaluate(() => window.__farm.persist());
  await page.reload();
  await ready(page);
  await tick(page, 0.2);
  const kept = await page.evaluate(() => ({ light: window.__lathe.lightLevel, tips: window.__lathe.tips, boost: window.__lathe.cutBoost, flow: window.__lathe.brushTool.flow, rate: window.__lathe.sprayGun.rate }));
  expect(kept.light, "the lamp is still there").toBe(1);
  expect(kept.tips, "and the chisel").toContain("parting");
  expect(kept.boost, "and the motor").toBeGreaterThan(0.5);
  expect(kept.flow, "and the brush").toBeGreaterThan(1);
  expect(kept.rate, "and the sprayer").toBeGreaterThan(1);
});

test("reset profile: two taps in Settings, or ?reset on the URL", async ({ page }) => {
  await openShop(page, 5000);
  await buy(page, "light");
  await page.evaluate(() => window.__farm.persist());
  await page.click("#settingsBtn");
  await expect(page.locator("#settingsOverlay"), "the gear opens Settings").toBeVisible();
  const reset = page.locator('#settingsOverlay [data-act="reset"]');
  await reset.click();
  await expect(reset, "one tap only arms it").toContainText("TAP AGAIN");
  expect(await page.evaluate(() => window.__shop.shop.level("light")), "nothing is wiped yet").toBe(1);
  await Promise.all([page.waitForNavigation(), reset.click()]);
  await ready(page);
  await tick(page, 0.2);
  const fresh = await page.evaluate(() => ({ coins: window.__farm.state.wallet.balance("coins"), light: window.__shop.shop.level("light"), motor: window.__shop.shop.level("motor"), tips: window.__lathe.tips.length }));
  expect(fresh, "the second tap starts over as a new player").toEqual({ coins: 250, light: 0, motor: 0, tips: 3 });
  await page.evaluate(() => { window.__farm.state.wallet.earn("coins", 77); window.__farm.persist(); });
  await page.goto(gameUrl(OPEN + "&reset"));
  await ready(page);
  expect(await coins(page), "?reset on the URL starts over too").toBe(250);
  expect(await page.evaluate(() => location.search), "and drops itself from the URL, so a reload does not wipe again").not.toMatch(/reset/);
});

test("USE: any tier owned can be put back in use, and a reload keeps it", async ({ page }) => {
  await openShop(page, 9500);
  for (const k of ["light", "motor", "abrasives", "brushes", "finish"]) { await page.locator(`[data-buy="${k}"]`).click(); await page.locator(`[data-buy="${k}"]`).click(); }
  await page.locator('[data-buy="chisels"]').click();
  const L = await page.evaluate(() => window.Game.Shop.LINES);
  let u = await page.evaluate(() => ({ light: window.__lathe.lightLevel, boost: window.__lathe.cutBoost }));
  expect(u, "the tiers just bought are the ones in use").toEqual({ light: 2, boost: L.motor.tiers[2].boost });
  await expect(page.locator('[data-use="light"]'), "every lamp owned has a button").toHaveCount(3);
  await expect(page.locator('[data-use="light"][data-tier="2"]'), "ACTIVE on the one in use").toContainText("ACTIVE");
  await expect(page.locator('[data-use="light"][data-tier="0"]'), "USE on the others").toContainText("USE");
  await expect(page.locator('[data-use="chisels"]'), "chisels have none: each tier adds tools").toHaveCount(0);
  for (const k of ["light", "motor", "abrasives", "brushes", "finish"]) await page.locator(`[data-use="${k}"][data-tier="0"]`).click();
  u = await page.evaluate(() => ({ light: window.__lathe.lightLevel, boost: window.__lathe.cutBoost, grit: window.__lathe.grit, brush: window.__lathe.brushTool, spray: window.__lathe.sprayGun, finish: document.getElementById("finishName").textContent }));
  expect(u.light, "USE on the bare bulb: the light drops back at once").toBe(0);
  expect(u.boost, "the half horse motor: slower again").toBe(L.motor.tiers[0].boost);
  expect(u.grit, "80 grit back on the rack").toEqual(L.abrasives.tiers[0].grit);
  expect(u.brush, "the old brush is back").toEqual(L.brushes.tiers[0].brush);
  expect(u.spray, "and the spray bottle").toEqual(L.finish.tiers[0].spray);
  expect(u.finish).toBe("SPRAY BOTTLE");
  await expect(page.locator('[data-use="light"][data-tier="0"]'), "the buttons follow").toContainText("ACTIVE");
  await expect(page.locator('[data-use="light"][data-tier="2"]')).toContainText("USE");
  await page.evaluate(() => window.__farm.persist());
  await page.reload();
  await ready(page);
  await tick(page, 0.2);
  u = await page.evaluate(() => ({ light: window.__lathe.lightLevel, owned: window.__shop.shop.level("light"), boost: window.__lathe.cutBoost }));
  expect(u, "a reload keeps the tiers in use, and still owns the rest").toEqual({ light: 0, owned: 2, boost: L.motor.tiers[0].boost });
  await page.evaluate(() => window.Game.showScreen("shop"));
  await page.locator('[data-use="light"][data-tier="1"]').click();
  expect(await page.evaluate(() => window.__lathe.lightLevel), "USE on the halogen hangs the halogen").toBe(1);
});

for (const w of [360, 412]) {
  test(`no sideways scroll at ${w}px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 800 });
    await openShop(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  });
}

test("playtest money: ?coins and ?diamonds give a fresh player money, once", async ({ page }) => {
  await page.goto(gameUrl("reset&coins=5000&diamonds=50&" + OPEN, "shop"));
  await page.waitForFunction(() => window.__farm && window.__farm.state);
  const wal = () => page.evaluate(() => ({ c: window.__farm.state.wallet.balance("coins"), d: window.__farm.state.wallet.balance("diamonds") }));
  const w1 = await wal();
  expect(w1.c).toBeGreaterThanOrEqual(5000);
  expect(w1.d).toBeGreaterThanOrEqual(50);
  await expect(page.locator("#walletCoins"), "the header wallet shows it").toHaveText(String(w1.c));
  const search = await page.evaluate(() => location.search);
  expect(search, "the money params leave the URL").not.toMatch(/coins|diamonds|reset/);
  expect(search, "the rest stay").toMatch(/tutorial=off/);
  await page.reload();
  await page.waitForFunction(() => window.__farm && window.__farm.state);
  expect(await wal(), "a reload keeps the money and adds none").toEqual(w1);
});
