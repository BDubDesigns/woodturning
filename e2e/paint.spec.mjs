// Paint and finish, in a real page, both views (ported from tests/e2e-paint.mjs, issue #56).
// Drives the real UI with real pointer strokes (press below the log, nudge up, hold, like
// cutting): paint lands where the finger is, in the right colour, in the model and on screen;
// pressure builds the coat; the spray builds gloss and the lit piece really gets brighter;
// cutting takes the paint away; UNDO takes off only its own layer; no em or en dashes; a phone fits.
import { test, expect, gameUrl, tick } from "./game.mjs";

test.use({ viewport: { width: 1100, height: 760 } });
// real strokes in software-rendered 3D are slow on CI runners (the sweep test alone is ~30 s there)
test.describe.configure({ timeout: 120_000 });

const BANDED = { name: "Test bands", segments: [{ a: 0, b: 0.5, paint: "crimson" }, { a: 0.5, b: 1, paint: "cobalt" }], sheen: "gloss" };

/* A fresh player on the lathe in `kind` view, a fresh practice blank, cut mode. Skips when 3D is unavailable. */
async function open(page, kind) {
  await page.goto(gameUrl("tutorial=off&testclock"));
  await page.waitForFunction(() => window.__lathe && window.__lathe.views && window.__lathe.views.current);
  await tick(page, 0.4);
  await page.evaluate((k) => { const S = window.__lathe; k === "2d" ? S.views.use2D() : S.views.use3D(); }, kind);
  await tick(page, 0.3);
  test.skip(await page.evaluate(() => window.__lathe.views.current.kind) !== kind, "3D unavailable in this browser");
  await page.click("#modeCut");
  await page.evaluate(() => window.Lathe.mountBlank(null));
  const N = await page.evaluate(() => window.__lathe.coat.coat.length);
  return (t) => Math.round(t * (N - 1));    // idx: slice under a position t along the piece
}

/* Press below the log at t, nudge up, hold, release. Works for every tool. */
async function stroke(page, t, opts = {}) {
  const info = await page.evaluate((t) => {
    const S = window.__lathe, v = S.views.current, lay = v.layout();
    const rect = document.getElementById("stage").getBoundingClientRect();
    return { x: rect.left + lay.left + t * (lay.right - lay.left), woodBottom: rect.top + lay.cy + lay.rPx, stageBottom: rect.bottom };
  }, t);
  const y0 = Math.min(info.stageBottom - 30, info.woodBottom + 70);
  await page.mouse.move(info.x, y0);
  await page.mouse.down();
  const push = opts.push ?? 40, steps = 12;
  let minY = y0;
  for (let i = 1; i <= steps; i++) { const y = y0 - (push * i) / steps; minY = Math.min(minY, y); await page.mouse.move(info.x, y); await tick(page, 0.025); }
  if (opts.to != null) {   // then sweep along the log, slowly
    const x1 = info.x + (opts.to - t) * (await page.evaluate(() => { const l = window.__lathe.views.current.layout(); return l.right - l.left; }));
    const n = 14;
    for (let i = 1; i <= n; i++) { await page.mouse.move(info.x + ((x1 - info.x) * i) / n, y0 - push); await tick(page, (opts.sweepMs ?? 900) / n / 1000); }
  }
  await tick(page, (opts.hold ?? 900) / 1000);
  await page.mouse.up();
  await page.mouse.move(40, 740);          // park the mouse off the stage so the tool is not hovering
  await tick(page, 0.08);
  return { ...info, minY };
}

