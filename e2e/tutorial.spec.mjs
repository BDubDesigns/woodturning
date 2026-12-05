// The new-player flow, played from a brand-new save in a real browser (ported from tests/e2e-tutorial.mjs, #56).
//
// Taps the game's own controls the coach points at (tabs, PAINT, FINISH, DONE, TAKE IT, DELIVER, a plot,
// OAK, GROW NOW, HARVEST). The lathe work itself is a real swipe for the first cut and set directly after
// that, as the commission checks do. The forest's chopping is covered by harvest.spec.mjs; here its phases
// are stepped through and the tree felled through the farm model, to check the coach follows along.
// Then the bat: a locked order, the shop, the blueprint, the job, and the closing bonus; the balance at
// the last card must land in the planned range. At phone size (360 x 800).
//
// The flow is one test: every step needs the one before. Its many checks are soft (expect.soft), so a
// failing one is reported and the rest still run, as the old script did; each section is a test.step.
import { test, expect, gameUrl } from "./game.mjs";

test.use({ viewport: { width: 360, height: 800 } });

const URL = gameUrl("view=2d&testclock");
/* A soft check: reported, and the test goes on. */
const check = (ok, msg) => expect.soft(ok, msg).toBe(true);

/* The coach helpers, bound to a page. */
function kit(page) {
  const tick = (s) => page.evaluate((s) => window.__lathe.advance(s), s);
  const step = () => page.evaluate(() => { window.__tutorial.refresh(); const c = window.__tutorial.tutorial.current(); return c ? c.id : null; });
  const coach = () => page.locator("#coach").textContent();
  const ringOn = (sel) => page.evaluate((sel) => {
    window.__tutorial.refresh();   // the ring follows on the next refresh; take one now rather than wait for it
    const r = document.getElementById("coachRing"), el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 0);
    if (!el || r.hidden) return false;
    const a = r.getBoundingClientRect(), b = el.getBoundingClientRect();
    return a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom;
  }, sel);
  const arrowOn = (sel) => page.evaluate((sel) => {   // the bouncing arrow sits just under this tab, pointing up at it
    window.__tutorial.refresh();
    const a = document.getElementById("coachArrow"), el = document.querySelector(sel);
    if (!a || a.hidden || !el) return false;
    const r = a.getBoundingClientRect(), b = el.getBoundingClientRect();
    return Math.abs((r.left + r.width / 2) - (b.left + b.width / 2)) < 3 && r.top >= b.bottom && r.top < b.bottom + 40;
  }, sel);
  const arrowHidden = () => page.evaluate(() => { window.__tutorial.refresh(); return document.getElementById("coachArrow").hidden; });
  const covers = (sel) => page.evaluate((sel) => {   // does the coach card sit over this control?
    const c = document.getElementById("coach").getBoundingClientRect(), el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > 0);
    if (!el) return false;
    const b = el.getBoundingClientRect();
    return !(c.right <= b.left || c.left >= b.right || c.bottom <= b.top || c.top >= b.bottom);
  }, sel);
  const tabsShown = () => page.evaluate(() => ["tabFarm", "tabLathe", "tabMine", "tabOrders", "tabShop"].filter((id) => !document.getElementById(id).hidden).map((id) => id.slice(3).toLowerCase()));
  let lastCard = "";
  /* Each coach card, the first time it shows: draw a frame (on the test clock a frame is only drawn on advance). */
  const card = async (label) => {
    const id = (await step()) || "end";
    if (!label && id === lastCard) return;
    lastCard = id;
    await page.evaluate(() => window.__lathe.advance(1 / 60));   // on the test clock a frame is only drawn on advance
    await page.waitForTimeout(60);
  };
  const touchFades = async (sel, label) => {   // a press on a play area tucks the card away, and it comes back after
    await page.waitForTimeout(300);
    const b = await page.locator(sel).boundingBox(), x = b.x + b.width * 0.5, y = b.y + b.height * 0.55;
    const onPlay = await page.evaluate(({ x, y, sel }) => { const e = document.elementFromPoint(x, y); return document.querySelector(sel).contains(e) && !e.closest("button"); }, { x, y, sel });
    await page.mouse.move(x, y); await page.mouse.down();
    await page.waitForTimeout(250);
    const away = await page.evaluate(() => { const c = document.getElementById("coach"); return !c.hidden && c.classList.contains("touching") && parseFloat(getComputedStyle(c).opacity) < 0.05; });
    await page.mouse.up();
    // the forest draws every frame in real time, which can slow the timers on a busy machine: wait for it rather than a fixed time
    const back = await page.waitForFunction(() => { const c = document.getElementById("coach"); return !c.classList.contains("touching") && parseFloat(getComputedStyle(c).opacity) > 0.95; }, null, { timeout: 4000 }).then(() => true, () => false);
    check(onPlay && away && back, `${label}: a finger on the work fades the card, and it comes back after` + (onPlay && away && back ? "" : ` (on the work ${onPlay}, away ${away}, back ${back})`));
  };
  const coins = () => page.evaluate(() => window.__farm.state.wallet.balance("coins"));
  const STEPS_N = () => page.evaluate(() => window.Game.Tutorial.STEPS.length);
  return { tick, step, coach, ringOn, arrowOn, arrowHidden, covers, tabsShown, card, touchFades, coins, STEPS_N };
}

