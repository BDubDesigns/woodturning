// Vibration while cutting (haptics.js), on the lathe's test clock (ported from tests/e2e-haptics.mjs, #56).
// navigator.vibrate is stubbed to record every call (no motor here; the feel is judged on a real phone):
//  - cutting records patterns, a harder press at a higher RPM gives denser ones; resting records nothing
//  - lifting sends vibrate(0); paint never vibrates; sanding is finer and follows roughness
//  - a catch and DONE send their one-off pulses; leaving the lathe or hiding the page stops it
//  - Vibration off in Settings means no calls at all, and stays off on reload
//  - with navigator.vibrate missing, the Settings row is hidden and nothing throws
import { test, expect, gameUrl, tick } from "./game.mjs";

test.use({ viewport: { width: 400, height: 820 } });

/* Record vibrate() calls (or remove vibrate), then load the lathe with a pine log on. */
async function open(page, { vibrate = true } = {}) {
  await page.addInitScript((vib) => {
    window.__vib = []; window.__vibT = [];   // each call, and when it came (on the lathe's clock)
    if (vib) Navigator.prototype.vibrate = function (p) { window.__vib.push(Array.isArray(p) ? p.slice() : p); window.__vibT.push(window.Game.Haptics.clock()); return true; };
    else delete Navigator.prototype.vibrate;
  }, vibrate);
  await load(page, true);
}
async function load(page, reset) {
  await page.goto(gameUrl("tutorial=off&view=2d&testclock" + (reset ? "&reset" : "")));
  await page.waitForFunction(() => window.__lathe && window.__lathe.views && window.__lathe.views.current && window.Game.Haptics);
  await page.evaluate(() => { window.Lathe.mountStock({ kind: "log", key: "pine" }); window.__lathe.advance(0.2); window.__vib.length = 0; });
}
const calls = (page) => page.evaluate(() => window.__vib.slice());
const clear = (page) => page.evaluate(() => { window.__vib.length = 0; window.__vibT.length = 0; });
/* The pulses that really played: each call cancels whatever was left of the one before. */
const played = (page) => page.evaluate(() => {
  const out = [], v = window.__vib, ts = window.__vibT;
  for (let i = 0; i < v.length; i++) {
    const p = v[i], until = i + 1 < v.length ? ts[i + 1] : Infinity;
    if (!Array.isArray(p)) continue;
    let x = ts[i];
    for (let k = 0; k < p.length; k++) { if (k % 2 === 0 && p[k] > 0 && x < until) out.push({ t: x, ms: p[k] }); x += p[k]; }
  }
  return out;
});
/* Pulses a second, from the mean spacing of the pulses that played. */
const beat = (ps) => ps.length < 2 ? 0 : 1000 * (ps.length - 1) / (ps[ps.length - 1].t - ps[0].t);
const setRpm = (page, rpm) => page.evaluate((rpm) => { const el = document.getElementById("rpm"); el.value = rpm; el.dispatchEvent(new Event("input")); }, rpm);
const pulses = (p) => Array.isArray(p) ? p.filter((v, i) => i % 2 === 0 && v > 0).length : 0;
/* Pulses per second over a stroke (a pattern cut short by the next slightly overcounts; fine for comparing). */
const density = (list, seconds = 1.8) => list.reduce((a, p) => a + pulses(p), 0) / seconds;
const has = (list, pattern) => list.some((p) => JSON.stringify(p) === JSON.stringify(pattern));
/* Press below the log, nudge up by `push` px (0 = touch only), then sweep sideways for `ms`. */
async function stroke(page, { t = 0.35, push = 40, ms = 1200, sweep = 0.12, lift = true } = {}) {
  const b = await page.locator("#stage").boundingBox(), x = b.x + b.width * t, y = b.y + b.height * 0.82;
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y - (push * i) / 10); await tick(page, 0.03); }
  const n = Math.max(1, Math.round(ms / 50));
  for (let i = 1; i <= n; i++) { await page.mouse.move(x + b.width * sweep * (i / n), y - push); await tick(page, 0.05); }
  if (lift) await page.mouse.up();
}
/* Slam the tool in all at once: a catch. */
async function slam(page, t) {
  const b = await page.locator("#stage").boundingBox(), x = b.x + b.width * t, y = b.y + b.height * 0.82;
  await page.mouse.move(x, y); await page.mouse.down();
  await tick(page, 0.05);
  await page.mouse.move(x, y - 60);
  await tick(page, 0.1);
  await page.mouse.up();
}
const removed = (page) => page.evaluate(() => window.__lathe.work.removedFraction());

