// Decorations at Arbor Freight, in the 3D workshop (issue #35 part 6; ported from
// tests/e2e-decor.mjs, issue #56). Every test starts a fresh player on the 3D view.
import { test, expect, gameUrl, ready, tick } from "./game.mjs";

test.use({ viewport: { width: 360, height: 800 } });

/* A fresh player in the shop; `money` coins on top for buying. */
async function open(page, money) {
  await page.goto(gameUrl("tutorial=off&testclock" + (money ? `&coins=${money}` : ""), "shop"));
  await ready(page);
}
const is3d = (page) => page.evaluate(() => !!(window.__lathe.views && window.__lathe.views.current.kind === "3d"));
// the test clock draws one frame per advance(): run frame by frame where the workshop's own timers matter
const frames = (page, n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__lathe.advance(1 / 60); }, n);
/* `s` seconds of game time for the cat, drawing one frame a second instead of sixty: the lathe
   steps every 1/60 s (advance draws once), and the cat's own timers catch up without drawing. */
const catSecs = (page, s) => page.evaluate((s) => {
  const v = window.__lathe.views.current;
  for (let k = 0; k < Math.round(s * 4); k++) { window.__lathe.advance(0.25); for (let i = 0; i < 14; i++) v.catTick(1 / 60); }
}, s);
/* What the 3D workshop shows, after a frame on the lathe screen. */
async function shown(page) {
  await page.evaluate(() => { window.Game.showScreen("lathe"); window.__lathe.advance(1 / 30); });
  return page.evaluate(() => window.__lathe.views.current.decorShown ? window.__lathe.views.current.decorShown() : null);
}
const toShop = (page) => page.evaluate(() => { window.Game.showScreen("shop"); window.__shop.ui.render(true); });
const buyDecor = async (page, id) => { await toShop(page); await page.locator(`[data-decor="${id}"]`).click(); };
const onLathe = async (page) => { await page.evaluate(() => { window.Game.showScreen("lathe"); window.Lathe.mountBlank(null); }); await tick(page, 0.2); };

test("the store's DECORATIONS: five things, priced; short of coins, SAVE UP", async ({ page }) => {
  await open(page);
  await expect(page.locator("#afDecor")).toHaveCount(1);
  await expect(page.locator("#afDecor")).toContainText("DECORATIONS");
  await expect(page.locator("[data-decor-card]"), "five things for the workshop").toHaveCount(5);
  await expect(page.locator('[data-decor-card="disco"]'), "the disco ball is 2,500").toContainText("2500");
  await expect(page.locator('[data-decor="disco"]'), "short of coins: SAVE UP").toContainText("SAVE UP");
  await page.locator('[data-decor="disco"]').click({ force: true });
  expect(await page.evaluate(() => window.__farm.decor.owns("disco")), "a tap buys nothing").toBe(false);
});

for (const [id, key] of [["radio", "radio"], ["string_lights", "strings"], ["cat", "cat"], ["trophy_wall", "trophyWall"]]) {
  test(`buying the ${id} takes its price and shows it in the workshop`, async ({ page }) => {
    await open(page, 9000);
    await toShop(page);
    const before = await page.evaluate(() => window.__farm.state.wallet.balance("coins"));
    await page.locator(`[data-decor="${id}"]`).click();
    const after = await page.evaluate(() => window.__farm.state.wallet.balance("coins"));
    const price = await page.evaluate((id) => window.Game.Decor.ITEMS[id].price, id);
    expect(before - after, "bought for its price").toBe(price);
    expect(await page.evaluate((id) => window.__farm.decor.owns(id), id)).toBe(true);
    if (await is3d(page)) {
      const s = await shown(page);
      expect(s[key], "it shows in the workshop").toBeTruthy();
      if (id === "cat") expect(s.picture, "with the cat, a small picture hangs on the back wall").toBe(true);
    }
  });
}