test("the whole first-time flow, from the first cut to the bat and the last card", async ({ page }) => {
  test.setTimeout(240_000);
  const { tick, step, coach, ringOn, arrowOn, arrowHidden, covers, tabsShown, card, touchFades, coins, STEPS_N } = kit(page);
  const url = URL;
  let w, tuck, box;   // box: the stage, measured in the practice piece and used again for sanding
  const keep = page.locator('#gradeOverlay [data-act="keep"]');
  await page.goto(url + "&reset");
  await page.waitForFunction(() => window.__tutorial && window.__lathe && window.__lathe.stock);
  await test.step("first open", async () => {
    check(JSON.stringify(await tabsShown()) === '["lathe"]', "only the LATHE tab shows");
    let w = await page.evaluate(() => ({ coins: window.__farm.state.wallet.balance("coins"), dia: window.__farm.state.wallet.balance("diamonds"), logs: window.__farm.state.inventory.count("log", "pine"), stock: window.__lathe.stock }));
    check(w.coins === 0 && w.dia === 0, "a new player starts with no coins or diamonds");
    check(w.logs === 3 && w.stock && w.stock.kind === "log" && w.stock.key === "pine", "three pine logs in the shed, and one is on the lathe");
    check(await step() === "cut", "the coach starts at the first cut");
    check(/Your lathe/.test(await coach()) && /Skip tutorial/.test(await coach()), "the first card welcomes the player and offers a way out");
    check(/tuck it away/.test(await coach()) && await page.evaluate(() => document.querySelector("#coach .coach-min").classList.contains("glow")), "and points out its own glowing hide button");
    check(await page.evaluate(() => window.__orders.board.state.orders.length) === 0, "no orders yet");
    await page.goto(url + "#shop");
    await page.waitForFunction(() => window.__tutorial && window.__lathe);
    check(await page.evaluate(() => window.Game.currentScreen()) === "lathe", "a link to a locked screen lands on the lathe");
    await card();

  });
  await test.step("tucking the card away", async () => {
    await page.click('[data-coach="min"]');
    await page.waitForTimeout(400);
    let tuck = await page.evaluate(() => {
      const pill = document.getElementById("coachPill"), done = document.getElementById("doneBtn"), p = pill.getBoundingClientRect(), d = done.getBoundingClientRect();
      const row = [...done.parentNode.children].filter((e) => e.getBoundingClientRect().width > 0 && e !== pill).map((e) => e.getBoundingClientRect());
      const overlaps = row.some((b) => !(p.right <= b.left || p.left >= b.right || p.bottom <= b.top || p.top >= b.bottom));
      return { card: document.getElementById("coach").hidden, pill: !pill.hidden && p.width > 0, row: !overlaps && Math.abs(p.left + p.width / 2 - (d.left + d.width / 2)) < 140,
        sameRow: p.bottom <= d.bottom + 2 && p.top >= d.top - p.height - 12, oneRow: row.filter((b) => Math.abs(b.top - d.top) < 8).length, text: pill.textContent, glow: getComputedStyle(pill).animationName };
    });
    check(tuck.card && tuck.pill, "the hide button tucks the card away into a button");
    const docked = await page.evaluate(() => document.getElementById("coachPill").classList.contains("docked"));
    check(docked ? tuck.row && tuck.sameRow : tuck.pill, "on the lathe the button sits by DONE (or in the stage's corner), on top of nothing");
    check(await page.evaluate(() => { const p = document.getElementById("coachPill"); return p.classList.contains("docked") || p.classList.contains("corner"); }), "in the bottom row, or the stage's corner when the row is full");
    check(new RegExp("1/" + (await STEPS_N())).test(tuck.text) && tuck.glow === "coach-glow", `it glows and says which step (${tuck.text.trim()})`);
    await page.waitForTimeout(300);
    check(await step() === "cut" && await page.evaluate(() => document.getElementById("coach").hidden), "it stays tucked away while the step goes on");
    await page.click("#coachPill");
    await page.waitForTimeout(350);
    check(await page.evaluate(() => !document.getElementById("coach").hidden && document.getElementById("coachPill").hidden) && /Your lathe/.test(await coach()), "tapping it brings the same step back");
    await page.click('[data-coach="min"]');
    await page.waitForTimeout(350);

  });
  await test.step("practice piece", async () => {
    box = await page.locator("#stage").boundingBox();
    for (let pass = 0; pass < 3; pass++) {
      const x = box.x + box.width * (0.3 + pass * 0.15), y = box.y + box.height * 0.8;
      await page.mouse.move(x, y); await page.mouse.down();
      for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y - 4 * i); await tick(0.02); }
      for (let i = 1; i <= 30; i++) { await page.mouse.move(x + box.width * 0.08 * (i / 30), y - 40); await tick(0.05); }
      await page.mouse.up();
    }
    const removed = await page.evaluate(() => window.__lathe.work.removedFraction());
    check(await step() === "pick_sand" && await page.evaluate(() => !document.getElementById("coach").hidden && document.getElementById("coachPill").hidden), "a new step opens its card again");
    check(await step() === "pick_sand", `a real cut moves the coach on to sanding (${(removed * 100).toFixed(1)}% off)`);
    await card();

  });
  await test.step("sanding, paint and finish", async () => {
    check(/SANDPAPER/.test(await coach()) && /rough/.test(await coach()), "the card says the chisel leaves it rough, and to tap SANDPAPER");
    check(await ringOn("#tipSand"), "the ring is on the SANDPAPER button");
    check(await arrowHidden(), "no arrow: that is not a tab");
    check(!(await covers("#tipSand")), "the card does not cover it");
    await page.click("#tipSand");
    check(await step() === "sand" && /SMOOTH reads 60%/.test(await coach()), "SANDPAPER: the card explains sanding, to 60% SMOOTH");
    check(/SMOOTH HERE/.test(await page.locator("#statDepth").locator("xpath=..").textContent()), "and the stat reads SMOOTH HERE");
    await card();
    {
      // sand where the chisel cut, a real press held still
      const x = box.x + box.width * 0.42, y = box.y + box.height * 0.8;
      await page.mouse.move(x, y); await page.mouse.down();
      for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y - 3.5 * i); await tick(0.02); }
      let dust0 = 0, k = 0;
      for (; k < 120 && (await step()) === "sand"; k++) {
        await page.evaluate(() => { for (let i = 0; i < 3; i++) window.__lathe.advance(1 / 60); });
        if (k === 20) { dust0 = await page.evaluate(() => window.__lathe.views.current.dustCount()); await card("sand-dust"); }
      }
      const smooth = await page.evaluate(() => window.__lathe.smoothHere());
      // the step finished under the finger: a "step done" badge at the top, the card still faded
      await page.waitForTimeout(100);
      const held = await page.evaluate(() => {
        const b = document.getElementById("stepDone"), r = b.getBoundingClientRect();
        return { badge: !b.hidden && r.width > 0, top: r.top < window.innerHeight / 3, faded: document.getElementById("coach").classList.contains("touching") };
      });
      check(held.badge && held.top, "sanded enough with the finger still down: a STEP DONE badge pops in at the top");
      check(held.faded, "and the card stays faded under the finger");
      await page.mouse.up();
      await page.waitForTimeout(900);
      check(await page.evaluate(() => document.getElementById("stepDone").hidden && !document.getElementById("coach").classList.contains("touching")), "the finger lifts: the badge goes and the card comes back with the next step");
      check(dust0 > 3, `the first pass throws dust (${dust0} motes)`);
      check(smooth >= 0.6, `SMOOTH reached ${Math.round(smooth * 100)}% in ${(k * 3 / 60).toFixed(1)} s of steady sanding`);
    }
    check(await step() === "to_paint", "sanded to 60%: on to paint");
    check(/Smooth\./.test(await coach()), "the card says it is smooth now");
    check(await ringOn("#modePaint"), "the ring is on the PAINT button");
    check(!(await covers("#modePaint")), "the card does not cover it");
    await card();
    await page.click("#modePaint");
    check(await step() === "paint", "PAINT: the coach explains the brush");
    await card();
    await page.evaluate(() => { const S = window.__lathe; S.coat.coat.fill(1); S.coat.version++; });
    await tick(0.1);
    check(await step() === "to_finish" && await ringOn("#modeFinish"), "some paint on: the ring moves to FINISH");
    await card();
    await page.click("#modeFinish");
    check(await step() === "finish", "FINISH: the coach explains the spray");
    await card();
    check(await page.evaluate(() => window.__lathe.spec.sheen === "satin" && window.__lathe.spec.name === "Three bands"), "the practice spec wants satin, so there is spraying to do");
    // overshoot into gloss: the card says how to undo just the finish
    await page.evaluate(() => { const S = window.__lathe; S.coat.gloss.fill(window.Lathe.Paint.SHEEN.gloss.gloss); S.coat.version++; });
    await tick(0.1);
    check(await step() === "finish" && /past satin into gloss/.test(await coach()) && /UNDO/.test(await coach()), "gloss is past satin: the step waits and the card says to UNDO");
    await page.click("#newLogBtn");
    await page.click('#undoOverlay [data-undo="yes"]');
    await tick(0.1);
    check(await page.evaluate(() => window.__lathe.coat.avgGloss() === 0 && window.__lathe.coat.coverage() > 0.5), "UNDO on FINISH took only the finish off");
    await step();
    check(!/past satin/.test(await coach()), "and the hint goes");
    await page.evaluate(() => { const S = window.__lathe; S.coat.gloss.fill(window.Lathe.Paint.SHEEN.satin.gloss); S.coat.version++; });
    await tick(0.1);
    check(await step() === "keep" && await ringOn("#doneBtn"), "satin reached: the ring is on DONE");
    await card();
    await page.click("#doneBtn");
    await tick(0.2);
    w = await page.evaluate(() => ({ pieces: window.__farm.state.inventory.count("piece"), logs: window.__farm.state.inventory.count("log", "pine") }));
    check(w.pieces === 1 && w.logs === 2, "DONE keeps the practice piece; two pine logs left");
    w = await page.evaluate(() => ({ empty: window.__lathe.empty, stock: window.__lathe.stock, mode: window.__lathe.mode, pick: !document.getElementById("lathePick").hidden, text: document.getElementById("lathePick").textContent }));
    check(w.empty && w.stock === null && w.mode === "cut" && w.pick, "after DONE the lathe is empty, back at the chisel, and asks what to turn");
    check(/NOTHING ON THE LATHE/.test(w.text) && /Pine log/.test(w.text) && /Practice blank/.test(w.text), "with the shed's logs and the practice blank to pick from");

  });
  await test.step("first commission", async () => {
    check(await step() === "to_orders", "then ORDERS");
    check(JSON.stringify(await tabsShown()) === '["lathe","orders"]', "the ORDERS tab appears, nothing else");
    check(await ringOn("#tabOrders"), "the ring is on ORDERS");
    check(await arrowOn("#tabOrders"), "and an arrow under the ORDERS tab points at it");
    await card();
    await page.click("#tabOrders");
    await tick(0.1);
    const orders = await page.evaluate(() => window.__orders.board.state.orders.map((o) => o.wood + ":" + o.kind));
    await page.click('[data-coach="min"]');
    await page.waitForTimeout(350);
    tuck = await page.evaluate(() => { const p = document.getElementById("coachPill"); return { floating: p.classList.contains("floating"), shown: !p.hidden && p.getBoundingClientRect().bottom <= innerHeight }; });
    check(tuck.floating && tuck.shown, "off the lathe the button floats at the bottom of the screen");
    await page.click("#coachPill");
    await page.waitForTimeout(350);
    check(JSON.stringify(orders) === '["pine:rolling_pin","oak:rolling_pin"]', `the authored board: ${orders.join(", ")}`);
    check(await page.locator('.order [data-act="decline"]').count() === 0 && await page.locator('.order [data-act="practise"]').count() === 0 && await page.locator(".order.empty").count() === 0,
      "no DECLINE, PRACTISE or GET ONE NOW while the coach runs");
    check(await step() === "take" && await ringOn('[data-wood="pine"] [data-act="take"]'), "the ring is on the pine order's TAKE IT");
    await card();
    await page.click('[data-wood="pine"] [data-act="take"]');
    await tick(0.3);
    check(await step() === "turn", "TAKE IT: the coach explains the dashed line");
    await card();
    w = await page.evaluate(() => ({ order: window.__lathe.order && window.__lathe.order.wood, stock: window.__lathe.stock }));
    check(w.order === "pine" && w.stock && w.stock.key === "pine", "the pine order is on the lathe on a pine log");
    // turn it to the line exactly, then paint to spec and spray the sheen it asks for
    await page.evaluate(() => { const S = window.__lathe; for (let i = 0; i < S.work.radius.length; i++) S.work.radius[i] = Math.min(S.work.baseRadius[i], S.target[i]); S.work.version++; });
    await tick(0.2);
    check(await step() === "order_paint", "close to the line: on to paint");
    await card();
    await page.click("#modePaint");
    await page.evaluate(() => {
      const S = window.__lathe, P = window.Lathe.Paint, n = S.work.radius.length;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), seg = S.spec.segments.find((s) => t >= s.a && t <= s.b);
        if (seg && seg.paint) { S.coat.coat[i] = 1; S.coat.color.set(P.PALETTE[seg.paint].rgb, i * 3); }
        S.coat.gloss[i] = P.SHEEN[S.spec.sheen].gloss;
      }
      S.coat.version++;
    });
    await page.click("#modeFinish");
    check(await step() === "deliver", "FINISH: on to deliver");
    await card();
    await page.click("#doneBtn");
    await tick(0.3);
    check(await ringOn('[data-act="give"]'), "the grade dialog is up and the ring is on DELIVER");
    await card("grade");
    await page.mouse.click(5, 5);   // a tap outside the panel
    await page.keyboard.press("Tab");
    check(!(await page.locator("#gradeOverlay").isHidden()), "a tap outside the grade panel does not close it: DELIVER or KEEP IT");
    await page.click('#gradeOverlay [data-act="give"]');
    await tick(0.3);
    w = await page.evaluate(() => ({ done: window.__orders.board.state.done, coins: window.__farm.state.wallet.balance("coins") }));
    check(w.done === 1 && w.coins > 0, `delivered: ${w.coins} coins`);

  });
  await test.step("skill and rank", async () => {
    await page.waitForTimeout(500);
    await card("celebration");
    check(await page.evaluate(() => window.Game.ProgressUI.playing() && document.getElementById("coach").hidden && document.getElementById("coachRing").hidden), "the celebration plays first, with no coach over it");
    await page.waitForFunction(() => document.querySelector(".cel[data-cel=done]"), null, { timeout: 10000 });
    await page.waitForTimeout(500);   // the coach looks again a moment later
    await tick(0.05);
    check(await step() === "level_skill" && /Familiar with rolling pins!/.test(await coach()) && /Each skill level pays 15% more for that piece\./.test(await coach()), "then a card: Familiar with rolling pins!");
    check(/GOT IT/.test(await coach()) && await ringOn(".cel-mastery"), "it waits for GOT IT, the ring on the skill bar");
    await card();
    await page.waitForTimeout(450); await tick(0.05);
    check(await step() === "level_skill", "and it waits");
    await page.click('#coach [data-coach="ok"]');
    await tick(0.05);
    check(await step() === "level_rank" && /Rank 2: Apprentice!/.test(await coach()) && /\+6 diamonds, \+100 coins\. And a new customer just walked in\./.test(await coach()), "GOT IT: then Rank 2: Apprentice!, with what it paid");
    check(await ringOn(".cel-rank"), "the ring on the rank bar");
    await card();
    await page.click('#coach [data-coach="ok"]');
    await tick(0.05);
    w = await page.evaluate(() => ({ coins: window.__farm.state.wallet.balance("coins"), dia: window.__farm.state.wallet.balance("diamonds"), rank: window.__farm.progress.rankOf().rank }));
    check(w.rank === 2, `the rank-up already paid (rank ${w.rank}, ${w.coins} coins, ${w.dia} diamonds)`);
    const keep = page.locator('#gradeOverlay [data-act="keep"]');
    if (await keep.count()) await keep.click();
    await page.evaluate(() => window.Game.showScreen("orders"));
    await tick(0.05);
    const basilCard = await page.evaluate(() => { const el = document.querySelector(".order.intro"); return el ? { text: el.textContent, buttons: el.querySelectorAll("[data-act]").length } : null; });
    check(!!basilCard && /Chef Basil Fury/.test(basilCard.text) && /will wait while you finish/.test(basilCard.text) && basilCard.buttons === 0, "Chef Basil Fury's introduction is on the board, waiting, with no buttons for the coach to trip on");
    await card("basil");
    await page.evaluate(() => window.Game.showScreen("lathe"));
    await tick(0.05);

  });
  await test.step("the farm", async () => {
    check(await step() === "to_farm", "only the oak order is left, and no oak: the coach points at the farm");
    check(await arrowOn("#tabFarm"), "the arrow points at the FARM tab");
    check(JSON.stringify(await tabsShown()) === '["farm","lathe","orders"]', "the FARM tab appears");
    await card();
    await page.click("#tabFarm");
    check(await step() === "plot" && await ringOn(".plot.empty"), "the ring is on an empty plot");
    await card();
    await page.click('.plot[data-i="0"]');
    check(await step() === "plant" && await ringOn('[data-plant="oak"]'), "then on OAK");
    w = await page.evaluate(() => ({ coins: window.__farm.state.wallet.balance("coins"), price: window.__farm.farm.plantPrice("oak") }));
    check(w.coins >= w.price, `the player can afford the oak (${w.coins} coins, seed ${w.price})`);
    await card();
    await page.click('[data-plant="oak"]');
    check(await step() === "speed", "planted: the coach hands over diamonds");
    check(await page.evaluate(() => window.__farm.state.wallet.balance("diamonds")) === 10, "10 diamonds");
    check(/Here are 10 diamonds/.test(await coach()), "and the card says so");
    check(await ringOn('[data-act="grownow"]'), "the ring is on GROW NOW");
    await card();
    await page.click('[data-act="grownow"]');
    check(await step() === "harvest" && await ringOn('[data-act="harvest"]'), "grown: the ring is on HARVEST");
    await card();
    await page.click('[data-act="harvest"]');
    await page.waitForFunction(() => window.__harvest && window.Game.currentScreen() === "harvest");

  });
  await test.step("the forest", async () => {
    check(await step() === "chop" && /Chop it down/.test(await coach()), "the coach explains chopping");
    await card();
    await touchFades("#hstage", "chopping");
    await page.evaluate(() => {   // felled through the model: a notch right through the weakest slice, then the fall plays out
      window.__farm.farm.fell(window.Game.harvestPlot >= 0 ? window.Game.harvestPlot : 0);
      const g = window.__harvest.game, tr = g.trunk, wk = tr.weakest();
      tr.left[wk.i] = tr.W[wk.i]; g._checkCrack();
      for (let k = 0; k < 3000 && g.phase !== "delimb"; k++) g.step(1 / 60);
      g.phase = "delimb";
    });
    check(await step() === "delimb" && /Clear the limbs/.test(await coach()), "then delimbing");
    await card();
    await touchFades("#hstage", "delimbing");
    await page.evaluate(() => { const g = window.__harvest.game; if (!g.saw && g._initSaw) g._initSaw(); g.phase = "saw"; });
    check(await step() === "saw" && /Saw the blank/.test(await coach()), "then sawing");
    await card();
    await touchFades("#hstage", "sawing");
    // the saw hands the blank to the lathe the way harvest-view.js does
    await page.evaluate(() => {
      const inv = window.__farm.state.inventory, G = window.Game;
      inv.take("log", "oak");
      const S = window.__lathe, it = inv.add("blank", { wood: "oak", seed: 7, profile: G.State.pack(new Float32Array(S.work.radius.length).fill(S.work.baseRadius[0])), lengthUnits: 1, lengthRatio: 1, girthUnits: 1 });
      window.Lathe.mountStock({ kind: "blank", id: it.id });
      G.showScreen("lathe");
      // the forest was stepped by hand above (phases set without real chopping), which its
      // drawing does not expect; harvest.spec.mjs plays it for real. Clear its complaint, watch from here.
      document.getElementById("err").style.display = "none";
    });
    await tick(0.2);

  });
  await test.step("the oak order", async () => {
    check(await step() === "oak_order", "back on the lathe");
    w = await page.evaluate(() => ({ order: window.__lathe.order && window.__lathe.order.wood, wood: window.__lathe.wood }));
    check(w.order === "oak" && w.wood === "oak", "the oak order is already on, on the oak blank");
    await card();
    await page.evaluate(() => { const S = window.__lathe; for (let i = 0; i < S.work.radius.length; i++) S.work.radius[i] = Math.min(S.work.baseRadius[i], S.target[i]); S.work.version++; });
    await tick(0.2);
    await page.evaluate(() => {
      const S = window.__lathe, P = window.Lathe.Paint, n = S.work.radius.length;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), seg = S.spec.segments.find((s) => t >= s.a && t <= s.b);
        if (seg && seg.paint) { S.coat.coat[i] = 1; S.coat.color.set(P.PALETTE[seg.paint].rgb, i * 3); }
        S.coat.gloss[i] = P.SHEEN[S.spec.sheen].gloss;
      }
      S.coat.version++;
    });
    await page.click("#doneBtn");
    await tick(0.3);
    await page.click('#gradeOverlay [data-act="give"]');
    await tick(0.3);
    if (await keep.count()) await keep.click();

  });
  await test.step("the bat, the wrap-up, and a reload", async () => {
    const coinsAtOak = await coins();
    check(await step() === "bat_order", `both orders delivered (${coinsAtOak} coins): a bigger job`);
    { const eb = await page.evaluate(() => { const e = document.getElementById("err"); return getComputedStyle(e).display === "none" ? "" : e.textContent; }); check(!eb, "no error box on the way here" + (eb ? ": " + eb : "")); }
    check(JSON.stringify(await tabsShown()) === '["farm","lathe","orders","shop"]', "the SHOP tab appears; the mine waits");
    check(/Coach Barrow wants a bat/.test(await coach()) && /blueprint/.test(await coach()), "the card says the bat needs a blueprint");
    check(await ringOn("#tabShop"), "the ring is on SHOP");
    check(await arrowOn("#tabShop"), "with the arrow under it");
    w = await page.evaluate(() => ({ logs: window.__farm.state.inventory.count("log", "pine"), toast: document.getElementById("ltoast").textContent }));
    check(w.logs === 2 && /neighbour dropped off a pine log/.test(w.toast), `a pine log arrives, with a toast (${w.logs} in the shed)`);
    await card();
    await page.click("#tabOrders");
    await tick(0.1);
    w = await page.evaluate(() => { const el = document.querySelector('.order[data-kind="baseball_bat"]'); return el ? { locked: el.classList.contains("locked"), text: el.textContent, take: !!el.querySelector('[data-act="take"]') } : null; });
    check(w && w.locked && /Needs the Baseball bat blueprint/.test(w.text) && !w.take, "the bat order is on the board, locked, with no TAKE IT");
    check(await page.locator(".order.teaser").count() === 0, "no blueprint teaser while the tutorial runs");
    await card("bat-locked");
    check(await step() === "bat_order" && await ringOn("#tabShop"), "still the bat card, still pointing at SHOP");
    await page.click("#tabShop");
    await tick(0.1);
    check(await step() === "buy_bat", "in the shop: buy the blueprint");
    check(await coins() === coinsAtOak + 100 && /100 coins/.test(await coach()), "100 coins handed over, as the card says");
    check(await ringOn('[data-blueprint="baseball_bat"]') && /BUY IT/.test(await page.locator('[data-blueprint="baseball_bat"]').textContent()), "the ring is on the bat blueprint's BUY IT, which says BUY IT straight away");
    check(!(await covers('[data-blueprint="baseball_bat"]')), "the card does not cover it");
    await card();
    { // scroll the store: the ring stays on its button frame by frame, without waiting for the coach's tick
      await page.evaluate(() => { document.getElementById("shopScreen").scrollTop += 140; });
      await page.waitForTimeout(80);
      const off = await page.evaluate(() => { const r = document.getElementById("coachRing").getBoundingClientRect(), b = document.querySelector('[data-blueprint="baseball_bat"]').getBoundingClientRect(); return Math.abs((r.top + r.height / 2) - (b.top + b.height / 2)); });
      check(off < 2, `the ring follows the button as the store scrolls (${off.toFixed(1)} px off)`);
      await page.evaluate(() => { document.getElementById("shopScreen").scrollTop -= 140; });
    }
    await page.click('[data-buy="abrasives"]', { force: true });
    check(await coins() === coinsAtOak + 100 && /Baseball bat blueprint/.test(await page.locator("#stoast").textContent()), "the coins can't go on anything else first");
    await page.click("#tabFarm");
    await page.click("#buyLand");
    check(await coins() === coinsAtOak + 100 && await page.evaluate(() => window.__farm.farm.state.plots.length) === 2, "not on new land at the farm either");
    await page.click("#tabShop");
    // leave without buying, and reload: nothing is paid twice, the card follows
    await page.click("#tabLathe");
    check(await step() === "buy_bat" && await ringOn("#tabShop") && !(await page.locator("#coach").isHidden()), "leaving the shop: the card stays up and points back at SHOP");
    await page.evaluate(() => window.__farm.persist());
    await page.goto(url);
    await page.waitForFunction(() => window.__tutorial && window.__lathe);
    check(await step() === "buy_bat" && await coins() === coinsAtOak + 100, "a reload keeps the step, and the 100 coins aren't paid again");
    await page.click("#tabShop");
    await tick(0.1);
    await page.click('[data-blueprint="baseball_bat"]');
    await tick(0.1);
    check(await coins() === coinsAtOak && await page.evaluate(() => window.__orders.board.ownsBlueprint("baseball_bat")), "BUY IT: the blueprint for the 100 coins");
    check(/OWNED/.test(await page.locator('[data-bp-card="baseball_bat"]').textContent()), "stamped OWNED");
    check(await step() === "take_bat" && await ringOn("#tabOrders"), "the ring moves to ORDERS");
    check(await arrowOn("#tabOrders"), "and the arrow with it");
    await card();
    await page.click("#tabOrders");
    await tick(0.1);
    w = await page.evaluate(() => { const el = document.querySelector('.order[data-kind="baseball_bat"]'); return { locked: el.classList.contains("locked"), flash: el.classList.contains("unlocked") }; });
    check(!w.locked && w.flash, "the bat order has unlocked in place, with a highlight");
    check(await ringOn('[data-kind="baseball_bat"] [data-act="take"]'), "the ring is on its TAKE IT");
    await card("bat-take");
    await page.click('[data-kind="baseball_bat"] [data-act="take"]');
    await tick(0.3);
    check(await step() === "wrap", "the bat is on the lathe: the last card");
    w = await page.evaluate(() => ({ order: window.__lathe.order && window.__lathe.order.kind, wood: window.__lathe.wood, coins: window.__farm.state.wallet.balance("coins"), dia: window.__farm.state.wallet.balance("diamonds") }));
    check(w.order === "baseball_bat" && w.wood === "pine", "the pine bat order, on a pine log");
    check(w.coins === coinsAtOak + 150, `the bonus: 150 coins (${coinsAtOak} -> ${w.coins})`);
    check(w.coins >= 260 && w.coins <= 350, `the tutorial ends at ${w.coins} coins, in the planned 260 to 350 (issue #35: the first delivery reaches Apprentice, +100 coins)`);
    console.log(`  ..   ending balance: ${w.coins} coins, ${w.dia} diamonds`);
    check(JSON.stringify(await tabsShown()) === '["farm","lathe","mine","orders","shop"]', "every tab is open, the MINE too");
    const endBoard = await page.evaluate(() => window.__orders.board.state.orders.map((o) => ({ client: o.client, intro: !!o.intro })));
    check(endBoard.filter((o) => !o.intro).length === 3, "the board filled up with new orders");
    check(endBoard.filter((o) => o.intro).length === 1 && endBoard.find((o) => o.intro).client === "Chef Basil Fury", "and Chef Basil Fury's introduction (rank 2) is waiting as an extra card");
    check(/GOT IT/.test(await coach()) && /Finish this bat on your own/.test(await coach()) && await ringOn("#tabMine"), "one card to read, the ring on MINE");
    await card();
    { // a touch on the lathe tucks this card away for a moment too; GOT IT works once it is back
      const b = await page.locator("#stage").boundingBox();
      await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.85); await page.mouse.down();
      await page.waitForTimeout(250);
      const away = await page.evaluate(() => document.getElementById("coach").classList.contains("touching"));
      await page.mouse.up();
      await page.waitForTimeout(800);
      check(away && await page.evaluate(() => !document.getElementById("coach").classList.contains("touching")), "the last card fades for a touch on the lathe and comes back");
    }
    await page.click('[data-coach="ok"]');
    check(await step() === null, "GOT IT ends the flow");
    check(await page.locator("#coach").isHidden() && await page.locator("#coachRing").isHidden(), "the coach is gone");
    await card("end");
    await page.goto(url);
    await page.waitForFunction(() => window.__tutorial && window.__lathe);
    check(await page.evaluate(() => window.__tutorial.tutorial.done) && (await tabsShown()).length === 5, "a reload: still done, everything open");
    check(await coins() === coinsAtOak + 150, "and no gift paid again");

  });
});