test("cutting: nothing at rest, slow pulses for a light cut, dense ones for a hard push, vibrate(0) on lift", async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => window.Game.Haptics.supported() && window.Game.Haptics.enabled()), "supported here (stubbed) and on by default").toBe(true);
  await tick(page, 1);
  expect(await calls(page), "a spinning lathe nobody touches: no vibration").toEqual([]);
  let r0 = await removed(page);
  await stroke(page, { push: 0, ms: 800, sweep: 0, lift: false });
  let r1 = await removed(page);
  expect(r1 - r0, "the tool resting on the wood takes nothing off").toBeLessThan(1e-6);
  expect((await calls(page)).filter((p) => p !== 0), "and records nothing").toEqual([]);
  await page.mouse.up(); await clear(page);

  await setRpm(page, 400);
  await stroke(page, { t: 0.25, push: 10, ms: 1500, lift: false });
  const light = await calls(page);
  r0 = r1; r1 = await removed(page);
  const lightBeat = beat(await played(page));
  expect(r1 > r0 && light.some((p) => pulses(p) > 0), `a light cut at 400 RPM vibrates (${light.length} calls)`).toBe(true);
  expect(lightBeat > 0 && lightBeat < 5, `and slowly (${lightBeat.toFixed(1)} pulses a second)`).toBe(true);
  expect(light.length, "patterns go a window at a time, not every frame").toBeLessThan(60);
  await page.mouse.up();
  expect((await calls(page)).at(-1), "lifting the finger sends vibrate(0)").toBe(0);
  await clear(page);

  await setRpm(page, 2400);
  await stroke(page, { t: 0.6, push: 40, ms: 1500, lift: false });
  const hard = await calls(page);
  await page.mouse.up();
  expect(hard.some((p) => pulses(p) > 0), "a hard push vibrates").toBe(true);
  expect(density(hard), `a hard push at 2400 RPM is denser (light: ${density(light).toFixed(1)} pulses/s)`).toBeGreaterThan(density(light) * 1.8);
  const gaps = hard.filter(Array.isArray).map((p) => p.filter((v, i) => i % 2 === 1 && !(i === 1 && p[0] === 0)).reduce((m, v) => Math.min(m, v), 999));
  expect(Math.min(...gaps), "the top end gets close to the full-strength gap (ms)").toBeLessThan(60);
});

test("a catch sends the sharp double jolt", async ({ page }) => {
  await open(page);
  await setRpm(page, 1100);
  await slam(page, 0.75);
  expect(has(await calls(page), [35, 40, 35]), "[35, 40, 35]").toBe(true);
});

test("sanding: fast and fine on rough wood, barely ticking when smooth, the same at any RPM; paint never vibrates", async ({ page }) => {
  await open(page);
  await page.click("#tipSand");
  /* Sand one spot held rough (or smooth) for a second, at an RPM and a push. */
  async function sandAt(rough, rpm, push) {
    await setRpm(page, rpm);
    await page.evaluate((r) => { window.__lathe.work.rough.fill(r); window.__lathe.work.version++; }, rough);
    await clear(page);
    const b = await page.locator("#stage").boundingBox(), x = b.x + b.width * 0.5, y = b.y + b.height * 0.82;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y - (push * i) / 10); await tick(page, 0.03); }
    for (let i = 0; i < 20; i++) {   // the pad sands the spot down as it goes: hold it where it was, so the feel can be read
      await page.evaluate((r) => { window.__lathe.work.rough.fill(r); window.__lathe.work.version++; }, rough);
      await tick(page, 0.05);
    }
    await page.mouse.up();
    const ps = (await played(page)).filter((q) => q.t > 0);
    return { n: ps.length, beat: beat(ps.slice(1)), longest: Math.max(0, ...ps.map((q) => q.ms)) };
  }
  const rough = await sandAt(1, 2400, 40), smooth = await sandAt(0, 2400, 40);
  expect(rough.n, `rough wood vibrates fast (${rough.beat.toFixed(1)} a second)`).toBeGreaterThan(5);
  expect(smooth.n >= 1 && smooth.beat < 2.5, `a smooth spot still ticks, super slowly (${smooth.n} pulses, ${smooth.beat.toFixed(1)} a second)`).toBe(true);
  expect(rough.beat, "rough and smooth feel very different").toBeGreaterThan(5 * Math.max(smooth.beat, 0.5));
  expect(rough.longest, "sanding pulses are finer than cutting (ms)").toBeLessThanOrEqual(10);
  const roughSlow = await sandAt(1, 400, 12);
  expect(Math.abs(roughSlow.beat - rough.beat), `the same rough spot feels the same at 400 RPM, light push (${roughSlow.beat.toFixed(1)} vs ${rough.beat.toFixed(1)})`).toBeLessThan(0.25 * rough.beat);
  const mid = await sandAt(0.5, 1100, 30);
  expect(mid.beat > smooth.beat && mid.beat < rough.beat, `half sanded is in between (${mid.beat.toFixed(1)})`).toBe(true);
  await page.click("#modePaint");
  await clear(page);
  await stroke(page, { t: 0.4, push: 40, ms: 800 });
  expect((await calls(page)).filter((p) => pulses(p) > 0), "painting never vibrates").toEqual([]);
});

