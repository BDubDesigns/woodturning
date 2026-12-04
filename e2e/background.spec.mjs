// Switching away from the game, and the tutorial ring's ripple.
import { test, expect, gameUrl, ready } from "./game.mjs";

/* Pretends the page went to the background (or came back), as a phone does on an app switch. */
const setHidden = (page, hidden) => page.evaluate((hidden) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const audioState = (page) => page.evaluate(() => window.Lathe.audio.ctx && window.Lathe.audio.ctx.state);

test("the sound pauses when the game goes to the background and comes back with it", async ({ page }) => {
  await page.goto(gameUrl("tutorial=off&view=2d&testclock", "shop"));
  await ready(page);
  await page.evaluate(() => window.Lathe.audio.init());
  await expect.poll(() => audioState(page), "the sound is on").toBe("running");
  await setHidden(page, true);
  await expect.poll(() => audioState(page), "switching away pauses it").toBe("suspended");
  await setHidden(page, false);
  await expect.poll(() => audioState(page), "coming back resumes it").toBe("running");
});

test("the tutorial's ring ripples outward, so it doesn't read as already selected", async ({ page }) => {
  await page.goto(gameUrl("view=2d&testclock"));
  await ready(page);
  const ripple = await page.evaluate(() => {
    const ring = document.querySelector(".coach-ring");
    const after = getComputedStyle(ring, "::after");
    return { name: after.animationName, content: after.content };
  });
  expect(ripple.name).toBe("coach-ripple");
  expect(ripple.content, "the ripple is drawn").not.toBe("none");
});