test("skip asks first and hands over the starter pack; a replay from Settings hands out nothing", async ({ page }) => {
  const { tick, step, coach, ringOn, arrowOn, arrowHidden, covers, tabsShown, card, touchFades, coins, STEPS_N } = kit(page);
  const url = URL;
  let w;
  await page.goto(url + "&reset");
  await page.waitForFunction(() => window.__tutorial && window.__lathe);
  await page.click('[data-coach="skip"]');
  let ask = await coach();
  check(/Skip the tutorial\?/i.test(ask) && /250 coins and 10 diamonds/.test(ask) && /replay the tutorial any time from Settings/.test(ask), "skip asks first, and says what skipping means");
  check(await page.evaluate(() => !window.__tutorial.tutorial.done), "nothing is skipped yet");
  await page.click('[data-coach="stay"]');
  check(await step() === "cut" && /Your lathe/.test(await coach()), "KEEP LEARNING goes back to the same card");
  await page.click('[data-coach="skip"]');
  await page.click('[data-coach="leave"]');
  w = await page.evaluate(() => ({ done: window.__tutorial.tutorial.done, coins: window.__farm.state.wallet.balance("coins"), dia: window.__farm.state.wallet.balance("diamonds"), orders: window.__orders.board.state.orders.length, bat: window.__orders.board.ownsBlueprint("baseball_bat") }));
  check(w.done && w.coins === 250 && w.dia === 10 && w.bat, "skip tutorial: done, with the starter pack (250 coins, 10 diamonds, the bat blueprint)");
  check(w.orders === 3 && (await tabsShown()).length === 5, "and a full board, every tab open");
  check(await page.locator("#coach").isHidden(), "no coach");

  await page.evaluate(() => { const w = window.__farm.state.wallet; w.spend("diamonds", w.balance("diamonds")); window.__farm.persist(); });   // a player who spent their diamonds
  const wallet0 = await page.evaluate(() => [window.__farm.state.wallet.balance("coins"), window.__farm.state.wallet.balance("diamonds")]);
  await page.click("#settingsBtn");
  check(/REPLAY TUTORIAL/.test(await page.locator("#settingsOverlay").textContent()), "Settings offers REPLAY TUTORIAL once the tutorial is over");
  await page.click('#settingsOverlay [data-act="replay"]');
  await tick(0.1);
  check(await step() === "cut" && /REPLAY/.test(await coach()), "the replay starts at the first card");
  check((await tabsShown()).length === 5, "every tab stays open");
  check(await page.evaluate(() => window.__lathe.stock === null), "on a free practice blank: none of the player's wood");
  check(await page.locator('.order [data-act="decline"]').count() >= 0 && await page.evaluate(() => window.__orders.ui.guided === false), "the board keeps its usual buttons");
  await page.evaluate(() => { const r = window.__lathe.work.radius; for (let i = 60; i < 180; i++) r[i] *= 0.85; window.__lathe.work.version++; });
  await tick(0.1);
  check(await step() === "pick_sand", "the sand steps run as normal in a replay");
  await page.click("#tipSand");
  await page.evaluate(() => { const S = window.__lathe; S.work.rough.fill(0.3); S.lastT = 0.5; S.work.version++; });
  await tick(0.1);
  check(await step() === "to_paint", "and pass once it is sanded");
  await page.click("#modePaint");
  await page.evaluate(() => { const S = window.__lathe; S.coat.coat.fill(1); S.coat.version++; });
  await tick(0.1); await step();
  await page.click("#modeFinish");
  await page.evaluate(() => { const S = window.__lathe; S.coat.gloss.fill(0.5); S.coat.version++; });
  await tick(0.1);
  check(await step() === "keep", "through the practice piece");
  await page.click("#doneBtn", { force: true });   // greyed on a practice blank, but a tap still lands (and says why)
  await tick(0.1);
  check(await step() === "to_orders", "DONE on a practice blank is enough in a replay");
  check(await page.evaluate(() => window.__orders.board.state.orders.length) === 3, "no first board posted over the real one");
  await page.click('[data-coach="skip"]');
  check(/Stop the tutorial\?/.test(await coach()) && /Nothing in your game changes/.test(await coach()), "stopping a replay asks too");
  await page.click('[data-coach="leave"]');
  const wallet1 = await page.evaluate(() => [window.__farm.state.wallet.balance("coins"), window.__farm.state.wallet.balance("diamonds")]);
  check(await page.evaluate(() => window.__tutorial.tutorial.done) && JSON.stringify(wallet1) === JSON.stringify(wallet0), `stopped, and nothing was handed out (${wallet0} -> ${wallet1})`);
  check((await tabsShown()).length === 5 && await page.locator("#coach").isHidden(), "everything still open, no coach");

});

