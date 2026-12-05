// The commission board, end to end (ported from tests/e2e-commissions.mjs, issue #56).
//  - a new board is full, with a pine order to start on
//  - TAKE IT puts the order on the lathe: target shape, paint spec, the shed's wood mounted
//  - real swipes move the live SHAPE score
//  - a piece made to the order is graded, DELIVER pays, piece and order leave, a slot waits
//  - the wrong wood is kept, a poor job is turned down, PUT ASIDE, DECLINE, GET ONE NOW
//  - the board is saved across a reload
import { test, expect, gameUrl, tick } from "./game.mjs";

test.use({ viewport: { width: 412, height: 860 } });

/* A new player on the board, with an empty shed (each test adds its own wood). */
async function open(page) {
  await page.goto(gameUrl("tutorial=off&view=2d&testclock", "orders"));
  await page.waitForFunction(() => window.__orders && window.__lathe && window.__lathe.setSpec);
  await page.evaluate(() => { window.__farm.game.inventory.stacks = {}; window.__orders.ui.render(true); });
  await tick(page, 0.3);
  return page.evaluate(() => window.__orders.board.state.orders[0]);
}
const firstCard = (page) => page.locator(".order[data-order]").first();
/* Two pine logs in the shed, then TAKE IT on the first (pine) order. */
async function takePine(page) {
  await page.evaluate(() => { window.__farm.state.inventory.add("log", { wood: "pine" }, 2); window.__orders.ui.render(true); });
  await firstCard(page).locator('[data-act="take"]').click();
  await tick(page, 0.4);
}
/* Finish the job exactly: turn to the target, sand smooth, paint to spec, spray to the sheen. */
async function finishExactly(page) {
  await page.evaluate(() => {
    const S = window.__lathe, n = S.work.radius.length;
    for (let i = 0; i < n; i++) S.work.radius[i] = Math.min(S.work.baseRadius[i], S.target[i]);
    S.work.rough.fill(0.08); S.work.version++;
  });
  await tick(page, 0.2);   // let a frame pass: wood cut away takes its paint, so paint after the cut
  await page.evaluate(() => {
    const S = window.__lathe, P = window.Lathe.Paint, n = S.work.radius.length;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), seg = S.spec.segments.find((s) => t >= s.a && t <= s.b);
      if (seg && seg.paint) { S.coat.coat[i] = 1; S.coat.color.set(P.PALETTE[seg.paint].rgb, i * 3); }
      S.coat.gloss[i] = P.SHEEN[S.spec.sheen].gloss;
    }
    S.coat.version++;
  });
}

test("a new board: three orders with their shapes, pine first, and PRACTISE IT when the shed has none", async ({ page }) => {
  const first = await open(page);
  await expect(page.locator(".order[data-order]"), "three orders").toHaveCount(3);
  expect(first.wood, "the first order is pine, the quickest wood to grow").toBe("pine");
  await expect(page.locator(".order[data-order] .o-shape"), "every order shows its target shape").toHaveCount(3);
  await expect(firstCard(page), "it says when the shed has none of that wood").toContainText("No pine in the shed");
  const take = firstCard(page).locator('[data-act="take"]');
  await expect(take, "the button says PRACTISE IT").toContainText("PRACTISE IT");
  await expect(take, "and that it cannot be delivered").toContainText("Practice only");
});

test("with the wood in the shed: PRACTISE keeps the logs; TAKE IT mounts one with the order's shape and spec", async ({ page }) => {
  const first = await open(page);
  await page.evaluate(() => { window.__farm.state.inventory.add("log", { wood: "pine" }, 2); window.__orders.ui.render(true); });
  await expect(firstCard(page), "the card counts the logs").toContainText(/1 pine log|2 pine logs/);
  const practise = firstCard(page).locator('[data-act="practise"]');
  await expect(practise, "it still offers PRACTISE").toBeVisible();
  await practise.click();
  await tick(page, 0.2);
  const prac = await page.evaluate(() => ({ order: !!window.__lathe.order, stock: window.__lathe.stock, logs: window.__farm.state.inventory.count("log", "pine") }));
  expect(prac, "PRACTISE: the order on a practice blank, the logs left in the shed").toEqual({ order: true, stock: null, logs: 2 });
  await expect(page.locator("#orderNote"), "the lathe says it is practice only").toContainText("Practice only");

  await page.evaluate(() => { window.__orders.board.release(); window.__lathe.syncOrder(); window.Game.showScreen("orders"); });
  await tick(page, 0.2);
  await firstCard(page).locator('[data-act="take"]').click();
  await tick(page, 0.4);
  const st = await page.evaluate(() => {
    const S = window.__lathe;
    return { screen: !document.getElementById("latheScreen").hidden, order: S.order && S.order.id, target: !!S.target, stock: S.stock && S.stock.kind, wood: S.wood,
      spec: S.spec && S.spec.name, wantSpec: S.order && S.order.spec.name, label: document.getElementById("profileLabel").textContent };
  });
  expect(st.screen, "TAKE IT goes to the lathe").toBe(true);
  expect([st.order, st.target], "the order is on the lathe with its target shape").toEqual([first.id, true]);
  expect([st.stock, st.wood], "the pine log from the shed is mounted").toEqual(["log", "pine"]);
  expect(st.spec, "the spec card shows the order's paint spec").toBe(st.wantSpec);
  await expect(page.locator("#specNewBtn"), "NEW SPEC becomes BOARD").toHaveText("BOARD");
  await expect(page.locator("#specTag"), "the spec card says it is a commission").toContainText("COMMISSION");
  await expect(page.locator("#orderNote"), "the order's own wood: no practice warning").toBeHidden();
  expect(st.label, "the profile strip shows a live shape score").toMatch(/SHAPE\s*\d+%/);
});

