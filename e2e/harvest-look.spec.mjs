// How the harvest LOOKS, plus delimbing with real swipes (ported from tests/e2e-harvest-look.mjs, #56).
// The harvest is Canvas2D only.
//  - a deep notch is a hole: its middle is the background behind the tree, for every wood
//  - the notch edge shows only a thin pale line, never a fill
//  - delimbing with real swipes, leader included: the counter reaches 0 exactly when the saw starts
//  - a cut stub is bare: its leaves come off with the cut
import { test, expect, gameUrl } from "./game.mjs";

test.use({ viewport: { width: 1100, height: 760 } });

/* The forest opens only from a grown farm tree: grow one, tap it, then HARVEST. */
async function open(pg, wood) {
  await pg.goto(gameUrl("tutorial=off&view=2d&seed=7", "farm"));
  await pg.waitForFunction(() => window.__farm);
  await pg.evaluate((wood) => { const f = window.__farm.farm; f.state.plots[0] = null; f.plant(0, wood, { free: true }); f.state.plots[0].plantedAt -= 60 * 60 * 1000; window.__farm.tick(); }, wood);
  await pg.click('.plot[data-i="0"]');
  await pg.click('[data-act="harvest"]');
  await pg.waitForFunction(() => window.__harvest && window.__harvest.running);
  await pg.waitForTimeout(300);
}
/* Three hard swings from the left at height y, straight into the model, for a deep notch. */
const notch = (pg, y) => pg.evaluate((y) => {
  const g = window.__harvest.game; let t = 0;
  for (let k = 0; k < 3; k++) {
    const w = g.trunk.widthAt(y) / 2;
    g.pointerDown(-(w + 0.5), y, t);
    for (let i = 1; i <= 10; i++) { t += 0.016; g.pointerMove(-(w + 0.5) + 1.5 * i / 10, y, t); }
    g.pointerUp(); t += 0.05;
  }
}, y);
/* Chop at height y until the tree falls, then wait for the log to settle for delimbing. */
async function fell(pg, y, reach, t0) {
  await pg.evaluate(([y, reach, t0]) => {
    const g = window.__harvest.game; let t = t0;
    for (let n = 0; n < 40 && g.phase === "chop"; n++) {
      const w = g.trunk.widthAt(y) / 2;
      g.pointerDown(-(w + 0.5), y, t);
      for (let i = 1; i <= 10; i++) { t += 0.016; g.pointerMove(-(w + 0.5) + reach * i / 10, y, t); }
      g.pointerUp(); t += 0.05;
    }
  }, [y, reach, t0]);
  await pg.waitForFunction(() => window.__harvest.game.phase === "delimb", null, { timeout: 12000 });
}
const d = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