test("DONE on a piece sends one soft thump", async ({ page }) => {
  await open(page);
  await stroke(page, { t: 0.3, push: 30, ms: 600 });
  await clear(page);
  await page.click("#doneBtn");
  expect(await page.evaluate(() => window.__lathe.stock), "the piece came off").toBeNull();
  expect(has(await calls(page), [30]), "[30]").toBe(true);
});

test("the page going to the background, or leaving the lathe, stops the vibration", async ({ page }) => {
  await open(page);
  await stroke(page, { t: 0.5, push: 40, ms: 400, lift: false });
  await clear(page);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  expect((await calls(page))[0], "hidden: stopped").toBe(0);
  await page.evaluate(() => { delete document.hidden; });
  await page.mouse.up();
  await stroke(page, { t: 0.6, push: 40, ms: 300, lift: false });
  await clear(page);
  await page.evaluate(() => window.Game.showScreen("farm"));
  expect((await calls(page))[0], "leaving the lathe: stopped").toBe(0);
  await page.mouse.up();
});

test("Vibration off in Settings: no calls at all, still off after a reload; back on with a thump", async ({ page }) => {
  await open(page);
  await page.click("#settingsBtn");
  const row = page.locator('#settingsOverlay [data-act="vibration"]');
  await expect(row, "Settings has a Vibration switch, on").toContainText("VIBRATION ON");
  await row.click();
  await expect(row, "tapping it turns it off").toContainText("VIBRATION OFF");
  await expect(row).toHaveAttribute("aria-pressed", "false");
  expect(await page.locator("#settingsOverlay").textContent(), "no em or en dashes in Settings").not.toMatch(/[–—]/);
  await page.click('#settingsOverlay [data-act="close"]');
  await clear(page);
  await setRpm(page, 2400);
  await stroke(page, { t: 0.4, push: 40, ms: 800 });
  await page.click("#doneBtn");
  expect(await calls(page), "switched off: cutting and DONE make no calls").toEqual([]);
  await load(page, false);
  expect(await page.evaluate(() => window.Game.Haptics.enabled()), "still off after a reload (saved in the profile)").toBe(false);
  await stroke(page, { t: 0.4, push: 40, ms: 600 });
  expect(await calls(page), "still no calls").toEqual([]);
  await page.click("#settingsBtn");
  await page.click('#settingsOverlay [data-act="vibration"]');
  await expect(page.locator('#settingsOverlay [data-act="vibration"]'), "back on").toContainText("VIBRATION ON");
  expect(has(await calls(page), [30]), "with a thump to say so").toBe(true);
});

test("no vibration on this device (iPhone browsers): no Settings row, and nothing throws", async ({ page }) => {
  await open(page, { vibrate: false });
  expect(await page.evaluate(() => typeof navigator.vibrate === "undefined" && !window.Game.Haptics.supported()), "navigator.vibrate is gone").toBe(true);
  await page.click("#settingsBtn");
  await expect(page.locator('#settingsOverlay [data-act="vibration"]'), "no Vibration row").toHaveCount(0);
  await page.click('#settingsOverlay [data-act="close"]');
  await setRpm(page, 2400);
  await stroke(page, { t: 0.4, push: 40, ms: 800 });
  await slam(page, 0.7);
  await page.click("#doneBtn");
  await expect(page.locator("#err"), "cutting, a catch and DONE all run without it").toBeHidden();
});
