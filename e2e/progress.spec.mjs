// Progress on screen (issue #35 part 2), in a real page (ported from tests/e2e-progress.mjs, #56).
//  - a delivery plays the celebration: stars fly one at a time, each a pluck and a haptic tick, a tier
//    crossed chimes, it ends with the right bars, names and lines; the rank reward counts into the wallet
//  - a tap skips to the same end state; OK mid-celebration skips and closes in one tap
//  - the header badge shows the rank on every screen and opens the progress panel
//  - Arbor Freight's blueprint cards show mastery; rank 2 brings a new customer; reduced motion
import { test, expect, gameUrl } from "./game.mjs";

test.use({ viewport: { width: 360, height: 800 } });

async function open(page) {
  await page.goto(gameUrl("tutorial=off&view=2d&testclock&reset", "orders"));
  await page.waitForFunction(() => window.__orders && window.__progress && window.__lathe && window.__lathe.setSpec);
  await page.evaluate(() => {
    // count the celebration's sounds and vibrations (they can't be heard here)
    const A = window.Lathe.audio, H = window.Game.Haptics;
    window.__heard = { star: [], levelUp: 0, coinTick: 0, pulse: [] };
    const star = A.star, lv = A.levelUp, ct = A.coinTick, pu = H.pulse;
    A.star = (i) => { window.__heard.star.push(i); star(i); };
    A.levelUp = () => { window.__heard.levelUp++; lv(); };
    A.coinTick = (i) => { window.__heard.coinTick++; ct(i); };
    H.pulse = (n) => { window.__heard.pulse.push(n); pu(n); };
    // a known wallet, an empty shed, and the first order a pine rolling pin
    const f = window.__farm, w = f.state.wallet;
    f.game.inventory.items = []; f.game.inventory.stacks = {};
    w.spend("coins", w.balance("coins")); w.spend("diamonds", w.balance("diamonds")); w.earn("coins", 50);
    const o = f.board.state.orders[0]; o.kind = "rolling_pin"; o.wood = "pine";
    f.board.state.orders.slice(1).forEach((q) => { q.wood = "walnut"; });   // so the piece fits only the first order
    f.persist(); window.__orders.ui.render(true);
  });
}
/* A piece made exactly to an order, put in the shed. */
const addPerfect = (page, orderId) => page.evaluate((id) => {
  const b = window.__orders.board, o = b.get(id), St = window.Game.State, P = window.Lathe.Paint, Cut = window.Lathe.CFG;
  const target = b.targetProfile(o), n = target.length, coat = new P.Coating();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), seg = o.spec.segments.find((s) => t >= s.a && t <= s.b);
    if (seg && seg.paint) { coat.coat[i] = 1; coat.color.set(P.targetAt(o.spec, t, P.CFG.WOOD_RGB), i * 3); }
    coat.gloss[i] = P.SHEEN[o.spec.sheen].gloss;
  }
  window.__farm.state.inventory.add("piece", { wood: o.wood, shape: "Test", profile: St.pack(target), start: St.pack(new Float32Array(n).fill(Cut.R0)),
    coat: { coat: St.pack(coat.coat, 3), color: St.pack(coat.color, 3), gloss: St.pack(coat.gloss, 3) }, rough: St.pack(new Float32Array(n).fill(0.05), 3), sheen: o.spec.sheen });
}, orderId);
/* Deliver the first order's piece through YOUR PIECES (DELIVER there hands it over). */
async function deliverFirst(page) {
  const id = await page.evaluate(() => window.__orders.board.state.orders[0].id);
  await addPerfect(page, id);
  await page.evaluate(() => window.__orders.ui.showPieces());
  await page.locator(`#gradeOverlay [data-give="${id}"]`).first().click();
}
const celState = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s), w = (s) => parseFloat(q(s).style.width);
  return {
    cel: q(".cel") && q(".cel").getAttribute("data-cel"),
    mName: q(".cel-mastery .cel-name").textContent, mBar: w(".cel-mastery .cel-bar i"), mSub: q(".cel-mastery .cel-sub").textContent, mPop: !q(".cel-mastery .cel-pop").hidden && q(".cel-mastery .cel-pop").textContent,
    rName: q(".cel-rank .cel-name").textContent, rRank: q(".cel-rank .cel-rk").textContent, rBar: w(".cel-rank .cel-bar i"), rSub: q(".cel-rank .cel-sub").textContent, rPop: !q(".cel-rank .cel-pop").hidden && q(".cel-rank .cel-pop").textContent,
    line: q(".cel-line").textContent, coins: q("#walletCoins").textContent, diamonds: q("#walletDiamonds").textContent,
    realCoins: window.__farm.state.wallet.balance("coins"), badge: q("#rankLabel").textContent, flying: document.querySelectorAll(".cel-fly").length,
  };
});
/* Where every celebration of the first delivery ends: Familiar rolling pins, Rank 2 Apprentice, all counted in. */
function expectEnd(st) {
  expect(st.cel, "the celebration is done").toBe("done");
  expect(st.mName).toBe("Familiar");
  expect(Math.abs(st.mBar - 2 / 3 * 100), "the mastery bar at 2/3").toBeLessThan(1);
  expect([st.rName, st.rRank]).toEqual(["Apprentice", "2"]);
  expect(st.flying, "no star left in the air").toBe(0);
  expect([st.coins, st.diamonds, st.badge], "the wallet and the badge show what they hold").toEqual([String(st.realCoins), "6", "R2 · Apprentice"]);
}
/* Deliver and tap through to the end: the state the badge, panel and shop tests start from. */
async function delivered(page) {
  await open(page);
  await deliverFirst(page);
  await page.waitForTimeout(150);
  await page.mouse.click(180, 400);
  await page.waitForFunction(() => document.querySelector(".cel[data-cel=done]"));
}