for (const wood of ["oak", "pine", "walnut"]) {
  test(`${wood}: a deep notch is a hole showing the background, not tan wood`, async ({ page: pg }) => {
    await open(pg, wood);
    await notch(pg, 0.9);   // below the lowest branch, so only sky and hills are behind it
    const r = await pg.evaluate(() => {
      const v = window.__harvest, g = v.game, tr = g.trunk, i = tr.sliceAt(0.9), depth = tr.left[i], half = tr.W[i] / 2;
      const canvas = document.getElementById("hcanvas"), ctx = canvas.getContext("2d"), stage = document.getElementById("hstage"), c = v.cam;
      const k = canvas.width / stage.clientWidth;
      const px = (x, y) => [Math.round((stage.clientWidth / 2 + (x - c.x) * c.s) * k), Math.round((stage.clientHeight / 2 - (y - c.y) * c.s) * k)];
      const read = (p) => Array.from(ctx.getImageData(p[0], p[1], 1, 1).data).slice(0, 3);
      const at = {
        hole: px(-half + depth * 0.5, 0.9),          // the middle of the cut-away wood
        deepHole: px(-half + depth * 0.2, 0.9),      // close to the bark line, well inside the hole
        wood: px(-half + depth + 0.2, 0.9),          // solid trunk just beyond the notch
        barkAbove: px(-half + 0.35, 1.75),           // untouched trunk above the notch
        sky: px(-half - 3.2, 1.75),                  // open air well clear of the trunk
      };
      const frame = (opts) => { v.render(0, opts); const out = {}; for (const key in at) out[key] = read(at[key]); return out; };
      // The same frame on two flat backgrounds: a pixel the tree draws is identical on both, a background
      // pixel follows the flat colour, even when the bark is close in colour to the scenery.
      return { depth, half, withTree: frame({ still: true, noParts: true }), without: frame({ still: true, noParts: true, noTree: true }),
        onMagenta: frame({ still: true, noParts: true, flat: "#ff00ff" }), onLime: frame({ still: true, noParts: true, flat: "#00ff00" }) };
    });
    const tan = (p) => [[240, 209, 154], [214, 170, 108], [220, 182, 122], [227, 194, 134]].some((t) => d(p, t) < 40);
    const drawn = (key) => d(r.onMagenta[key], r.onLime[key]) <= 2;
    const background = (key) => d(r.onMagenta[key], r.onLime[key]) > 100;
    expect(r.depth, `the notch is deep (of a ${(r.half * 2).toFixed(2)} wide trunk)`).toBeGreaterThan(0.35);
    expect(d(r.withTree.hole, r.without.hole), `the middle of the notch is the background: rgb(${r.withTree.hole}) vs rgb(${r.without.hole})`).toBeLessThanOrEqual(4);
    expect(d(r.withTree.deepHole, r.without.deepHole), `near the bark line too: rgb(${r.withTree.deepHole})`).toBeLessThanOrEqual(4);
    expect(tan(r.withTree.hole) || tan(r.withTree.deepHole), "no tan in the notch").toBe(false);
    expect(background("sky") && background("hole") && background("deepHole"), "open air reads as background (sky and the notch)").toBe(true);
    expect(drawn("wood"), `solid wood beside the notch is drawn: rgb(${r.withTree.wood})`).toBe(true);
    expect(drawn("barkAbove"), `bark above the notch is drawn: rgb(${r.withTree.barkAbove})`).toBe(true);
  });
}

test("the notch edge is a thin pale line, never a tan fill", async ({ page: pg }) => {
  await open(pg, "oak");
  await notch(pg, 0.9);
  const r = await pg.evaluate(() => {
    const v = window.__harvest, g = v.game;
    v.render(0, { still: true, noParts: true });
    const canvas = document.getElementById("hcanvas"), ctx = canvas.getContext("2d"), stage = document.getElementById("hstage"), c = v.cam;
    const k = canvas.width / stage.clientWidth, i = g.trunk.sliceAt(0.9), half = g.trunk.W[i] / 2;
    const x0 = Math.round((stage.clientWidth / 2 + (-half - 0.1 - c.x) * c.s) * k), x1 = Math.round((stage.clientWidth / 2 + (half + 0.1 - c.x) * c.s) * k);
    const y0 = Math.round((stage.clientHeight / 2 - (1.5 - c.y) * c.s) * k), y1 = Math.round((stage.clientHeight / 2 - (0.3 - c.y) * c.s) * k);
    const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let tanN = 0;
    for (let p = 0; p < data.length; p += 4) { const R = data[p], G = data[p + 1], B = data[p + 2]; if (R > 200 && G > 160 && B > 100 && B < 190 && R - B > 45) tanN++; }
    return { tanN, notchArea: g.trunk.left[i] * c.s * k * c.s * k };   // roughly depth x 1 unit
  });
  expect(r.tanN, `tan pixels near the notch (a notch is about ${Math.round(r.notchArea)} px)`).toBeLessThan(r.notchArea * 0.12);
});