test("real swipes toward the line raise the live shape score", async ({ page }) => {
  await open(page);
  await takePine(page);
  const score = () => page.evaluate(() => window.Game.Commissions.shapeScore(window.__lathe.work.radius, window.__lathe.target, window.__lathe.work.baseRadius).score);
  const before = await score();
  const box = await page.locator("#stage").boundingBox();
  for (let pass = 0; pass < 6; pass++) {   // touch below the log near the handle and push up, several passes
    const x = box.x + box.width * 0.12, y = box.y + box.height * 0.8;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y - 4 * i); await tick(page, 0.016); }
    for (let i = 1; i <= 20; i++) { await page.mouse.move(x + box.width * 0.1 * (i / 20), y - 40); await tick(page, 0.03); }
    await page.mouse.up();
  }
  await tick(page, 0.3);
  expect(await score(), `the shape score rose from ${(before * 100).toFixed(0)}%`).toBeGreaterThan(before);
});

test("a piece made to the order: three stars, DELIVER pays, piece and order leave, a slot waits", async ({ page }) => {
  const first = await open(page);
  await takePine(page);
  await finishExactly(page);
  const coins0 = await page.evaluate(() => window.__farm.state.wallet.balance("coins"));
  await page.click("#doneBtn");
  await tick(page, 0.3);
  const grade = page.locator("#gradeOverlay");
  await expect(grade, "DONE with the order's wood opens the grade").toBeVisible();
  for (const what of ["SHAPE", "PAINT", "SHEEN"]) await expect(grade).toContainText(what);
  await expect(grade).toContainText(/SMOOTH\s*100%/);
  await expect(grade.locator(".g-stars .stars span.on"), "a piece made to the order earns three stars").toHaveCount(3);
  const pieceId = await page.evaluate(() => window.__farm.state.inventory.list("piece").at(-1).id);
  await grade.locator('[data-act="give"]').click();
  await tick(page, 0.3);
  await page.waitForFunction(() => document.querySelector(".cel[data-cel=done]"), null, { timeout: 10000 });   // the celebration counts the rank reward in
  const coins1 = await page.evaluate(() => window.__farm.state.wallet.balance("coins"));
  // a 90%+ piece pays the full reward plus a 10% bonus; the first stars also reach Apprentice, which pays 100 (progress.js)
  expect(coins1, `paid ${first.reward} + 10% + the rank-up's 100`).toBe(coins0 + Math.round(first.reward * 1.1) + 100);
  expect(await page.evaluate(() => window.__farm.progress.rankOf().rank === 2 && window.__farm.progress.masteryOf("rolling_pin").name === "Familiar"), "the stars reach Apprentice and Familiar").toBe(true);
  await expect(page.locator("#walletCoins"), "the wallet shows it").toHaveText(String(coins1));
  expect(await page.evaluate((id) => !window.__farm.state.inventory.get(id), pieceId), "the piece left the shed").toBe(true);
  expect(await page.evaluate((id) => !window.__orders.board.get(id), first.id), "the order left the board").toBe(true);
  expect(await page.evaluate(() => !window.__lathe.order && !window.__lathe.target), "the lathe is free again").toBe(true);

  await grade.locator('[data-act="board"]').click();
  await tick(page, 0.3);
  await expect(page.locator(".order.empty"), "an empty slot waits for the next order").toHaveCount(1);
  await page.evaluate(() => { const o = window.__orders.board.state.orders[0]; o.kind = "rolling_pin"; window.__orders.ui.render(true); });
  const card = await page.evaluate(() => { const o = window.__orders.board.state.orders[0], el = document.querySelector(`.order[data-order="${o.id}"]`); return { pay: el.querySelector(".o-pay b").textContent, want: String(Math.round(o.reward * 1.15)), tag: el.querySelector(".o-mastery") && el.querySelector(".o-mastery").textContent }; });
  expect([card.tag, card.pay], "a rolling pin order shows Familiar +15% and the boosted pay").toEqual(["Familiar +15%", card.want]);
  await expect(page.locator("#boardFoot"), "the board counts it").toContainText(/DELIVERED\s*1 commission/);
  await expect(page.locator("#boardFoot .order.hist li"), "and lists it").toHaveCount(1);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#boardFoot .stars span.on")).color), "with gold stars").toBe("rgb(246, 196, 106)");
  await expect(page.locator("#specTag"), "with no order on, the spec card says practice").toContainText("PRACTICE");
});

