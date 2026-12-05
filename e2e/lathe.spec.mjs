// The lathe, in a real page (ported from the lathe half of tests/e2e.mjs, issue #56).
// Presses below the log, nudges up, holds, and checks the cut lands where the finger is, is
// DRAWN under the finger (catches a mirrored view), and the finger never went over the wood.
// On the test clock a held push cuts the same depth on any machine.
import { test, expect, gameUrl, tick } from "./game.mjs";

test.use({ viewport: { width: 1100, height: 760 } });
test.describe.configure({ timeout: 90_000 });   // software 3D is slow on CI runners

// the game is offline: any request off the page is a bug (reported with the page errors)
test.beforeEach(async ({ page, errors }) => {
  page.on("request", (r) => { if (!/^(file|data|blob|about):/.test(r.url())) errors.push("network request " + r.url()); });
});

async function open(page, kind) {
  await page.goto(gameUrl("tutorial=off&testclock"));
  await page.waitForFunction(() => window.__lathe && window.__lathe.views && window.__lathe.views.current && window.__lathe.advance);
  await page.evaluate((k) => { const S = window.__lathe; k === "2d" ? S.views.use2D() : S.views.use3D(); }, kind);
  await tick(page, 0.3);
  test.skip(await page.evaluate(() => window.__lathe.views.current.kind) !== kind, "3D unavailable in this browser");
}
const fresh = (page) => page.evaluate(() => window.Lathe.mountBlank(null));

async function carve(page, t, opts = {}) {
  const info = await page.evaluate((t) => {
    const S = window.__lathe, v = S.views.current, lay = v.layout();
    const rect = document.getElementById("stage").getBoundingClientRect();
    return { x: rect.left + lay.left + t * (lay.right - lay.left), woodBottom: rect.top + lay.cy + lay.rPx, stageBottom: rect.bottom };
  }, t);
  const y0 = Math.min(info.stageBottom - 30, info.woodBottom + 70); // well below the wood
  await page.mouse.move(info.x, y0);
  await page.mouse.down();
  const push = opts.push ?? 40, steps = 12;
  let minY = y0;
  for (let i = 1; i <= steps; i++) { const y = y0 - (push * i) / steps; minY = Math.min(minY, y); await page.mouse.move(info.x, y); await tick(page, 0.025); }
  await tick(page, (opts.hold ?? 1200) / 1000);
  await page.mouse.up();
  await tick(page, 0.06);
  return { ...info, minY };
}

const measure = (page) => page.evaluate(() => {
  const S = window.__lathe, w = S.work, n = w.radius.length, v = S.views.current;
  let m = 0, mi = 0, best = -1, bi = 0;
  for (let i = 0; i < n; i++) { const d = w.baseRadius[i] - w.radius[i]; m += d; mi += d * i; if (d > best) { best = d; bi = i; } }
  const rect = document.getElementById("stage").getBoundingClientRect();
  return { centreT: mi / m / (n - 1), depth: best, drawnX: rect.left + v.sliceToScreenX(bi) };
});

async function fullPush(page, t) {
  await fresh(page);
  const c = await carve(page, t, { hold: 3000 });   // a full pass at the default RPM takes a couple of seconds
  const m = await measure(page);
  expect(Math.abs(m.centreT - t), `cut at t=${m.centreT.toFixed(3)}, finger at t=${t}`).toBeLessThan(0.02);
  expect(Math.abs(m.drawnX - c.x), `deepest point drawn at x=${m.drawnX.toFixed(0)}, finger x=${c.x.toFixed(0)}`).toBeLessThan(18);
  expect(c.minY, "the finger stayed below the wood").toBeGreaterThan(c.woodBottom);
  // the stock motor is weak on purpose (shop.js LINES.motor): a 3 s full push cuts about 7 mm
  expect(m.depth > 0.1 && m.depth <= 0.36 + 1e-6, `a 40px nudge and hold cut ${(m.depth * 40).toFixed(1)} mm`).toBe(true);
  return m.depth;
}

test("3D view: draws and cuts where the finger is (smoke test; 2D gets every check)", async ({ page }) => {
  await open(page, "3d");
  await fullPush(page, 0.25);
});

