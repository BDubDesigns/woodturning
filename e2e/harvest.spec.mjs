// The harvest, with real mouse input, on a desktop and a phone-shaped window (ported from the
// harvest half of tests/e2e.mjs, issue #56). Fells a grown farm tree: chop where the finger swipes,
// watch it crack and fall, delimb, saw it twice, keep the blank, turn it, DONE makes a piece.
// One test per screen size: each step needs the one before it, so they are test.steps.
import { test, expect, gameUrl } from "./game.mjs";

// The chop reads real swipe speed from event times. Trace recording snapshots the page on every
// action, which slows each mouse move enough that a quick swipe only rests on the bark. So no trace here.
test.use({ trace: "off" });

// the game is offline: any request off the page is a bug (reported with the page errors)
test.beforeEach(async ({ page, errors }) => {
  page.on("request", (r) => { if (!/^(file|data|blob|about):/.test(r.url())) errors.push("network request " + r.url()); });
});

const line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
const NO_DASH = /[—–]/;

const RUNS = [
  { label: "desktop", viewport: { width: 1100, height: 760 }, seed: 7, wood: "oak" },
  { label: "phone", viewport: { width: 390, height: 760 }, seed: 5, wood: "pine" },
];

for (const { label, viewport, seed, wood } of RUNS) test.describe(label, () => {
  test.use({ viewport });
  test(`${label}: fell a grown farm tree, saw a blank, turn it into a piece`, async ({ page: pg }) => {
    test.setTimeout(120_000);
    const phase = () => pg.evaluate(() => window.__harvest.game.phase);
    /* screen position of a world point, plus the scale, for the current camera */
    const where = (wx, wy) => pg.evaluate(([wx, wy]) => {
      const v = window.__harvest, c = v.cam, r = document.getElementById("hstage").getBoundingClientRect();
      return { x: r.left + r.width / 2 + (wx - c.x) * c.s, y: r.top + r.height / 2 - (wy - c.y) * c.s, s: c.s };
    }, [wx, wy]);
    async function drag(pts, ms) {
      await pg.mouse.move(pts[0][0], pts[0][1]);
      await pg.mouse.down();
      for (let i = 1; i < pts.length; i++) { await pg.mouse.move(pts[i][0], pts[i][1]); await pg.waitForTimeout(ms); }
      await pg.mouse.up();
    }

    await test.step("the forest opens only from a grown farm tree", async () => {
      await pg.goto(gameUrl("tutorial=off&view=2d", "farm"));
      await pg.waitForFunction(() => window.__farm);
      // through the page's own state: leaving the page saves it, so a hand-written save would be overwritten
      await pg.evaluate((wood) => {
        localStorage.clear();
        window.__farm.game.inventory.stacks = {};   // an empty shed, so the counts below are this tree's alone
        const f = window.__farm.farm;
        f.plant(0, wood, { free: true }); f.state.plots[0].plantedAt -= 60 * 60 * 1000;
        window.__farm.persist();
      }, wood);
      await pg.goto(gameUrl(`tutorial=off&view=2d&seed=${seed}`, "harvest"));
      await pg.waitForFunction(() => window.__farm);
      const landed = await pg.evaluate(() => ({ farm: !document.getElementById("farmScreen").hidden, harvestHidden: document.getElementById("harvestScreen").hidden, tab: !!document.getElementById("tabHarvest"), btn: !!document.getElementById("hNewTreeBtn") }));
      expect(landed, "#harvest with no tree picked shows the farm; no HARVEST tab, no NEW TREE").toEqual({ farm: true, harvestHidden: true, tab: false, btn: false });
      await pg.click('.plot[data-i="0"]');
      await expect(pg.locator('[data-act="chop"]'), "the farm panel has no CHOP").toHaveCount(0);
      await pg.click('[data-act="harvest"]');
      await pg.waitForFunction(() => window.__harvest && window.__harvest.running);
      await pg.waitForTimeout(300);
    });

    await test.step("chop: the notch lands where the finger swipes, and the tree falls that way", async () => {
      const wantH = 1.3;
      async function swipe(side, h) {
        const p = await where(0, h), half = await pg.evaluate((h) => window.__harvest.game.trunk.widthAt(h) / 2, h);
        await drag(line([p.x + side * (half * p.s + 45), p.y], [p.x + side * (half - 1.25) * p.s, p.y], 7), 14);
        await pg.waitForTimeout(60);
      }
      await swipe(-1, wantH);
      await pg.waitForTimeout(120);
      const first = await pg.evaluate(() => {
        const t = window.__harvest.game.trunk; let b = 0, bi = 0;
        for (let i = 0; i < t.n; i++) if (t.left[i] > b) { b = t.left[i]; bi = i; }
        return { depth: b, h: bi * t.dh, right: Math.max.apply(null, t.right) };
      });
      expect(first.depth, "the first swing left a notch").toBeGreaterThan(0.08);
      expect(Math.abs(first.h - wantH), `the notch landed at ${first.h.toFixed(2)}, finger at ${wantH}`).toBeLessThan(0.25);
      expect(first.right, "the far side is untouched").toBe(0);
      let swings = 1;
      while ((await phase()) === "chop" && swings < 30) { await swipe(-1, wantH); swings++; }
      expect(swings >= 5 && swings <= 14, `the tree cracked after ${swings} swings`).toBe(true);
      const src = await pg.evaluate(() => window.__harvest.source);
      expect(src && src.wood === wood && src.plot === 0, "the forest is felling the farm's grown tree").toBe(true);
      expect(await phase()).toBe("crack");
      await pg.waitForFunction(() => window.__harvest.game.phase === "fall", null, { timeout: 4000 });
      expect(await pg.evaluate(() => window.__harvest.game.dir), "it fell toward the side that was cut").toBe(-1);
      await pg.waitForFunction(() => window.__harvest.game.phase === "delimb", null, { timeout: 8000 });
      await pg.waitForTimeout(700);
      expect(await pg.evaluate(() => window.__harvest.game.limbsLeft()), "limbs to clear").toBeGreaterThanOrEqual(3);
      const felled = await pg.evaluate(() => ({ plot: window.__farm.farm.plotAt(0), logs: window.__farm.state.inventory.count("log") }));
      expect(felled, "felled: the plot is empty and its log is in the shed").toEqual({ plot: null, logs: 1 });
    });

    await test.step("delimb: slash across each limb close to the log", async () => {
      let slashes = 0;
      while ((await phase()) === "delimb" && slashes < 70) {
        const t = await pg.evaluate(() => {
          const g = window.__harvest.game, l = g.limbs.find((x) => x.alive);
          const s = Math.min(l.stub * 0.9, 0.1), p = g._pointAt(l, s), a = g._pointAt(l, s + 0.1), b = g._pointAt(l, Math.max(0, s - 0.1));
          const tx = a.x - b.x, ty = a.y - b.y, tl = Math.hypot(tx, ty) || 1;
          return { x: p.x, y: p.y, px: -ty / tl, py: tx / tl };
        });
        const c = await where(t.x, t.y);
        const dx = t.px * 0.5 * c.s, dy = -t.py * 0.5 * c.s;
        await drag(line([c.x - dx, c.y - dy], [c.x + dx, c.y + dy], 6), 12);
        await pg.waitForTimeout(50);
        slashes++;
      }
      expect(await phase(), `the log is clean after ${slashes} slashes`).toBe("saw");
      await pg.waitForTimeout(900);
    });

    await test.step("saw: rub across the log twice; the blank goes to the shed and a card offers TURN IT NOW", async () => {
      async function rub(frac, strokes) {
        const l = await pg.evaluate(() => { const v = window.__harvest, s = v.saw, r = document.getElementById("hstage").getBoundingClientRect(); return { left: r.left + s.x0, top: r.top + s.cy, scale: s.scale, ty: s.ty, len: v.game.log.len }; });
        const u = frac * l.len, r = await pg.evaluate((u) => window.__harvest.game.log.radiusAt(u), u);
        const x = l.left + u * l.scale, yA = l.top - r * l.ty * 1.1, yB = l.top + r * l.ty * 1.1;
        await pg.mouse.move(x, yA); await pg.mouse.down();
        for (let k = 0; k < strokes; k++) {
          const [y0, y1] = k % 2 ? [yB, yA] : [yA, yB];
          for (let i = 1; i <= 6; i++) { await pg.mouse.move(x, y0 + (y1 - y0) * i / 6); await pg.waitForTimeout(10); }
        }
        await pg.mouse.up();
        await pg.waitForTimeout(80);
      }
      await rub(0.28, 3);
      const early = await pg.evaluate(() => window.__harvest.game.saw.kerfs[0]);
      expect(early && early.prog > 0.1 && early.prog < 0.6 && !early.done, `three strokes took the kerf ${early && (early.prog * 100).toFixed(0)}% through`).toBe(true);
      await rub(0.28, 12);
      expect(await pg.evaluate(() => window.__harvest.game.saw.kerfs[0].done), "the first cut went through").toBe(true);
      await rub(0.72, 14);
      await pg.waitForFunction(() => document.querySelector(".blank-choice"), null, { timeout: 30000, polling: 100 });
      const choice = await pg.evaluate(() => { const c = document.querySelector(".blank-choice"), inv = window.__farm.state.inventory; return { text: c.textContent, now: !!c.querySelector('[data-act="turnnow"]'), shed: !!c.querySelector('[data-act="toshed"]'), blanks: inv.count("blank"), logs: inv.count("log"), harvest: !document.getElementById("harvestScreen").hidden }; });
      expect(choice.harvest && choice.now && choice.shed, "a card offers TURN IT NOW or INTO THE SHED, over the forest").toBe(true);
      expect(choice.text).toMatch(/blank is ready/);
      expect([choice.blanks, choice.logs], "the blank is in the shed already, before choosing").toEqual([1, 0]);
      expect(choice.text, "no em dashes on the card").not.toMatch(NO_DASH);
    });

    await test.step("TURN IT NOW: the kept blank is on the lathe, fits, and cuts", async () => {
      await pg.click('.blank-choice [data-act="turnnow"]');
      // The handoff is fast on a phone; headless rAF polling is unreliable, so poll on an interval.
      await pg.waitForFunction(() => window.__lathe && !document.getElementById("latheScreen").hidden, null, { timeout: 30000, polling: 100 });
      await pg.waitForTimeout(500);
      const lathe = await pg.evaluate(() => {
        const w = window.__lathe.work; let mx = 0; for (let i = 0; i < w.radius.length; i++) mx = Math.max(mx, w.radius[i]);
        const inv = window.__farm.state.inventory;
        return { seed: w.blank && w.blank.seed, max: mx, hidden: document.getElementById("harvestScreen").hidden, blanks: inv.count("blank"), logs: inv.count("log"), stock: window.__lathe.stock };
      });
      expect(lathe.seed, "the lathe holds the harvested blank").toBe(seed);
      expect(lathe.hidden, "the harvest screen is out of the way").toBe(true);
      expect(lathe.max > 0.9 && lathe.max <= 1.05 + 1e-6, `the blank fits the lathe (widest ${lathe.max.toFixed(2)})`).toBe(true);
      expect([lathe.blanks, lathe.logs], "the log became a blank in the shed").toEqual([1, 0]);
      expect(lathe.stock && lathe.stock.kind, "the kept blank is mounted").toBe("blank");
      expect(await pg.evaluate(() => document.body.innerText), "no em dashes on screen").not.toMatch(NO_DASH);
      const info = await pg.evaluate(() => {
        const v = window.__lathe.views.current, lay = v.layout(), rect = document.getElementById("stage").getBoundingClientRect();
        return { x: rect.left + lay.left + 0.5 * (lay.right - lay.left), woodBottom: rect.top + lay.cy + lay.rPx, stageBottom: rect.bottom };
      });
      const y0 = Math.min(info.stageBottom - 30, info.woodBottom + 70);
      await drag(line([info.x, y0], [info.x, y0 - 40], 10), 25);
      await pg.mouse.move(info.x, y0); await pg.mouse.down();
      for (let i = 1; i <= 10; i++) { await pg.mouse.move(info.x, y0 - 4 * i); await pg.waitForTimeout(25); }
      await pg.waitForTimeout(1000); await pg.mouse.up();
      expect(await pg.evaluate(() => window.__lathe.work.depthAt(0.5) * 40), "the harvested blank cuts like any other (mm)").toBeGreaterThan(2);
    });

    await test.step("DONE: the blank becomes a saved piece that keeps its wood, profile and paint", async () => {
      await pg.click("#doneBtn", { force: true });
      const done = await pg.evaluate(() => { const inv = window.__farm.state.inventory, p = inv.list("piece")[0]; return { pieces: inv.count("piece"), blanks: inv.count("blank"), stock: window.__lathe.stock, piece: p && { wood: p.wood, from: p.from, prof: p.profile.length, coat: p.coat.coat.length, shape: p.shape }, saved: JSON.parse(localStorage.getItem("woodturning.save")).inventory.items.length }; });
      expect([done.pieces, done.blanks, done.stock], "the blank left the shed and the turned piece went in").toEqual([1, 0, null]);
      expect(done.piece, "the piece keeps what grading needs").toMatchObject({ wood, from: "blank", prof: 240, coat: 240 });
      expect(done.piece.shape).not.toBe("Blank");
      expect(done.saved, "the piece is saved").toBe(1);
    });

    await test.step("the felled plot is empty, the forest stays shut, and another grown tree starts fresh", async () => {
      await pg.click("#tabFarm");
      expect(await pg.evaluate(() => window.__farm.farm.plotAt(0) === null && !window.__harvest.running), "the plot is empty and the forest sleeps").toBe(true);
      await pg.evaluate(() => window.Game.showScreen("harvest"));
      expect(await pg.evaluate(() => document.getElementById("harvestScreen").hidden && !document.getElementById("farmScreen").hidden), "with no grown tree the forest stays shut").toBe(true);
      await pg.evaluate(() => { const f = window.__farm.farm; f.plant(1, "walnut", { free: true }); f.state.plots[1].plantedAt -= 60 * 60 * 1000; window.__farm.tick(); });
      await pg.click('.plot[data-i="1"]');
      await pg.click('[data-act="harvest"]');
      await pg.waitForTimeout(200);
      const again = await pg.evaluate(() => ({ ph: window.__harvest.game.phase, sw: window.__harvest.game.swings, src: window.__harvest.source, hidden: document.getElementById("harvestScreen").hidden }));
      expect(again, "HARVEST on another grown tree starts that tree fresh").toMatchObject({ ph: "chop", sw: 0, hidden: false, src: { plot: 1, wood: "walnut" } });
    });

    if (label === "desktop") await test.step("a growing tree has no HARVEST, and swiping a grown one does nothing", async () => {
      await pg.click("#tabFarm");
      await pg.evaluate(() => { const f = window.__farm.farm; f.plant(0, "oak", { free: true }); window.__farm.tick(); });
      await pg.click('.plot[data-i="0"]');
      await expect(pg.locator('[data-act="harvest"]')).toHaveCount(0);
      const b1 = await pg.locator('.plot[data-i="1"]').boundingBox();
      await pg.mouse.move(b1.x + 10, b1.y + b1.height * 0.6); await pg.mouse.down();
      await pg.mouse.move(b1.x + b1.width - 10, b1.y + b1.height * 0.6, { steps: 6 }); await pg.mouse.up();
      expect(await pg.evaluate(() => { const p = window.__farm.farm.plotAt(1); return p && p.wood; })).toBe("walnut");
    });
  });
});
