// What every spec shares: the game opened from the built lathe.html, its page errors collected
// (a test fails if any showed up), and the test clock.
import { test as base, expect } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/* The built game's URL with a query and hash, e.g. gameUrl("tutorial=off&testclock", "shop"). */
export const gameUrl = (query = "", hash = "") =>
  pathToFileURL(resolve("lathe.html")).href + (query ? "?" + query : "") + (hash ? "#" + hash : "");

/* Waits until the game's globals are up after a load or reload. */
export const ready = (page) => page.waitForFunction(() => window.__shop && window.__lathe && window.__lathe.setSpec);

/* Runs the lathe forward `s` seconds on its test clock (?testclock). */
export const tick = (page, s) => page.evaluate((s) => window.__lathe.advance(s), s);

export const coins = (page) => page.evaluate(() => window.__farm.state.wallet.balance("coins"));

export const test = base.extend({
  // Page errors and console errors seen during the test; checked after it.
  errors: [async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await use(errors);
    expect(errors, "no page errors").toEqual([]);
  }, { auto: true }],
});
export { expect };