test.describe("2D view", () => {
  test("cuts land and are drawn under the finger, left and right", async ({ page }) => {
    await open(page, "2d");
    for (const t of [0.25, 0.75]) await test.step(`t=${t}`, () => fullPush(page, t));
  });

  test("a light nudge cuts far less than a full push", async ({ page }) => {
    await open(page, "2d");
    const full = await fullPush(page, 0.25);
    await fresh(page);
    await carve(page, 0.5, { push: 10, hold: 1200 });
    const shallow = (await measure(page)).depth;
    expect(shallow > 0.005 && shallow < 0.15, `a 10px nudge cut a shallow ${(shallow * 40).toFixed(1)} mm`).toBe(true);
    expect(shallow, `far less than a full push (${(full * 40).toFixed(1)} mm)`).toBeLessThan(full / 2);
  });

  test("the RPM slider sets how fast wood comes off", async ({ page }) => {
    await open(page, "2d");
    const byRpm = {};
    for (const rpm of [300, 2400]) {
      await page.evaluate((v) => { const el = document.getElementById("rpm"); el.value = String(v); el.dispatchEvent(new Event("input")); }, rpm);
      await fresh(page);
      await carve(page, 0.5, { hold: 900 });
      byRpm[rpm] = (await measure(page)).depth;
    }
    expect(byRpm[300], "300 RPM cuts").toBeGreaterThan(0);
    expect(byRpm[2400], `2400 RPM cuts over twice as deep (${(byRpm[300] * 40).toFixed(1)} vs ${(byRpm[2400] * 40).toFixed(1)} mm)`).toBeGreaterThan(byRpm[300] * 2);
  });

  test("sanding smooths the gouge marks, throws dust that thins, and wears paint without stripping it", async ({ page }) => {
    await open(page, "2d");
    await fresh(page);
    await page.click("#tipGouge");
    await carve(page, 0.5, { hold: 900 });
    const mid = await page.evaluate(() => Math.round(0.5 * (window.__lathe.work.rough.length - 1)));
    const afterCut = await page.evaluate((i) => ({ rough: window.__lathe.work.rough[i], r: Array.from(window.__lathe.work.radius) }), mid);
    expect(Math.abs(afterCut.rough - 0.55), `the gouge leaves its marks (rough ${afterCut.rough.toFixed(2)})`).toBeLessThan(0.1);
    // some paint and a sheen on it, to see the pad wear them
    await page.evaluate(() => { const S = window.__lathe; for (let k = 0; k < 90; k++) { S.coat.brush(0.5, 1, "brush", "crimson", 1 / 60); S.coat.spray(0.5, 1, 1 / 60); } });
    const painted = await page.evaluate((i) => ({ coat: window.__lathe.coat.coat[i], gloss: window.__lathe.coat.gloss[i] }), mid);
    await expect(page.locator("#tipSand"), "the sandpaper is on the rack from the start").toBeVisible();
    await page.click("#tipSand");
    expect(await page.evaluate(() => window.__lathe.tip)).toBe("sand");
    await expect(page.locator("#statDepth").locator("xpath=.."), "picking it switches the stat").toContainText("SMOOTH HERE");

    const info = await page.evaluate(() => { const S = window.__lathe, v = S.views.current, lay = v.layout(), rect = document.getElementById("stage").getBoundingClientRect(); return { x: rect.left + lay.left + 0.5 * (lay.right - lay.left), y: Math.min(rect.bottom - 30, rect.top + lay.cy + lay.rPx + 70) }; });
    await page.mouse.move(info.x, info.y); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(info.x, info.y - 30 * i / 12); await tick(page, 0.025); }
    // frame by frame: particles only age when a frame is drawn. The dust is random, so compare the
    // busiest moment of the first second with the average over the last half second.
    const sample = (n) => page.evaluate((n) => { const out = []; for (let i = 0; i < n; i++) { window.__lathe.advance(1 / 60); out.push(window.__lathe.views.current.dustCount()); } return out; }, n);
    const counts = (await sample(50)).concat(await sample(150));
    const dustRough = Math.max(...counts.slice(0, 60));
    const dustSmooth = counts.slice(170).reduce((a, b) => a + b, 0) / 30;
    await page.mouse.up(); await tick(page, 0.06);

    const sanded = await page.evaluate((i) => ({ rough: window.__lathe.work.rough[i], r: Array.from(window.__lathe.work.radius), coat: window.__lathe.coat.coat[i], gloss: window.__lathe.coat.gloss[i], smooth: window.__lathe.smoothHere() }), mid);
    expect(dustRough, "sanding rough wood throws dust").toBeGreaterThan(4);
    expect(dustSmooth, "and the dust thins as it gets smooth").toBeLessThan(dustRough);
    expect(sanded.rough < afterCut.rough - 0.1 && sanded.rough >= 0.35 - 1e-6, `smoothed to 80 grit's floor (${afterCut.rough.toFixed(2)} to ${sanded.rough.toFixed(2)})`).toBe(true);
    expect(sanded.r.every((v, i) => v <= afterCut.r[i] + 1e-6), "sanding never builds wood up").toBe(true);
    const took = Math.max(...sanded.r.map((v, i) => afterCut.r[i] - v)) * 40;
    expect(took > 0 && took < 0.6, `it takes only a hair of wood (${took.toFixed(2)} mm)`).toBe(true);
    expect(sanded.coat > 0.02 && sanded.coat < painted.coat * 0.8 && sanded.gloss < painted.gloss * 0.5,
      `paint wears but is not stripped (coat ${painted.coat.toFixed(2)} to ${sanded.coat.toFixed(2)}, gloss ${painted.gloss.toFixed(2)} to ${sanded.gloss.toFixed(2)})`).toBe(true);
    const stat = (await page.locator("#statDepth").textContent()).trim();
    expect(stat, "the stat reads SMOOTH as a percentage").toMatch(/^\d+%$/);
    expect(Math.abs(parseInt(stat, 10) - Math.round(sanded.smooth * 100))).toBeLessThanOrEqual(1);
    await page.click("#tipGouge");
    await expect(page.locator("#statDepth").locator("xpath=.."), "back on the gouge it reads CUT DEPTH").toContainText("CUT DEPTH HERE");
  });
});