for (const [label, off] of [["steep", Math.PI / 2], ["shallow", 0.3]]) {
  test(`delimb with ${label} real swipes: the leader comes off and the counter hits 0 as the saw starts`, async ({ page: pg }) => {
    test.setTimeout(120_000);
    await open(pg, "oak");
    await fell(pg, 1.3, 1.5, 0);
    await pg.waitForTimeout(600);
    expect(await pg.evaluate(() => window.__harvest.game.limbs.some((l) => l.b.leader)), "the crown leader is among the limbs").toBe(true);
    let swipes = 0;
    while (swipes < 90) {
      const t = await pg.evaluate((off) => {
        const v = window.__harvest, g = v.game;
        if (g.phase !== "delimb") return null;
        const open = g.limbs.filter((l) => g.limbsLeft() && !g.limbClean(l));
        const l = open.find((x) => x.b.leader) || open[0];   // prefer the leader while it stands
        const s = Math.min(l.stub * 0.9, 0.14), p = g._pointAt(l, s), a = g._pointAt(l, s + 0.1), b = g._pointAt(l, Math.max(0, s - 0.1));
        const ang = Math.atan2(a.y - b.y, a.x - b.x) + off;
        const stage = document.getElementById("hstage").getBoundingClientRect(), c = v.cam;
        const sc = (x, y) => [stage.left + stage.width / 2 + (x - c.x) * c.s, stage.top + stage.height / 2 - (y - c.y) * c.s];
        return { A: sc(p.x - Math.cos(ang) * 0.5, p.y - Math.sin(ang) * 0.5), B: sc(p.x + Math.cos(ang) * 0.5, p.y + Math.sin(ang) * 0.5) };
      }, off);
      if (!t) break;
      await pg.mouse.move(t.A[0], t.A[1]); await pg.mouse.down();
      for (let i = 1; i <= 7; i++) { await pg.mouse.move(t.A[0] + (t.B[0] - t.A[0]) * i / 7, t.A[1] + (t.B[1] - t.A[1]) * i / 7); await pg.waitForTimeout(12); }
      await pg.mouse.up(); await pg.waitForTimeout(40);
      swipes++;
      // the counter and the phase agree after every swipe, and the screen shows the counter
      const s = await pg.evaluate(() => ({ left: window.__harvest.game.limbsLeft(), phase: window.__harvest.game.phase }));
      expect(s.left === 0, `after swipe ${swipes}: ${s.left} limbs left in phase ${s.phase}`).toBe(s.phase !== "delimb");
      await pg.waitForTimeout(120);
      if (s.phase === "delimb") await expect(pg.locator("#hLimbs"), `after swipe ${swipes} the screen shows the count`).toHaveText(String(s.left));
    }
    const end = await pg.evaluate(() => ({ phase: window.__harvest.game.phase, left: window.__harvest.game.limbsLeft(), leader: window.__harvest.game.limbs.find((l) => l.b.leader).stub }));
    expect(end, `reached the saw after ${swipes} swipes`).toMatchObject({ phase: "saw", left: 0 });
    expect(end.leader, "the leader was cut").toBeLessThanOrEqual(0.32);
    await expect(pg.locator("#hLimbs"), "the counter reads 0 once the saw starts").toHaveText("0");
  });
}

for (const wood of ["oak", "walnut"]) {
  test.describe(() => {
    test.use({ viewport: { width: 412, height: 860 } });
    test(`${wood}: a stub cut halfway is bare, its leaves come off with the cut`, async ({ page: pg }) => {
      await open(pg, wood);
      await fell(pg, 1.4, 1.6, 100);
      await pg.waitForTimeout(1200);
      // leaf green on the stage: a pixel much greener than it is red or blue
      const green = () => pg.evaluate(() => {
        const c = [...document.querySelectorAll("#harvestScreen canvas")].find((e) => e.width > 0), g = c.getContext("2d"), d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i + 1] > d[i] + 30 && d[i + 1] > d[i + 2] + 30 && d[i + 1] > 90) n++;
        return n;
      });
      const before = await green();
      const cut = await pg.evaluate(() => { const g = window.__harvest.game; let t = 200, n = 0;
        for (const l of g.limbs.slice()) { if (!l.alive || l.stub < 0.8) continue; const s = l.stub * 0.55;
          const p = g._pointAt(l, s), a = g._pointAt(l, s + 0.1), q = g._pointAt(l, Math.max(0, s - 0.1));
          let tx = a.x - q.x, ty = a.y - q.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
          for (let rep = 0; rep < 3; rep++) { g.pointerDown(p.x - ty * 0.5, p.y + tx * 0.5, t);
            for (let k = 1; k <= 6; k++) { t += 0.016; g.pointerMove(p.x - ty * 0.5 + ty * k / 6, p.y + tx * 0.5 - tx * k / 6, t); } g.pointerUp(); t += 0.05; }
          n++; }
        return { n, stubs: g.limbs.filter((l) => l.stub > 0.3).length }; });
      await pg.waitForTimeout(3000);   // the cut-off limbs and the falling leaves clear
      expect(cut.n >= 3 && cut.stubs >= 3, `${cut.n} limbs cut halfway, ${cut.stubs} stubs left on the log`).toBe(true);
      expect(await green(), `the stubs are bare (leaf green was ${before})`).toBeLessThan(before * 0.08);
    });
  });
}