test("DELIVER plays the celebration: stars, plucks, ticks, chimes, the right ending, the reward counted in", async ({ page }) => {
  await open(page);
  await expect(page.locator("#rankLabel"), "a new player's badge").toHaveText("R1 · Hobbyist");
  await deliverFirst(page);
  await page.waitForTimeout(120);
  let st = await celState(page);
  expect(st.cel, "DELIVER starts the celebration").toBe("playing");
  expect([st.mName, st.mBar, st.rName, st.rRank], "it starts from where the player was").toEqual(["", 0, "Hobbyist", "1"]);
  expect(+st.coins, "the wallet shows the pay but holds the rank reward back").toBe(st.realCoins - 100);
  expect(st.diamonds).toBe("0");
  expect(st.badge, "so does the badge").toBe("R1 · Hobbyist");
  await page.waitForTimeout(480);
  expect((await celState(page)).flying, "stars fly from the grade to the bar").toBeGreaterThanOrEqual(1);
  await page.waitForFunction(() => document.querySelector(".cel[data-cel=done]"), null, { timeout: 8000 });
  st = await celState(page);
  const heard = await page.evaluate(() => window.__heard);
  expect(heard.star.slice(0, 3), "each star plucks a note higher").toEqual([0, 1, 2]);
  expect(heard.pulse.filter((p) => p === "star").length, "each star lands with a haptic tick").toBe(3);
  expect(heard.levelUp, "Familiar and Apprentice each chime").toBeGreaterThanOrEqual(2);
  expect(heard.pulse.filter((p) => p === "levelup").length, "and buzz").toBe(2);
  expect(heard.coinTick, "the reward counts in with quick ticks").toBeGreaterThanOrEqual(5);
  expectEnd(st);
  expect(st.mSub).toBe("3/4 stars to Practiced");
  expect(st.mPop, "the +15% pay badge").toMatch(/\+15% pay/);
  expect(Math.abs(st.rBar - 2 / 7 * 100), "the rank bar at 2/7").toBeLessThan(1);
  expect(st.rSub).toBe("3/8 stars to Rank 3");
  expect(st.rPop, "+6 diamonds +100 coins").toMatch(/\+6/);
  expect(st.rPop).toMatch(/\+100/);
  expect(st.line).toMatch(/You're a Familiar rolling pin maker now\. Rolling pins pay \+15%\./);
  expect(st.line).toMatch(/Rank 2: Apprentice!/);
  expect(st.line, "no em dashes").not.toMatch(/—/);
});

test("a tap skips to the same end; the buttons then work; OK mid-celebration skips and closes in one tap", async ({ page }) => {
  await open(page);
  await deliverFirst(page);
  await page.waitForTimeout(150);
  await page.mouse.click(180, 400);
  await page.waitForTimeout(60);
  expectEnd(await celState(page));
  await expect(page.locator("#gradeOverlay"), "the skipping tap doesn't close the card").toBeVisible();
  await page.locator('#gradeOverlay [data-act="board"]').click();
  await expect(page.locator("#gradeOverlay"), "after it, the buttons work").toBeHidden();
  await page.evaluate(() => window.Game.showScreen("orders"));
  await deliverFirst(page);
  await page.waitForTimeout(150);
  await page.locator('#gradeOverlay [data-act="keep"]').click();
  const st = await page.evaluate(() => ({ hidden: document.getElementById("gradeOverlay").hidden, coins: document.getElementById("walletCoins").textContent, real: window.__farm.state.wallet.balance("coins"), lift: document.body.classList.contains("cel-lift") }));
  expect(st, "closed, the wallet all counted in and back in its place").toEqual({ hidden: true, coins: String(st.real), real: st.real, lift: false });
});

test("the header badge moves with the rank, shows on every screen, and opens the progress panel", async ({ page }) => {
  await delivered(page);
  expect(await page.evaluate(() => parseFloat(document.getElementById("rankBar").style.width)), "its bar shows the way to rank 3").toBeCloseTo(2 / 7 * 100, 0);
  await page.locator('#gradeOverlay [data-act="keep"]').click();
  await expect(page.locator("#gradeOverlay"), "OK closes the card").toBeHidden();
  expect(await page.evaluate(() => document.body.classList.contains("cel-lift")), "the wallet goes back to its place").toBe(false);
  for (const scr of ["farm", "lathe", "shop"]) {
    await page.evaluate((s) => window.Game.showScreen(s), scr);
    await expect(page.locator("#rankBadge"), `the badge on the ${scr} screen`).toBeVisible();
  }
  await page.click("#rankBadge");
  const o = page.locator("#progressOverlay");
  await expect(o, "tapping the badge opens the panel").toBeVisible();
  await expect(o).toContainText("RANK 2");
  await expect(o).toContainText("Apprentice");
  await expect(o, "the stars the next rank needs").toContainText("5 more stars to Rank 3 · Journeyman");
  await expect(o, "and its reward").toContainText("9 diamonds and 150 coins");
  const pin = o.locator('[data-skill="rolling_pin"]'), stick = o.locator('[data-skill="walking_stick"]');
  await expect(pin).not.toHaveClass(/unowned/);
  await expect(pin).toContainText("Familiar");
  await expect(pin).toContainText("3/4 stars to Practiced");
  await expect(pin).toContainText("+15% pay");
  await expect(stick, "an unowned blueprint is dimmed").toHaveClass(/unowned/);
  await expect(stick, "and points at Arbor Freight").toContainText("Get the blueprint at Arbor Freight");
  await expect(o.locator(".pp-faces li"), "the customer just met, with a portrait").toHaveCount(1);
  await page.locator('#progressOverlay [data-act="closeprogress"]').click();
  await expect(o, "CLOSE closes it").toBeHidden();
});

test("Arbor Freight's blueprint card shows the mastery", async ({ page }) => {
  await delivered(page);
  await page.locator('#gradeOverlay [data-act="keep"]').click();
  await page.evaluate(() => { window.Game.showScreen("farm"); window.__progress.progress.addStars("rolling_pin", 15); window.Game.showScreen("shop"); });
  await expect(page.locator('[data-bp-card="rolling_pin"] .bp-mastery')).toHaveText("Expert · 18/25 stars to Renowned");
});

test("rank 2 brings Chef Basil Fury to the door; a customer's pastels show on the lathe only for her order", async ({ page }) => {
  await delivered(page);
  await page.locator('#gradeOverlay [data-act="board"]').click();
  await page.evaluate(() => { window.__lathe.advance(0); const b = window.__orders.board; b.state.nextAt = 0; b.refill(); window.__orders.ui.render(true); });
  const intro = page.locator(".order.intro");
  await expect(intro, "his introduction is on the board").toContainText("A new customer is at the door: Chef Basil Fury");
  await expect(page.locator(".order[data-order]"), "as an extra card on a full board").toHaveCount(4);
  await expect(page.locator(".order.empty")).toHaveCount(0);
  await expect(intro.locator(".o-line"), "a line in his voice").toHaveText(/^“.+”$/);
  await expect(intro.locator(".o-quirk"), "and his pay quirk").toHaveText("+20% at 3 stars");
  await page.evaluate(() => { const b = window.__orders.board; b.decline(b.state.orders.find((o) => o.intro).id); window.__orders.ui.render(true); });
  await expect(page.locator(".order[data-order]"), "declined, the board goes back to three").toHaveCount(3);
  await expect(page.locator(".order.empty"), "with no empty slot").toHaveCount(0);
  const sw = await page.evaluate(() => {
    const b = window.__orders.board, C = window.Game.Commissions;
    const o = Object.assign(C.makeOrder(5, { client: "Kaylee Glow", lean: true, owned: b.state.blueprints, kinds: b.state.blueprints }), { id: 999, wood: "pine" });
    b.state.orders.push(o); b.accept(999); window.__lathe.syncOrder();
    const shown = () => Array.from(document.querySelectorAll("#swatches .swatch")).filter((e) => !e.hidden).map((e) => e.dataset.color);
    const withKaylee = shown();
    b.release(); b.decline(999); window.__lathe.syncOrder(); window.__lathe.setSpec(window.Lathe.Paint.generateSpec(3));
    return { need: window.Lathe.Paint.specPaints(o.spec), withKaylee, after: shown() };
  });
  for (const c of sw.need) expect(sw.withKaylee, `Kaylee's ${c} shows while her order is on the lathe`).toContain(c);
  expect(sw.withKaylee.length, "nine everyday swatches plus hers").toBe(9 + sw.need.length);
  expect(sw.after.length, "and hide again after").toBe(9);
});

test.describe(() => {
  test.use({ reducedMotion: "reduce" });
  test("with reduced motion the end state shows at once, and the sounds still play", async ({ page }) => {
    await open(page);
    await deliverFirst(page);
    await page.waitForTimeout(50);
    expectEnd(await celState(page));
    await page.waitForTimeout(1400);
    const quiet = await page.evaluate(() => window.__heard);
    expect(quiet.star.length, "three plucks").toBe(3);
    expect(quiet.levelUp, "a chime").toBeGreaterThanOrEqual(1);
  });
});
