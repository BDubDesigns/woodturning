// What every spec shares: the game opened from the built lathe.html, its page errors collected
// (a test fails if any showed up), and the test clock.
import { test as base, expect } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

/* The built game's URL with a query and hash, e.g. gameUrl("tutorial=off&testclock", "shop"). */
export const gameUrl = (query = "", hash = "") =>
  pathToFileURL(resolve("lathe.html")).href + (query ? "?" + query : "") + (hash ? "#" + hash : "");

/* Waits until the game's globals are up after a load or reload. */
export const ready = (page) => page.waitForFunction(() => window.__shop && window.__lathe && window.__lathe.setSpec);

/* Runs the lathe forward `s` seconds on its test clock (?testclock). */
export const tick = (page, s) => page.evaluate((s) => window.__lathe.advance(s), s);

export const coins = (page) => page.evaluate(() => window.__farm.state.wallet.balance("coins"));

export const test = base.extend({
  // The built game served over http, as on the real site, for specs that reload and check the save:
  // headless Chromium's file:// localStorage can read empty after a reload. One server per worker.
  site: [async ({}, use) => {
    const file = resolve("lathe.html");
    const server = createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(readFileSync(file)); });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    await use(`http://127.0.0.1:${server.address().port}/`);
    await new Promise((ok) => server.close(ok));
  }, { scope: "worker" }],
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