/* Mean colour and 99th percentile luminance of a patch of the real, rendered page. */
async function look(page, cx, cy, hw, hh) {
  const clip = { x: Math.max(0, Math.round(cx - hw)), y: Math.max(0, Math.round(cy - hh)), width: Math.round(hw * 2), height: Math.round(hh * 2) };
  const buf = await page.screenshot({ clip, timeout: 120000 });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, lums = [];
    let r = 0, gg = 0, b = 0, n = 0, pale = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++;
      lums.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      if (d[i] > 150 && d[i + 2] > 0.72 * d[i]) pale++;   // near-white: wood and paint are warm or saturated, a reflection of light is not
    }
    lums.sort((a, b2) => a - b2);
    return { r: r / n, g: gg / n, b: b / n, p99: lums[Math.floor(lums.length * 0.99)], pale };
  }, buf.toString("base64"));
}
/* Where on the real page a position t along the piece is drawn (x) and its axis height (y). */
const onScreen = (page, t) => page.evaluate((t) => {
  const S = window.__lathe, v = S.views.current, lay = v.layout();
  const rect = document.getElementById("stage").getBoundingClientRect();
  return { x: rect.left + v.sliceToScreenX(Math.round(t * (S.coat.coat.length - 1))), y: rect.top + lay.cy, rPx: lay.rPx };
}, t);
const model = (page) => page.evaluate(() => {
  const S = window.__lathe, c = S.coat;
  return { coat: Array.from(c.coat), gloss: Array.from(c.gloss), color: Array.from(c.color), match: S.match(), mode: S.mode };
});
/* The two bands of BANDED laid straight into the model: crimson left, cobalt right. The 3D view
   repaints at most every other frame and the test clock draws one frame per advance, so draw two. */
const paintBands = async (page) => { await page.evaluate(() => {
  const S = window.__lathe, P = window.Lathe.Paint, c = S.coat, n = c.coat.length;
  for (let i = 0; i < n; i++) { c.coat[i] = 1; c.color.set(P.PALETTE[i < n / 2 ? "crimson" : "cobalt"].rgb, i * 3); }
  c.version++;
}); await tick(page, 1 / 60); await tick(page, 1 / 60); };
// The readouts (match %, sheen meter) refresh on a throttled tick and can be a few frames behind.
const settled = (page, fn) => page.waitForFunction(fn, null, { timeout: 15000 });
const visible = (page, sel) => page.locator(sel).isVisible();

