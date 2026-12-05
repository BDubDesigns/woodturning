// Bowls on the lathe (issue #52, part 2): a bowl blank on the face mount, the outside cut with
// real strokes in both views, and REMOUNT onto the chuck. Hollowing is part 3; orders part 4.
// A practice bowl comes from ?bowl for now (bowl orders and blanks from the shed come later).
import { test, expect, gameUrl, tick } from "./game.mjs";

test.use({ viewport: { width: 412, height: 860 } });

async function open(page, kind = "2d") {
  await page.goto(gameUrl(`tutorial=off&testclock&bowl${kind === "2d" ? "&view=2d" : ""}`));
  await page.waitForFunction(() => window.__lathe && window.__lathe.bowl && window.__lathe.views && window.__lathe.views.current);
  await tick(page, 0.3);
  test.skip(await page.evaluate(() => window.__lathe.views.current.kind) !== kind, "3D unavailable in this browser");
}
/* Press below the bowl at a screen position f (0 left .. 1 right), nudge up, hold. */
async function stroke(page, f, holdS = 2) {
  const at = await page.evaluate((f) => {
    const l = window.__lathe.views.current.layout(), r = document.getElementById("stage").getBoundingClientRect();
    return { x: r.left + l.left + f * (l.right - l.left), y: Math.min(r.bottom - 24, r.top + l.cy + l.rPx + 40) };
  }, f);
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(at.x, at.y - 4 * i); await tick(page, 0.03); }
  await tick(page, holdS);
  await page.mouse.up();
  await tick(page, 0.05);
}
/* Where along the bowl (bowl.js t: 0 foot .. 1 rim) the outside was cut deepest, and how deep. */
const deepest = (page) => page.evaluate(() => {
  const b = window.__lathe.bowl; let best = 0, bi = 0;
  for (let i = 0; i < b.cfg.SEG; i++) { const d = b.startOuter[i] - b.outer[i]; if (d > best) { best = d; bi = i; } }
  return { t: bi / (b.cfg.SEG - 1), mm: best * b.cfg.MM_PER_UNIT };
});

for (const kind of ["2d", "3d"]) {
  test(`${kind.toUpperCase()}: the outside cuts where the finger is, rim on the left at the headstock`, async ({ page }) => {
    await open(page, kind);
    await expect(page.locator("#remountBtn"), "REMOUNT is offered on the face mount").toBeVisible();
    await expect(page.locator("#statShape")).toHaveText("Bowl blank");
    expect(await page.evaluate(() => window.__lathe.bowl.phase)).toBe("outside");
    await stroke(page, 0.8);
    const cut = await deepest(page);
    // on the face mount the rim is at the headstock (screen left), so screen 0.8 is bowl t = 0.2
    expect(Math.abs(cut.t - 0.2), `cut at bowl t=${cut.t.toFixed(2)} for a finger at 0.8 across`).toBeLessThan(0.06);
    expect(cut.mm, "a full push and hold cuts well into the outside").toBeGreaterThan(5);
    await expect(page.locator("#statShape")).toHaveText("Bowl, outside");
    expect(await page.evaluate(() => window.__lathe.work.removedFraction()), "the spindle underneath is untouched").toBe(0);
  });
}

test("REMOUNT flips the bowl onto the chuck with a clunk; after it the outside no longer cuts", async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.__clunks = 0; const a = window.Lathe.audio, c = a.clunk; a.clunk = () => { window.__clunks++; c(); }; });
  await stroke(page, 0.5, 1);
  const before = await page.evaluate(() => Array.from(window.__lathe.bowl.outer));
  const layout0 = await page.evaluate(() => window.__lathe.views.current.layout());
  await page.click("#remountBtn");
  await tick(page, 0.15);   // the stats refresh on a frame, and on the test clock frames only come with time
  expect(await page.evaluate(() => window.__lathe.bowl.phase)).toBe("inside");
  expect(await page.evaluate(() => window.__clunks), "a clunk").toBe(1);
  await expect(page.locator("#remountBtn"), "REMOUNT goes once it is on the chuck").toBeHidden();
  await expect(page.locator("#statShape")).toHaveText("Bowl, on the chuck");
  await expect(page.locator("#hint"), "the hint says where it is").toContainText("On the chuck");
  expect(await page.evaluate(() => window.__lathe.remountT), "the flip is playing").toBeLessThan(0.5);
  await tick(page, 0.6);
  await stroke(page, 0.5, 1);
  expect(await page.evaluate(() => Array.from(window.__lathe.bowl.outer)), "the outside is done once it is remounted").toEqual(before);
  const layout1 = await page.evaluate(() => window.__lathe.views.current.layout());
  expect(layout1.left, "the view still frames the bowl").toBeCloseTo(layout0.left, 0);
});

test("bowl limits for now: no paint or finish, DONE keeps nothing, UNDO starts a fresh blank", async ({ page }) => {
  await open(page);
  await stroke(page, 0.5, 1);
  await page.click("#modePaint");
  expect(await page.evaluate(() => window.__lathe.mode), "paint and finish wait for a later part").toBe("cut");
  await expect(page.locator("#ltoast")).toContainText("later update");
  await page.click("#doneBtn", { force: true });
  await expect(page.locator("#ltoast"), "DONE says a bowl can't be kept yet").toContainText("can't be kept yet");
  expect(await page.evaluate(() => !!window.__lathe.bowl), "the bowl stays on").toBe(true);
  await page.click("#newLogBtn");
  await page.click('#undoOverlay [data-undo="yes"]');
  await tick(page, 0.1);
  expect(await page.evaluate(() => { const b = window.__lathe.bowl; return b.phase === "outside" && b.outer.every((v, i) => v === b.startOuter[i]); }), "a fresh bowl blank").toBe(true);
  await expect(page.locator("#remountBtn")).toBeVisible();
});

test("mounting a spindle takes the bowl off", async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.Lathe.mountBlank(null));
  await tick(page, 0.1);
  expect(await page.evaluate(() => window.__lathe.bowl)).toBeNull();
  await expect(page.locator("#remountBtn")).toBeHidden();
  const l = await page.evaluate(() => window.__lathe.views.current.layout());
  expect(l.bowl, "the view lays out a spindle again").toBeFalsy();
});