test("the disco ball goes up as the light, in Lighting's USE list, and a reload keeps it", async ({ page }) => {
  await open(page, 9000);
  await buyDecor(page, "disco");
  const st = await page.evaluate(() => ({ disco: window.__lathe.disco, owns: window.__farm.decor.owns("disco"), light: window.__farm.shop.current("light").name }));
  expect(st, "it goes up straight away, as the light").toEqual({ disco: true, owns: true, light: "Disco ball" });
  if (await is3d(page)) {
    const s = await shown(page);
    expect(s.disco, "it hangs where the work light was").toBe(true);
    expect(s.spots, "throwing spots").toBeGreaterThan(0);
  }
  await toShop(page);
  const rows = await page.locator('.af-line[data-line="light"] .af-tier').allTextContents();
  expect(rows.some((t) => /Disco ball/.test(t) && /ACTIVE/.test(t)), "Lighting's USE list has the disco ball, ACTIVE").toBe(true);
  expect(rows.some((t) => /Bare bulb/.test(t) && /USE/.test(t)), "and the bulb to go back to").toBe(true);
  await page.locator('[data-use="light"][data-tier="0"]').click();
  expect(await page.evaluate(() => ({ disco: window.__lathe.disco, level: window.__lathe.lightLevel })), "USE on the bare bulb takes it down").toEqual({ disco: false, level: 0 });
  if (await is3d(page)) {
    const s = await shown(page);
    expect([s.disco, s.spots], "no ball, no spots").toEqual([false, 0]);
  }
  await toShop(page);
  await page.locator('[data-use="light"][data-tier="disco"]').first().click();
  expect(await page.evaluate(() => window.__lathe.disco), "USE on the disco ball puts it back").toBe(true);
  await page.evaluate(() => window.__farm.persist());
  await page.reload();
  await ready(page);
  await tick(page, 0.1);
  expect(await page.evaluate(() => window.__lathe.disco), "a reload keeps it").toBe(true);
});

test("the radio: PLAY and STOP in the store, or a tap on it by the lathe", async ({ page }) => {
  await open(page, 9000);
  await buyDecor(page, "radio");
  await toShop(page);
  const btn = page.locator("[data-radio]");
  await expect(btn).toContainText("PLAY THE RADIO");
  await btn.click();
  expect(await page.evaluate(() => [window.__farm.decor.radioOn(), window.Lathe.audio.radioOn()]), "PLAY starts the tune").toEqual([true, true]);
  await expect(btn, "the button says STOP").toContainText("STOP THE RADIO");
  await btn.click();
  expect(await page.evaluate(() => [window.__farm.decor.radioOn(), window.Lathe.audio.radioOn()]), "STOP stops it").toEqual([false, false]);

  test.skip(!(await is3d(page)), "3D unavailable: no radio to tap");
  await onLathe(page);   // a blank on the lathe: no picker over the stage
  const at = await page.evaluate(() => {
    const v = window.__lathe.views.current, r = document.getElementById("stage").getBoundingClientRect();
    for (let y = 0; y < r.height; y += 6) for (let x = 0; x < r.width; x += 6) if (v.decorAt(x, y) === "radio") return { x: r.left + x + 12, y: r.top + y + 12 };
    return null;
  });
  expect(at, "the radio is on screen by the lathe").toBeTruthy();
  const removed0 = await page.evaluate(() => window.__lathe.work.removedFraction());
  await page.mouse.click(at.x, at.y);
  await tick(page, 0.1);
  expect(await page.evaluate(() => window.__farm.decor.radioOn() && window.Lathe.audio.radioOn()), "a tap on it turns it on").toBe(true);
  expect(await page.evaluate(() => window.__lathe.work.removedFraction()), "and cuts nothing").toBe(removed0);
  await page.mouse.click(at.x, at.y);
  expect(await page.evaluate(() => window.__farm.decor.radioOn()), "another tap turns it off").toBe(false);
});

/* The cat bought, on the lathe screen with a blank, its model loaded (skips when this build
   has no private assets: no ASSETS_TOKEN / private-assets/, so no cat model). */
async function withCat(page) {
  await open(page, 9000);
  await buyDecor(page, "cat");
  test.skip(!(await is3d(page)), "3D unavailable");
  await onLathe(page);
  test.skip(!(await page.evaluate(() => window.Lathe.assets.has("cat.glb"))), "this build has no private assets, so no cat model");
  await page.waitForFunction(() => window.__lathe.views.current.decorShown().catModel, null, { timeout: 15000 });
  await frames(page, 10);
}