for (const kind of ["3d", "2d"]) {
  test.describe(`${kind.toUpperCase()} view`, () => {
    test("each mode shows its own tools; the palette is the spec paints, the spec's marked", async ({ page }) => {
      await open(page, kind);
      expect([await visible(page, "#toolsCut"), await visible(page, "#toolsPaint"), await visible(page, "#specBar")], "cut mode: chisels only").toEqual([true, false, false]);
      await page.click("#modePaint");
      await tick(page, 0.4);
      expect([await visible(page, "#toolsPaint"), await visible(page, "#specBar"), await visible(page, "#toolsCut"), await visible(page, "#profileBar")], "paint mode: brush, palette and spec card").toEqual([true, true, false, false]);
      const palette = await page.evaluate(() => Object.keys(window.Lathe.Paint.PALETTE));
      const swatches = await page.locator(".swatch").evaluateAll((els) => els.map((e) => e.dataset.color));
      expect(swatches.sort(), "the palette offers exactly the spec paints").toEqual([...palette].sort());
      expect(await page.locator(".swatch:not([hidden])").evaluateAll((els) => els.length === 9 && els.every((e) => e.getBoundingClientRect().width >= 34 && e.getBoundingClientRect().height >= 34)), "the nine everyday swatches show, finger-sized").toBe(true);
      await expect(page.locator(".swatch[hidden]"), "the extra colours wait until an order needs one").toHaveCount(palette.length - 9);
      await page.evaluate(() => window.__lathe.setSpec({ name: "Two tone", kind: "twotone", sheen: "gloss", segments: [{ a: 0, b: 0.5, paint: "blush" }, { a: 0.5, b: 1, paint: "mint" }] }));
      const ex = await page.locator(".swatch:not([hidden])").evaluateAll((els) => ({ n: els.length, ok: els.every((e) => e.getBoundingClientRect().width >= 34 && e.getBoundingClientRect().height >= 34), extra: els.filter((e) => ["blush", "mint"].includes(e.dataset.color)).length }));
      expect(ex, "a spec in blush and mint shows those two as well, still finger-sized").toEqual({ n: 11, ok: true, extra: 2 });
      await page.evaluate((s) => window.__lathe.setSpec(s), BANDED);
      expect(await page.locator(".swatch.needed").evaluateAll((els) => els.map((e) => e.dataset.color).sort()), "the swatches the spec needs are marked").toEqual(["cobalt", "crimson"]);
      await expect(page.locator("#specName"), "the spec card names the spec").toHaveText("Test bands");
      await expect(page.locator("#specSheen"), "and says what sheen it wants").toContainText(/gloss/i);
    });

    test("the brush paints where the finger is, in its colour, in the model and on screen", async ({ page }) => {
      const idx = await open(page, kind);
      await page.click("#modePaint");
      await tick(page, 0.4);
      await page.evaluate((s) => window.__lathe.setSpec(s), BANDED);
      const m0 = (await model(page)).match.total;
      await page.click('.swatch[data-color="crimson"]');
      await expect(page.locator('.swatch[data-color="crimson"]'), "picking a swatch selects it").toHaveAttribute("aria-pressed", "true");
      const s1 = await stroke(page, 0.25);
      const m = await model(page);
      let a = 0, b2 = 0; m.coat.forEach((v, i) => { a += v; b2 += v * i; });
      expect(Math.abs(b2 / a / (m.coat.length - 1) - 0.25), "paint centred under the finger at t=0.25").toBeLessThan(0.02);
      expect(m.coat[idx(0.25)], "the coat under the finger").toBeGreaterThan(0.8);
      expect([m.coat[idx(0.75)], m.coat[idx(0.6)]], "no paint away from the brush").toEqual([0, 0]);
      expect(s1.minY, "the finger stayed below the wood").toBeGreaterThan(s1.woodBottom);
      const [r, g, b] = m.color.slice(idx(0.25) * 3, idx(0.25) * 3 + 3);
      expect(r > 0.6 && g < 0.35 && b < 0.3, `the colour laid is crimson (${[r, g, b].map((v) => v.toFixed(2))})`).toBe(true);
      const here = await onScreen(page, 0.25), there = await onScreen(page, 0.75);
      const px = await look(page, here.x, here.y - here.rPx * 0.1, 8, 8), bare = await look(page, there.x, there.y - there.rPx * 0.1, 8, 8);
      // crimson is red with little green (g/r 0.2 in 3D, 0.4 in the flat view); bare wood is orange-brown (g/r 0.5 to 0.8)
      expect(px.r > 60 && px.g < px.r * 0.45 && px.b < px.r * 0.45, `drawn red under the finger (rgb ${px.r.toFixed(0)},${px.g.toFixed(0)},${px.b.toFixed(0)})`).toBe(true);
      expect(bare.g > bare.r * 0.46 && bare.b < bare.r, `the far end still bare wood (rgb ${bare.r.toFixed(0)},${bare.g.toFixed(0)},${bare.b.toFixed(0)})`).toBe(true);
      expect((await model(page)).match.total, "the match score went up").toBeGreaterThan(m0);
      await settled(page, () => Number(document.getElementById("specMatch").textContent) === Math.round(window.__lathe.match().total * 100));
    });

    test("pressure: a light nudge lays less paint than a firm one", async ({ page }) => {
      const idx = await open(page, kind);
      await page.click("#modePaint");
      await page.click('.swatch[data-color="crimson"]');
      await stroke(page, 0.25, { push: 40, hold: 450 });
      const firm = (await model(page)).coat[idx(0.25)];
      await page.evaluate(() => window.Lathe.mountBlank(null));
      await stroke(page, 0.25, { push: 9, hold: 450 });
      const light = (await model(page)).coat[idx(0.25)];
      expect(light > 0.01 && light < firm - 0.1, `a light nudge lays ${light.toFixed(2)}, a firm one ${firm.toFixed(2)}`).toBe(true);
    });

    test("sweeps lay even bands, a second pass builds them up, and the liner draws a thin line", async ({ page }) => {
      const idx = await open(page, kind);
      await page.click("#modePaint");
      await page.evaluate((s) => window.__lathe.setSpec(s), BANDED);
      await page.click('.swatch[data-color="crimson"]');
      await stroke(page, 0.05, { to: 0.45, sweepMs: 3600, hold: 100 });
      await page.click('.swatch[data-color="cobalt"]');
      await stroke(page, 0.55, { to: 0.95, sweepMs: 3600, hold: 100 });
      let m = await model(page);
      expect(m.coat[idx(0.3)] > 0.5 && m.coat[idx(0.75)] > 0.5, `an even band (${m.coat[idx(0.3)].toFixed(2)} and ${m.coat[idx(0.75)].toFixed(2)} mid-band)`).toBe(true);
      const cr = m.color.slice(idx(0.3) * 3, idx(0.3) * 3 + 3), cb = m.color.slice(idx(0.75) * 3, idx(0.75) * 3 + 3);
      expect(cr[0] > cr[2] + 0.3 && cb[2] > cb[0] + 0.3, "red band on the left, blue band on the right").toBe(true);
      // a first pass can leave wood showing through; go back over each band, as a player does
      await page.click('.swatch[data-color="crimson"]');
      await stroke(page, 0.45, { to: 0.05, sweepMs: 3600, hold: 100 });
      await page.click('.swatch[data-color="cobalt"]');
      await stroke(page, 0.95, { to: 0.55, sweepMs: 3600, hold: 100 });
      m = await model(page);
      expect(m.coat[idx(0.3)] > 0.7 && m.coat[idx(0.75)] > 0.7, `a second pass builds the coat up (${m.coat[idx(0.3)].toFixed(2)} and ${m.coat[idx(0.75)].toFixed(2)})`).toBe(true);
      expect(m.match.color, "a good share of the spec's colour is matched").toBeGreaterThan(0.4);
      await page.click("#brushLiner");
      await page.click('.swatch[data-color="ivory"]');
      const before = (await model(page)).coat.slice();
      await stroke(page, 0.5, { hold: 700 });
      const after = (await model(page)).coat;
      let lined = 0; for (let i = 0; i < after.length; i++) if (after[i] > before[i] + 0.5) lined++;
      expect(lined >= 2 && lined <= 12, `the liner lays a thin line (${lined} slices wide)`).toBe(true);
    });

    test("the spray builds gloss where aimed, the lit piece shines on screen, and a full spray matches gloss", async ({ page }) => {
      const idx = await open(page, kind);
      await page.evaluate((s) => window.__lathe.setSpec(s), BANDED);
      await paintBands(page);
      // look at the cobalt band in paint mode, where the lamp is off, before and after spraying
      const T = 0.7;
      await page.click("#modePaint");
      await tick(page, 0.5);
      const pre = await onScreen(page, T);
      const litSpot = [pre.x, pre.y - pre.rPx * 0.25, 45, pre.rPx * 0.4];   // inside the blank, clear of the tool rest
      const litBefore = await look(page, ...litSpot);
      await page.click("#modeFinish");
      await tick(page, 0.4);
      expect([await visible(page, "#toolsFinish"), await visible(page, "#specBar"), await visible(page, "#toolsPaint")], "finish mode: spray bottle and spec card").toEqual([true, true, false]);
      await settled(page, () => document.getElementById("glossName").textContent === "Matte");
      await stroke(page, T, { hold: 1600 });
      let m = await model(page);
      expect(m.gloss[idx(T)], "spray builds gloss where it is aimed").toBeGreaterThan(0.3);
      expect(m.gloss[idx(T)] > m.gloss[idx(T) + 25] && m.gloss[idx(0.95)] === 0, "and not where it is not").toBe(true);
      await settled(page, () => parseFloat(document.getElementById("glossFill").style.width) > 3);
      await page.click("#modePaint");
      await tick(page, 0.9);
      const litAfter = await look(page, ...litSpot);
      expect(litAfter.pale > litBefore.pale + 20 && litAfter.p99 > litBefore.p99 + 25,
        `the finished wood catches the light (white glints ${litBefore.pale} to ${litAfter.pale}, bright end ${litBefore.p99.toFixed(0)} to ${litAfter.p99.toFixed(0)})`).toBe(true);
      await page.click("#modeFinish");
      await tick(page, 0.4);
      await page.evaluate(() => { const S = window.__lathe; for (let p = 0; p < 24; p++) for (let k = 0; k <= 60; k++) S.coat.spray(p % 2 ? 1 - k / 60 : k / 60, 1, 1 / 60); });
      await tick(page, 0.3);
      m = await model(page);
      expect(m.match.finish > 0.9 && m.match.sheen === "gloss", `a fully sprayed piece matches a gloss spec (${(m.match.finish * 100).toFixed(0)}%)`).toBe(true);
      await settled(page, () => document.getElementById("glossName").textContent === "Gloss");
      await settled(page, () => !!document.querySelector("#specSheen.ok"));
    });

    test("cutting takes the paint and finish off; a fresh blank is bare", async ({ page }) => {
      const idx = await open(page, kind);
      await paintBands(page);
      await page.evaluate(() => { const S = window.__lathe; S.coat.gloss.fill(0.6); S.coat.version++; });
      await page.click("#modePaint");
      await page.click("#modeCut");
      await tick(page, 0.4);
      expect([await visible(page, "#toolsCut"), await visible(page, "#profileBar"), await visible(page, "#specBar")], "back to cut mode: chisels and profile strip").toEqual([true, true, false]);
      expect((await model(page)).coat[idx(0.25)], "still painted after switching modes").toBeGreaterThan(0.5);
      await stroke(page, 0.25, { hold: 1200 });
      const m = await model(page);
      expect([m.coat[idx(0.25)], m.gloss[idx(0.25)]], "cutting the wood takes the paint and finish off").toEqual([0, 0]);
      expect(m.coat[idx(0.75)], "paint is untouched away from the cut").toBeGreaterThan(0.5);
      await page.evaluate(() => window.Lathe.mountBlank(null));
      const f = await model(page);
      expect(f.coat.every((v) => v === 0) && f.gloss.every((v) => v === 0), "a fresh practice blank is bare").toBe(true);
    });

    test("NEW SPEC rolls different specs, each asking only for palette paints, marked on the card", async ({ page }) => {
      await open(page, kind);
      await page.click("#modePaint");
      await tick(page, 0.3);
      const swatches = await page.locator(".swatch").evaluateAll((els) => els.map((e) => e.dataset.color));
      const names = new Set();
      for (let i = 0; i < 12; i++) {
        await page.click("#specNewBtn");
        const spec = await page.evaluate(() => window.__lathe.spec);
        names.add(JSON.stringify(spec.segments) + spec.sheen);
        const marked = await page.locator(".swatch.needed").evaluateAll((els) => els.map((e) => e.dataset.color).sort());
        const want = [...new Set(spec.segments.map((s) => s.paint).filter(Boolean))].sort();
        expect(marked, "the card marks the paints the spec asks for").toEqual(want);
        for (const k of want) expect(swatches, "only paints the palette has").toContain(k);
      }
      expect(names.size, "different specs in 12 rolls").toBeGreaterThan(3);
    });
  });
}