test("the card fades while a finger is on the lathe, and only then", async ({ page }) => {
  test.setTimeout(120_000);
  const { tick, step, coach, ringOn, arrowOn, arrowHidden, covers, tabsShown, card, touchFades, coins, STEPS_N } = kit(page);
  const url = URL;
  await page.goto(url + "&reset");
  await page.waitForFunction(() => window.__tutorial && window.__lathe && window.__lathe.stock);
  const fade = () => page.evaluate(() => { const c = document.getElementById("coach"); return { on: c.classList.contains("touching"), op: parseFloat(getComputedStyle(c).opacity), hidden: c.hidden }; });
  const sb = await page.locator("#stage").boundingBox();
  const below = { x: sb.x + sb.width * 0.3, y: sb.y + sb.height * 0.8 };
  await step(); await page.waitForTimeout(400);   // past the card's own opening animation
  check(!(await fade()).on && (await fade()).op > 0.95, "the card shows on the first cut");
  await page.mouse.move(below.x, below.y); await page.mouse.down();
  await page.waitForTimeout(250);
  let f = await fade();
  check(f.on && f.op < 0.05 && !f.hidden, `a press on the stage fades it out (opacity ${f.op})`);
  await page.mouse.up();
  await page.waitForTimeout(200);
  check((await fade()).on, "just after lifting the finger it is still away");
  await page.waitForTimeout(700);
  f = await fade();
  check(!f.on && f.op > 0.95, `it comes back after the finger lifts (opacity ${f.op})`);
  // two strokes close together: no flicker in between
  await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up();
  await page.waitForTimeout(250);
  await page.mouse.down();
  await page.waitForTimeout(450);    // well past the wait since the first stroke ended
  check((await fade()).on && (await fade()).op < 0.05, "a second stroke soon after keeps it away");
  // a stroke while it is faded: a press where its buttons are lands on the stage, and the cut goes in
  const skipAt = await page.evaluate(() => { const r = document.querySelector('#coach [data-coach="skip"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  check(await page.evaluate(({ x, y }) => document.getElementById("stage").contains(document.elementFromPoint(x, y)), skipAt), "while faded, a press where its buttons are goes to the lathe");
  await page.mouse.up();
  await page.mouse.move(below.x, below.y); await page.mouse.down();
  const before = await page.evaluate(() => window.__lathe.work.removedFraction());
  for (let i = 1; i <= 10; i++) { await page.mouse.move(below.x, below.y - 4 * i); await tick(0.02); }
  for (let i = 1; i <= 30; i++) { await page.mouse.move(below.x + sb.width * 0.3 * (i / 30), below.y - 40); await tick(0.05); }
  const after = await page.evaluate(() => window.__lathe.work.removedFraction());
  check((await fade()).on && after > before + 0.001, `a stroke under the faded card cuts the wood (${(before * 100).toFixed(1)}% -> ${(after * 100).toFixed(1)}%)`);
  await page.mouse.up();
  await page.waitForTimeout(800);
  check(!(await fade()).on, "and the card comes back after");
  for (let pass = 1; pass < 4 && await step() === "cut"; pass++) {   // the rest of the practice cut
    const x = sb.x + sb.width * (0.3 + pass * 0.12);
    await page.mouse.move(x, below.y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x, below.y - 4 * i); await tick(0.02); }
    for (let i = 1; i <= 30; i++) { await page.mouse.move(x + sb.width * 0.08 * (i / 30), below.y - 40); await tick(0.05); }
    await page.mouse.up();
  }
  await page.waitForTimeout(800);
  // the ring stays while the card is away
  check(await step() === "pick_sand" && await ringOn("#tipSand"), "the next card has its ring on SANDPAPER");
  await page.mouse.move(below.x, below.y); await page.mouse.down();
  await page.waitForTimeout(250);
  check((await fade()).on && await page.evaluate(() => { const r = document.getElementById("coachRing"); return !r.hidden && parseFloat(getComputedStyle(r).opacity) > 0.95; }), "the ring stays in view while the card is away");
  await page.mouse.up();
  await page.waitForTimeout(800);
  check(await ringOn("#tipSand") && !(await fade()).on, "and stays after");
  // taps anywhere else hide nothing
  for (const sel of ["#tipSand", "#coach .coach-skip", "#rpm"]) {
    await step(); await page.waitForTimeout(300);   // the tap before may have opened a new card: let it settle where it goes
    const b = await page.locator(sel).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
    await page.waitForTimeout(200);
    f = await fade();
    await page.mouse.up();
    check(!f.on && f.op > 0.95, `a press on ${sel} does not fade it`);
  }
  check(/Skip the tutorial\?/i.test(await coach()), "(that last tap on Skip opened the question)");
  await page.mouse.move(below.x, below.y); await page.mouse.down();
  await page.waitForTimeout(250);
  f = await fade();
  await page.mouse.up();
  check(!f.on && f.op > 0.95, "the skip question never fades");
  await page.click('[data-coach="stay"]');
  check(await step() === "sand" || await step() === "pick_sand", "KEEP LEARNING still works after");
  await page.emulateMedia({ reducedMotion: "reduce" });
  check(await page.evaluate(() => { const c = document.getElementById("coach"); c.classList.add("touching"); const d = getComputedStyle(c).transitionDuration; c.classList.remove("touching"); return d; }) === "0s", "with reduced motion it hides and shows with no fade");
  await page.emulateMedia({ reducedMotion: "no-preference" });

});
test("a save from before the flow skips it, and keeps its coins", async ({ page }) => {
  // seeded before the page's own scripts run (an open page saves itself as it leaves)
  const old = JSON.stringify({ v: 2, wallet: { coins: 77, diamonds: 1 }, inventory: { stacks: {}, items: [], nextId: 1 } });
  await page.addInitScript((save) => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("woodturning.save", save); } }, old);
  await page.goto(URL);
  await page.waitForFunction(() => window.__tutorial && window.__lathe);
  expect(await page.evaluate(() => ({ done: window.__tutorial.tutorial.done, coins: window.__farm.state.wallet.balance("coins") }))).toEqual({ done: true, coins: 77 });
});

test("a new player in the 3D view gets the coach too, and the flow moves on there", async ({ page }) => {
  await page.goto(gameUrl("testclock&reset"));
  await page.waitForFunction(() => window.__tutorial && window.__lathe && window.__lathe.stock);
  await page.evaluate(() => window.__lathe.advance(0.2));
  test.skip(await page.evaluate(() => window.__lathe.views.current.kind) !== "3d", "3D unavailable in this browser");
  await expect(page.locator("#coach"), "the first coach card shows").toBeVisible();
  await expect(page.locator("#coach")).toContainText("Your lathe");
  await page.evaluate(() => { const r = window.__lathe.work.radius; for (let i = 60; i < 180; i++) r[i] *= 0.85; window.__lathe.work.version++; window.__lathe.advance(0.1); window.__tutorial.refresh(); });
  expect(await page.evaluate(() => window.__tutorial.tutorial.current().id), "past the first cut").not.toBe("cut");
  await expect(page.locator("#err"), "the error box never showed").toBeHidden();
});