test("the cat wakes when you cut, walks off when you stop, and sleeps again after", async ({ page }) => {
  // The walk takes about 40 s of game time; catSecs draws 4 frames a second of it, not 60.
  test.setTimeout(120_000);
  await withCat(page);
  expect((await shown(page)).catModel, "the cat model loads from the private assets").toBe(true);
  // a real cut: press below the log and push up into it while the clock runs
  const at = await page.evaluate(() => {
    const v = window.__lathe.views.current, lay = v.layout(), rect = document.getElementById("stage").getBoundingClientRect();
    return { x: rect.left + lay.left + 0.4 * (lay.right - lay.left), y: Math.min(rect.bottom - 30, rect.top + lay.cy + lay.rPx + 70) };
  });
  let c = await shown(page);
  expect([c.catMode, c.catClip], "it starts asleep on its walkway").toEqual(["asleep", "sleep"]);
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(at.x, at.y - Math.min(40, 4 * i)); await frames(page, 4); }
  c = await shown(page);
  expect(await page.evaluate(() => window.__lathe.working), "the cut is under way").toBe(true);
  expect([c.catMode, c.catClip], "the first cut wakes it: it watches while you work").toEqual(["look", "look"]);
  await page.mouse.up();
  await catSecs(page, 1);
  const x0 = (await shown(page)).catX;
  c = await shown(page);
  expect([c.catMode, c.catClip], "you lift your finger: it gets up and walks").toEqual(["walk", "walk"]);
  for (let i = 0; i < 40 && (await shown(page)).catMode === "walk"; i++) await catSecs(page, 1);
  c = await shown(page);
  expect(["rest", "asleep"], "it lies down at the other end").toContain(c.catMode);
  expect(Math.abs(c.catX - x0), `it walked (${x0} -> ${c.catX})`).toBeGreaterThan(2);
  // cutting again, somewhere not cut yet
  await page.mouse.move(at.x + 60, at.y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(at.x + 60, at.y - Math.min(40, 4 * i)); await frames(page, 4); }
  await page.mouse.up(); await frames(page, 1);
  expect((await shown(page)).catMode, "cutting again: it lifts its head").toBe("look");
  await catSecs(page, 1.5);
  expect((await shown(page)).catMode, "but no second walk inside 30 s").toBe("rest");
  await tick(page, 0.1); await catSecs(page, 5);
  expect((await shown(page)).catMode, "5 s of quiet: asleep again").toBe("asleep");
});

test("the cat looks at a catch, sits up at DONE and now and then rolls", async ({ page }) => {
  await withCat(page);
  await page.evaluate(() => { window.__lathe.catchN = (window.__lathe.catchN || 0) + 1; });   // what a catch does (main.js onCatch)
  await frames(page, 2);
  expect((await shown(page)).catMode, "a catch: it crouches and looks").toBe("look");
  // DONE on a real log: a piece for the shed, and the cat sits up
  await page.evaluate(() => { window.__farm.state.inventory.add("log", { wood: "pine" }, 1); window.Lathe.mountStock({ kind: "log", key: "pine" }); const S = window.__lathe; for (let i = 40; i < 120; i++) S.work.radius[i] *= 0.8; S.work.version++; });
  await tick(page, 0.1);
  await page.click("#doneBtn");
  await tick(page, 0.3);
  const c = await shown(page);
  expect([c.catMode, c.catClip], "DONE: it sits up").toEqual(["sit", "sit"]);
  await page.evaluate(() => window.__lathe.views.current.catRoll());
  await frames(page, 5);
  expect((await shown(page)).catClip, "now and then it rolls onto its back").toBe("roll");
});

test("the trophy wall: delivered pieces stand on it, Legendary ones get a gold plaque", async ({ page }) => {
  await open(page, 9000);
  await buyDecor(page, "trophy_wall");
  test.skip(!(await is3d(page)), "3D unavailable");
  expect((await shown(page)).trophies, "nothing delivered yet: empty stands").toBe(0);
  const delivered = await page.evaluate(() => {
    const f = window.__farm, b = f.board, C = window.Game.Commissions, St = window.Game.State, P = window.Lathe.Paint, R0 = window.Lathe.CFG.R0;
    const o = Object.assign(C.makeOrder(11, { kind: "rolling_pin", wood: "pine" }), { id: 777 });
    b.state.orders.push(o);
    const t = b.targetProfile(o), n = t.length, coat = new P.Coating();
    for (let i = 0; i < n; i++) { const u = i / (n - 1), seg = o.spec.segments.find((s) => u >= s.a && u <= s.b); if (seg && seg.paint) { coat.coat[i] = 1; coat.color.set(P.targetAt(o.spec, u, P.CFG.WOOD_RGB), i * 3); } coat.gloss[i] = P.SHEEN[o.spec.sheen].gloss; }
    const it = f.state.inventory.add("piece", { wood: "pine", shape: "T", profile: St.pack(t), start: St.pack(new Float32Array(n).fill(R0)), coat: { coat: St.pack(coat.coat, 3), color: St.pack(coat.color, 3), gloss: St.pack(coat.gloss, 3) }, rough: St.pack(new Float32Array(n).fill(0.05), 3) });
    return b.deliver(777, it.id).ok;
  });
  expect(delivered, "a rolling pin delivered").toBe(true);
  await page.evaluate(() => { const o = document.getElementById("gradeOverlay"); o.hidden = true; o.innerHTML = ""; });
  await frames(page, 35);
  let s = await shown(page);
  expect([s.trophies, s.gold], "it stands on the wall").toEqual([1, 0]);
  await page.evaluate(() => window.__farm.progress.addStars("rolling_pin", 60));
  await frames(page, 35);
  s = await shown(page);
  expect(s.gold, "Legendary rolling pins: a gold plaque under it").toBe(1);
});
