// Order cards that say where the wood is, and get it for you (ported from tests/e2e-orders-wood.mjs, #56).
//  - no wood anywhere: PLANT ONE asks first, then plants; short of coins or plots, it says why
//  - growing: a live countdown, SEE THE TREE; grown: CHOP IT DOWN takes the order, opens the forest
//  - the sawn blank: TURN IT NOW (for the order) or INTO THE SHED; a blank in the shed: TAKE IT
//  - DELIVER only for a piece the customer would take; YOUR PIECES lists them all
import { test, expect, gameUrl } from "./game.mjs";

test.use({ viewport: { width: 400, height: 860 } });
const NO_DASH = /[—–]/;

/* An empty shed and farm, 100 coins, and the board's first pine order. Returns its card helpers. */
async function open(page) {
  await page.goto(gameUrl("tutorial=off&view=2d&testclock&reset", "orders"));
  await page.waitForFunction(() => window.__orders && window.__lathe && window.__lathe.setSpec);
  await page.evaluate(() => {
    const f = window.__farm, inv = f.game.inventory;
    inv.stacks = {}; inv.items = [];
    f.farm.state.plots = f.farm.state.plots.map(() => null);
    const w = f.state.wallet; w.spend("coins", w.balance("coins")); w.earn("coins", 100);
    f.persist(); window.__orders.ui.render(true);
  });
  const id = await page.locator('.order[data-order][data-wood="pine"]').first().getAttribute("data-order");
  const card = page.locator(`.order[data-order="${id}"]`);
  return {
    id: Number(id), card,
    text: async () => (await card.textContent()).replace(/\s+/g, " "),
    act: (a) => card.locator(`[data-act="${a}"]`),
    render: () => page.evaluate(() => window.__orders.ui.render(true)),
  };
}
/* A pine in plot 1, planted `agoMs` ago (a big number: grown). */
const plantPine = (page, agoMs) => page.evaluate((ago) => { const f = window.__farm; f.farm.state.plots[0] = { wood: "pine", plantedAt: Date.now() - ago, skipped: 0 }; f.persist(); window.Game.showScreen("orders"); window.__orders.ui.render(true); }, agoMs);
/* CHOP IT DOWN on a grown pine, then the sawn blank arriving as it does when the saw frees it
   (the real saw is played in harvest.spec.mjs). Returns the blank's id. */
async function sawnBlank(page, c) {
  await plantPine(page, 1e9);
  await c.act("fell").click();
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    const f = window.__farm, S = window.__lathe;
    f.farm.fell(0);
    f.state.inventory.take("log", "pine");
    const it = f.state.inventory.add("blank", { wood: "pine", seed: 3, profile: window.Game.State.pack(new Float32Array(S.work.radius.length).fill(S.work.baseRadius[0])), lengthUnits: 1, lengthRatio: 1, girthUnits: 1 });
    window.Lathe.harvestHost.offerBlank(it);
    return it.id;
  });
}
/* Two turned pine pieces in the shed: one left as the round blank, one made exactly to the order. */
const twoPieces = (page, id) => page.evaluate((id) => {
  const f = window.__farm, b = window.__orders.board, C = window.Game.Commissions, St = window.Game.State, P = window.Lathe.Paint, o = b.get(id);
  const target = C.targetProfile(o), n = target.length, base = new Float32Array(n).fill(window.__lathe.work.baseRadius[0]);
  const bad = f.state.inventory.add("piece", { wood: "pine", from: "blank", shape: "Test", profile: St.pack(base), start: St.pack(base), order: null,
    coat: { coat: St.pack(new Float32Array(n), 3), color: St.pack(new Float32Array(n * 3), 3), gloss: St.pack(new Float32Array(n), 3) }, sheen: null, spec: null, match: null, removed: 0, rough: St.pack(new Float32Array(n).fill(0.1), 3) });
  const coat = new Float32Array(n), color = new Float32Array(n * 3), gloss = new Float32Array(n).fill(P.SHEEN[o.spec.sheen].gloss);
  for (let i = 0; i < n; i++) { const t = i / (n - 1), sg = o.spec.segments.find((s) => t >= s.a && t <= s.b); if (sg && sg.paint) { coat[i] = 1; color.set(P.PALETTE[sg.paint].rgb, i * 3); } }
  const good = f.state.inventory.add("piece", { wood: "pine", from: "blank", shape: "Test", profile: St.pack(target), start: St.pack(base), order: id,
    coat: { coat: St.pack(coat, 3), color: St.pack(color, 3), gloss: St.pack(gloss, 3) }, sheen: o.spec.sheen, spec: o.spec, match: 1, removed: 0.3, rough: St.pack(new Float32Array(n), 3) });
  window.__orders.ui.render(true);
  return { bad: b.preview(id, bad.id).accepted, good: b.preview(id, good.id).accepted };
}, id);