test.describe("2D view", () => {
  for (const mode of ["paint", "finish"]) {
    test(`${mode === "paint" ? "painting" : "spraying"} shows where on the piece, on the spec strip`, async ({ page }) => {
      await open(page, "2d");
      // the amber line, anywhere within a few pixels of t: in finish mode it is only 1 px wide, and the
      // spray's t can sit a pixel or two off where the finger is (one exact pixel made this flaky in CI)
      const markerAt = (t) => page.evaluate((t) => {
        const c = document.getElementById("specCanvas"), g = c.getContext("2d"), x0 = Math.round(t * c.width), y = Math.floor(c.height * 0.25);
        const d = g.getImageData(Math.max(0, x0 - 6), y, 13, 1).data;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 130 && d[i + 1] < 190 && d[i + 2] < 110) return true;
        return false;
      }, t);
      await page.evaluate((s) => window.__lathe.setSpec(s), BANDED);   // crimson and cobalt: no band reads as amber
      await page.click(mode === "paint" ? "#modePaint" : "#modeFinish");
      await tick(page, 0.2);
      const info = await page.evaluate(() => { const S = window.__lathe, l = S.views.current.layout(), r = document.getElementById("stage").getBoundingClientRect();
        return { x: r.left + l.left + 0.3 * (l.right - l.left), y: Math.min(r.bottom - 30, r.top + l.cy + l.rPx + 70) }; });
      await page.mouse.move(info.x, info.y); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(info.x, info.y - 4 * i); await tick(page, 0.03); }
      await tick(page, 0.2);
      const on = await markerAt(0.3), off = await markerAt(0.8);
      await page.mouse.up();
      expect([on, off], "a marker where the tool is, none elsewhere").toEqual([true, false]);
    });
  }

  test("UNDO asks first, and takes off only its own layer", async ({ page }) => {
    await open(page, "2d");
    const layers = () => page.evaluate(() => { const S = window.__lathe; return { r: Array.from(S.work.radius), coat: Array.from(S.coat.coat), gloss: S.coat.avgGloss(), stock: JSON.stringify(S.stock) }; });
    const undo = async (yes) => { await page.click("#newLogBtn"); await page.click(yes ? '#undoOverlay [data-undo="yes"]' : '#undoOverlay [data-undo="no"]'); await tick(page, 0.1); };
    await page.evaluate(() => { const S = window.__lathe; window.Lathe.mountStock({ kind: "log", key: "pine" }) || window.Lathe.mountBlank(null);
      for (let i = 40; i < 200; i++) S.work.radius[i] *= 0.9; S.work.version++; });
    await tick(page, 0.1);
    await page.evaluate(() => { const S = window.__lathe; S.coat.coat.fill(0.9); S.coat.gloss.fill(0.6); S.coat.version++; });
    await tick(page, 0.1);
    const full = await layers();
    await page.click("#modeFinish");
    await page.click("#newLogBtn");
    await expect(page.locator("#undoOverlay"), "UNDO on FINISH asks first").toContainText("Clear the finish?");
    await expect(page.locator("#undoOverlay"), "and says only the finish goes").toContainText("shape and the paint stay");
    await page.click('#undoOverlay [data-undo="no"]');
    let L1 = await layers();
    expect([L1.gloss, L1.coat], "KEEP IT changes nothing").toEqual([full.gloss, full.coat]);
    await undo(true);
    L1 = await layers();
    expect([L1.gloss, L1.coat, L1.r], "UNDO on FINISH: the sheen is off, the paint and the shape stay").toEqual([0, full.coat, full.r]);
    await page.evaluate(() => { const S = window.__lathe; S.coat.gloss.fill(0.6); S.coat.version++; });
    await page.click("#modePaint");
    await undo(true);
    L1 = await layers();
    expect(L1.coat.every((v) => v === 0) && L1.gloss === 0, "UNDO on PAINT: paint and sheen off").toBe(true);
    expect(L1.r, "the shape stays").toEqual(full.r);
    await page.evaluate(() => { const S = window.__lathe; S.coat.coat.fill(0.9); S.coat.gloss.fill(0.6); S.coat.version++; });
    await page.click("#modeCut");
    await page.click("#newLogBtn");
    await expect(page.locator("#undoOverlay"), "UNDO on CUT asks to start the piece over").toContainText("Start this piece over?");
    await page.click('#undoOverlay [data-undo="yes"]');
    await tick(page, 0.1);
    L1 = await layers();
    expect(await page.evaluate(() => window.__lathe.work.removedFraction()), "UNDO on CUT: fresh wood").toBe(0);
    expect(L1.coat.every((v) => v === 0) && L1.gloss === 0, "no paint, no sheen").toBe(true);
    expect(L1.stock, "the same stock stays on the lathe").toBe(full.stock);
  });

  test("no em or en dashes anywhere the player reads", async ({ page }) => {
    await open(page, "2d");
    for (const mode of ["Cut", "Paint", "Finish"]) {
      await page.click("#mode" + mode);
      await tick(page, 0.15);
      const text = await page.evaluate(() => document.body.innerText + "\n" + Array.from(document.querySelectorAll("[title],[aria-label]")).map((e) => (e.title || "") + " " + (e.getAttribute("aria-label") || "")).join("\n"));
      expect(text, `the ${mode.toLowerCase()} screen`).not.toMatch(/[–—]/);
    }
  });

  test("paint and finish fit a phone and leave room to work", async ({ page }) => {
    await open(page, "2d");
    await page.setViewportSize({ width: 420, height: 800 });
    await tick(page, 0.3);
    for (const mode of ["Paint", "Finish"]) {
      await page.click("#mode" + mode);
      await tick(page, 0.5);
      const fit = await page.evaluate(() => {
        const over = document.documentElement.scrollWidth > window.innerWidth + 1;
        const bad = Array.from(document.querySelectorAll("#footer button, footer button, #specBar button, .swatch")).filter((b) => b.offsetParent && (b.getBoundingClientRect().right > window.innerWidth + 1 || b.getBoundingClientRect().left < -1)).length;
        const st = document.getElementById("stage").getBoundingClientRect(), footer = document.querySelector("footer").getBoundingClientRect();
        return { over, bad, stageH: st.height, footerBottom: footer.bottom };
      });
      expect([fit.over, fit.bad], `${mode.toLowerCase()} mode: no sideways scroll, nothing off screen`).toEqual([false, 0]);
      expect(fit.stageH, "room to work").toBeGreaterThanOrEqual(190);
      expect(fit.footerBottom).toBeLessThanOrEqual(801);
    }
  });
});
