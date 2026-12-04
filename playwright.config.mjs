// Browser tests (e2e/*.spec.mjs), run by @playwright/test like Empty Your Warchest's, so every QC
// Failed game tests the same way and shares qc-kit (BDubDesigns/qc-kit). The older hand-written
// suites in tests/e2e*.mjs are moving here a few at a time (issue #56).
//   npm run test:e2e                 build lathe.html, run every spec
//   npm run test:e2e -- shop         just the shop spec
//   PW_SOFTWARE=1 npm run test:e2e   render 3D in software, as CI does
//   PW_CHROMIUM=<path> ...           use a browser already installed (no download)
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Every spec builds the single-file game once (tools/build.mjs) and opens it from disk.
  globalSetup: "./e2e/build.mjs",
  forbidOnly: !!process.env.CI,
  // Every test opens its own page and save, so CI's shards split by test, not by file.
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  // One browser per CI machine: two software-3D browsers on one runner slow each other down.
  ...(process.env.CI && { workers: 1 }),
  // qc-kit's e2e-shards reporter splits CI's shards by each test's measured time (PW_TIMINGS) and
  // records this run's (PW_TIMES_OUT); without those two it does nothing, so it is safe locally.
  reporter: [
    ...(process.env.CI ? [["github"]] : []),
    ["list"],
    ["@qcfailed/kit/e2e-shards/reporter"],
  ],
  use: {
    // A phone-sized window, as the old suites used; a spec can set its own (test.use).
    viewport: { width: 412, height: 860 },
    trace: "retain-on-failure",
    // Local runs draw 3D on the machine's GPU (ANGLE on Vulkan): about 5x faster than software,
    // and a machine with no GPU falls back to software anyway. CI's runners have no GPU and stay
    // in software; PW_SOFTWARE=1 does the same locally.
    launchOptions: {
      ...(!process.env.CI && !process.env.PW_SOFTWARE && {
        args: ["--use-angle=vulkan", "--enable-features=Vulkan", "--ignore-gpu-blocklist", "--enable-gpu"],
      }),
      // PW_CHROMIUM=/path/to/chrome-headless-shell: a browser already on the machine, for
      // sandboxes (cloud Claude sessions) that can't download this Playwright's own.
      ...(process.env.PW_CHROMIUM && { executablePath: process.env.PW_CHROMIUM }),
    },
  },
  projects: [{ name: "mobile-chromium" }],
});