test("no wood anywhere: PLANT ONE asks first, NOT NOW plants nothing, PLANT IT plants for the seed's price", async ({ page }) => {
  const c = await open(page);
  expect(await c.text(), "no pine in the shed or on the farm").toMatch(/No pine in the shed or on the farm/);
  await expect(c.act("plant"), "PLANT ONE").toHaveCount(1);
  expect(await c.text()).toMatch(/PLANT ONE/);
  expect(await c.text(), "with the seed's price").toMatch(/10 coins/);
  await c.act("plant").click();
  const ov = page.locator("#gradeOverlay");
  await expect(ov, "it asks first").toBeVisible();
  for (const s of ["Plant a pine?", "plot 1", "You have 100"]) await expect(ov).toContainText(s);
  expect(await ov.textContent(), "no em dashes in the question").not.toMatch(NO_DASH);
  await page.click('#gradeOverlay [data-act="noplant"]');
  await expect(ov).toBeHidden();
  expect(await page.evaluate(() => !window.__farm.farm.plotAt(0)), "NOT NOW plants nothing").toBe(true);
  await c.act("plant").click();
  await page.click('#gradeOverlay [data-act="doplant"]');
  const w = await page.evaluate(() => ({ wood: window.__farm.farm.plotAt(0) && window.__farm.farm.plotAt(0).wood, coins: window.__farm.state.wallet.balance("coins") }));
  expect(w, "PLANT IT plants a pine in plot 1 for 10 coins").toEqual({ wood: "pine", coins: 90 });
});

test("growing: the card counts down live, and SEE THE TREE opens the farm on it", async ({ page }) => {
  const c = await open(page);
  await plantPine(page, 0);
  expect(await c.text(), "the card shows it growing, with the time to go").toMatch(/Your pine tree is growing: .* to go/);
  const t0 = await c.card.locator("[data-grow]").textContent();
  await page.evaluate(() => { window.__farm.farm.plotAt(0).plantedAt -= 20000; window.__farm.persist(); });
  await expect(c.card.locator("[data-grow]"), `the countdown ticks from ${t0}`).not.toHaveText(t0, { timeout: 3000 });
  await expect(c.act("seetree"), "SEE THE TREE").toHaveCount(1);
  await expect(c.act("plant"), "instead of PLANT ONE").toHaveCount(0);
  await c.act("seetree").click();
  expect(await page.evaluate(() => window.Game.currentScreen() === "farm" && window.__farm.selected === 0), "the farm with that tree picked").toBe(true);
});

test("grown: CHOP IT DOWN takes the order and opens the forest on that very tree", async ({ page }) => {
  const c = await open(page);
  await plantPine(page, 1e9);
  expect(await c.text(), "ready to chop down").toMatch(/Your pine tree is grown and ready to chop down/);
  await expect(c.act("fell")).toHaveCount(1);
  expect(await c.text()).toMatch(/CHOP IT DOWN/);
  expect(await c.text(), "which takes the order").toMatch(/Take the order/);
  await c.act("fell").click();
  await page.waitForTimeout(200);
  const w = await page.evaluate(() => ({ screen: window.Game.currentScreen(), active: window.__orders.board.state.active, plot: window.Game.harvestPlot, src: window.__harvest && window.__harvest.source }));
  expect(w.active, "the order is taken").toBe(c.id);
  expect(w.screen === "harvest" && w.plot === 0 && w.src && w.src.plot === 0 && w.src.wood === "pine", "the forest, on that tree").toBe(true);
});