test("the wrong wood is kept, a poor job is turned down, PUT ASIDE, DECLINE and GET ONE NOW", async ({ page }) => {
  await open(page);
  // the board is random: make one order an oak one, so this never depends on what was rolled
  const oak = await page.evaluate(() => { const b = window.__orders.board, o = b.state.orders[b.state.orders.length - 1]; o.wood = "oak"; window.__orders.ui.render(true); return o; });
  await page.locator(`.order[data-order="${oak.id}"] [data-act="take"]`).click();
  await tick(page, 0.3);
  // a pine log from the shed against the oak order
  await page.evaluate(() => { window.__farm.state.inventory.add("log", { wood: "pine" }, 1); window.__lathe.mountStock({ kind: "log", key: "pine" }); const S = window.__lathe; for (let i = 20; i < 60; i++) S.work.radius[i] *= 0.7; S.work.version++; });
  await tick(page, 0.1);
  await expect(page.locator("#orderNote"), "pine against an oak order: practice only").toContainText("Practice only");
  await expect(page.locator("#orderNote"), "and needs oak").toContainText("needs oak");
  await expect(page.locator("#specTag")).toContainText("PRACTICE ONLY");
  await page.click("#doneBtn");
  await tick(page, 0.3);
  await expect(page.locator("#gradeOverlay"), "the wrong wood is not offered to the order").toBeHidden();
  await expect(page.locator("#ltoast"), "and the toast says why").toContainText("cannot go to them");

  await page.evaluate(() => { window.__farm.state.inventory.add("log", { wood: "oak" }, 1); window.__lathe.takeOrder(); });
  await tick(page, 0.1);
  expect(await page.evaluate(() => window.__lathe.wood), "oak mounted").toBe("oak");
  await expect(page.locator("#orderNote"), "the warning goes").toBeHidden();
  await page.evaluate(() => { const S = window.__lathe; for (let i = 100; i < 140; i++) S.work.radius[i] *= 0.97; S.work.version++; });
  await tick(page, 0.1);
  const piecesBefore = await page.evaluate(() => window.__farm.state.inventory.count("piece"));
  await page.click("#doneBtn");
  await tick(page, 0.2);
  await expect(page.locator("#gradeOverlay"), "a piece under 50% is turned down").toContainText(/won.t take it/);
  await expect(page.locator('#gradeOverlay [data-act="give"]'), "and cannot be delivered").toHaveCount(0);
  expect(await page.evaluate(() => window.__farm.state.inventory.count("piece")), "it stays in the shed").toBe(piecesBefore + 1);
  await page.locator('#gradeOverlay [data-act="keep"]').click();
  await page.evaluate(() => window.Game.showScreen("orders"));
  await tick(page, 0.3);

  const n0 = await page.evaluate(() => window.__orders.board.state.orders.length);
  await page.locator(`.order[data-order="${oak.id}"] [data-act="release"]`).click();
  await tick(page, 0.2);
  expect(await page.evaluate(() => !window.__orders.board.active() && !window.__lathe.order), "PUT ASIDE frees the lathe and keeps the order").toBe(true);
  await page.locator(`.order[data-order="${oak.id}"] [data-act="decline"]`).click();
  await tick(page, 0.2);
  expect(await page.evaluate((id) => !window.__orders.board.get(id), oak.id), "DECLINE takes the order off the board").toBe(true);
  expect(await page.evaluate(() => window.__orders.board.state.orders.length), "and leaves the slot to fill later").toBe(n0 - 1);
  expect(await page.evaluate(() => !window.__lathe.order), "a declined order leaves the lathe too").toBe(true);
  const dia0 = await page.evaluate(() => window.__farm.state.wallet.balance("diamonds"));
  await page.locator('.order.empty [data-act="rush"]').first().click();
  await tick(page, 0.2);
  expect(await page.evaluate(() => window.__orders.board.state.orders.length), "GET ONE NOW posts a new order straight away").toBe(n0);
  expect(await page.evaluate(() => window.__farm.state.wallet.balance("diamonds")), "for a diamond").toBe(dia0 - 1);
});

test("the board is saved across a reload, and fits a phone without sideways scroll", async ({ page }) => {
  await open(page);
  const ids = await page.evaluate(() => { window.__farm.persist(); return window.__orders.board.state.orders.map((o) => o.id); });
  await page.reload();
  await page.waitForFunction(() => window.__orders && window.__lathe && window.__lathe.setSpec);
  expect(await page.evaluate(() => window.__orders.board.state.orders.map((o) => o.id)), "the same orders").toEqual(ids);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "no sideways scroll").toBeLessThanOrEqual(0);
});