test("the sawn blank: INTO THE SHED keeps it and the order; TURN IT NOW mounts it with the order on", async ({ page }) => {
  const c = await open(page);
  const blankId = await sawnBlank(page, c);
  const choice = page.locator(".blank-choice");
  await expect(choice).toContainText("Your pine blank is ready");
  await expect(choice, "the blank is for the order").toContainText(/for .*'s/);
  await expect(choice, "TURN IT NOW turns it for them").toContainText("On the lathe for");
  await expect(choice, "INTO THE SHED is the other choice").toContainText("INTO THE SHED");
  await page.click('.blank-choice [data-act="toshed"]');
  let w = await page.evaluate(() => ({ screen: window.Game.currentScreen(), blanks: window.__farm.state.inventory.count("blank"), active: window.__orders.board.state.active, card: !!document.querySelector(".blank-choice") }));
  expect(w, "INTO THE SHED: back to the farm, the blank in the shed, the order still taken").toEqual({ screen: "farm", blanks: 1, active: c.id, card: false });
  await page.evaluate((id) => {   // back to the forest (it only opens on a grown tree), and the same choice again
    window.__farm.farm.state.plots[0] = { wood: "pine", plantedAt: 0, skipped: 0 };
    window.Game.harvestPlot = 0; window.Game.showScreen("harvest");
    window.Lathe.harvestHost.offerBlank(window.__farm.state.inventory.get(id));
  }, blankId);
  await page.click('.blank-choice [data-act="turnnow"]');
  await page.evaluate(() => window.__lathe.advance(0.2));
  w = await page.evaluate(() => ({ screen: window.Game.currentScreen(), stock: window.__lathe.stock, order: window.__lathe.order && window.__lathe.order.id }));
  expect(w.screen, "TURN IT NOW goes to the lathe").toBe("lathe");
  expect(w.stock, "with that blank").toMatchObject({ kind: "blank", id: blankId });
  expect(w.order, "and the order on it").toBe(c.id);
});

test("with a blank in the shed the card offers TAKE IT and none of the farm talk", async ({ page }) => {
  const c = await open(page);
  await sawnBlank(page, c);
  await page.click('.blank-choice [data-act="toshed"]');
  await page.evaluate(() => { window.__orders.board.release(); window.__lathe.syncOrder(); window.Game.showScreen("orders"); });
  await c.render();
  expect(await c.text()).toMatch(/In the shed: 1 pine blank/);
  await expect(c.act("take")).toHaveCount(1);
  for (const a of ["fell", "plant", "seetree"]) await expect(c.act(a), `no ${a}`).toHaveCount(0);
});

test("DELIVER shows only for a piece the customer would take, and lists only that one", async ({ page }) => {
  const c = await open(page);
  const made = await twoPieces(page, c.id);
  expect(made, "the round blank would be turned down, the piece made to the order taken").toEqual({ bad: false, good: true });
  await expect(c.act("deliver")).toHaveCount(1);
  expect(await c.text(), "the card counts only the piece that fits").toMatch(/1 turned piece that fits/);
  expect(await c.text()).toMatch(/A turned piece in the shed fits/);
  await c.act("deliver").click();
  await expect(page.locator("#gradeOverlay [data-piece]"), "the DELIVER list offers only the one that fits").toHaveCount(1);
  await expect(page.locator("#gradeOverlay .g-pick.no")).toHaveCount(0);
});

test("a piece that isn't close enough is named as such, with no DELIVER", async ({ page }) => {
  const c = await open(page);
  await page.evaluate((id) => {
    const f = window.__farm, b = window.__orders.board, C = window.Game.Commissions, St = window.Game.State, n = C.targetProfile(b.get(id)).length;
    const base = new Float32Array(n).fill(window.__lathe.work.baseRadius[0]);
    f.state.inventory.add("piece", { wood: "pine", from: "blank", shape: "Test", profile: St.pack(base), start: St.pack(base), order: null,
      coat: { coat: St.pack(new Float32Array(n), 3), color: St.pack(new Float32Array(n * 3), 3), gloss: St.pack(new Float32Array(n), 3) }, sheen: null, spec: null, match: null, removed: 0, rough: St.pack(new Float32Array(n).fill(0.1), 3) });
    window.__orders.ui.render(true);
  }, c.id);
  await expect(c.act("deliver"), "no DELIVER").toHaveCount(0);
  expect(await c.text()).toMatch(/isn't close enough for this one/);
});

test("YOUR PIECES lists every turned piece, delivers the one that fits, and opens from the farm's shed", async ({ page }) => {
  const c = await open(page);
  await twoPieces(page, c.id);
  const foot = page.locator("#boardFoot");
  await expect(foot).toContainText("YOUR PIECES");
  await expect(foot, "how many pieces are in the shed").toContainText("2 in the shed");
  await page.click('#boardFoot [data-act="pieces"]');
  const ov = page.locator("#gradeOverlay");
  await expect(ov).toContainText("Your pieces");
  await expect(ov.locator(".p-item"), "every turned piece").toHaveCount(2);
  await expect(ov.locator(".p-item .o-shape"), "each drawn as it came off the lathe").toHaveCount(2);
  for (const s of ["Turned for", "would pay", "No order on the board would take it right now"]) await expect(ov).toContainText(s);
  await expect(ov.locator(".p-give"), "DELIVER only on the piece an order would take").toHaveCount(1);
  expect(await ov.textContent(), "no em dashes").not.toMatch(NO_DASH);
  const coinsBefore = await page.evaluate(() => window.__farm.state.wallet.balance("coins"));
  await page.click("#gradeOverlay .p-give");
  const w = await page.evaluate(() => ({ coins: window.__farm.state.wallet.balance("coins"), pieces: window.__farm.state.inventory.count("piece"), title: document.getElementById("gradeTitle") && document.getElementById("gradeTitle").textContent }));
  expect(w.title, "DELIVER from the list hands it over").toBe("Delivered!");
  expect(w.coins, "paid").toBeGreaterThan(coinsBefore);
  expect(w.pieces, "one piece left").toBe(1);
  await page.evaluate(() => { const o = document.getElementById("gradeOverlay"); o.hidden = true; o.innerHTML = ""; window.Game.showScreen("farm"); window.__farm.tick(); });
  const shed = page.locator('#shed [data-act="pieces"]');
  await expect(shed, "on the farm, the shed's pieces are a button").toHaveCount(1);
  await expect(shed).toContainText(/Pieces 1/);
  await shed.click();
  await expect(ov.locator(".p-item"), "which opens the same list").toHaveCount(1);
  await page.click('#gradeOverlay [data-act="closepieces"]');
  await expect(ov, "CLOSE closes it").toBeHidden();
});

test("short of coins, PLANT ONE is greyed and says why; with every plot taken, it says so", async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const w = window.__farm.state.wallet; w.spend("coins", w.balance("coins")); w.earn("coins", 3); window.__farm.persist(); window.__orders.ui.render(true); });
  const anyId = await page.locator(".order[data-order]:not(.locked)").first().getAttribute("data-order");
  const any = page.locator(`.order[data-order="${anyId}"]`), wood = await any.getAttribute("data-wood");
  const price = await page.evaluate((w) => window.__farm.farm.plantPrice(w), wood);
  await expect(any.locator('[data-act="plant"].short'), "short of coins, PLANT ONE is greyed").toHaveCount(1);
  await any.locator('[data-act="plant"]').click();
  expect(await page.evaluate(() => window.Game.currentScreen() === "farm" && !window.__farm.farm.plotAt(0)), "a tap goes to the farm, where an ad can plant one").toBe(true);
  await expect(page.locator("#otoast"), "and says why").toContainText(`seed costs ${price} coins. You have 3`);
  await page.evaluate((mine) => {   // every plot growing some other wood
    const f = window.__farm, other = ["pine", "oak", "walnut"].find((x) => x !== mine);
    f.farm.state.plots = f.farm.state.plots.map(() => ({ wood: other, plantedAt: Date.now(), skipped: 0 }));
    f.state.wallet.earn("coins", 500); f.persist(); window.Game.showScreen("orders"); window.__orders.ui.render(true);
  }, wood);
  await any.locator('[data-act="plant"]').click();
  expect(await page.evaluate(() => window.Game.currentScreen()), "goes to the farm").toBe("farm");
  await expect(page.locator("#otoast"), "every plot taken: it says so").toContainText("Every plot is taken");
});
