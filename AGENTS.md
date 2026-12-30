# AGENTS.md

The Cozy Lathe: a cozy woodturning game, live at [cozylathe.com](https://cozylathe.com).
The goal is to finish the locked 1.0 scope and ship it on Google Play and the App Store.

`README.md` explains how the game behaves today, `DESIGN.md` is the original design doc
(where they disagree, the README and the code are current), and this file is how to work here.

## Before you start

1. Read `README.md` and the GitHub issue for the job.
2. Read the Notion pages "1.0 Launch Scope" and "Woodturning — Planning".
3. Build only what the issue asks. Extra ideas go to 1.1 or the Idea Inbox.

If something you need is missing, say what and stop.

## Commands

Node 22 (`.node-version`).

```
npm ci                      # install (needs the public qc-kit git dependency)
npm test                    # model tests (node --test)
npm run e2e                 # build, then every browser spec in Chromium
npm run e2e -- farm         # one spec file
npm run build               # rebuild lathe.html from src/
```

- `PW_SOFTWARE=1` renders 3D in software, as CI does.
- `PW_CHROMIUM=<path>` uses a browser already on the machine.
- `src/index.html` opens directly, with no build.
- `npm test` lists its files by name, so add a new test file to the script in `package.json`.
- A new model or UI script needs its own `<script>` tag in `src/index.html`, in load order.

## Where things live

```
src/index.html       the page and the script load order
src/js/*.js          models are pure (no DOM, tested in Node); *-ui.js and *-view.js draw them
src/js/registry.js   content as data: currencies, woods, items
src/js/cutting.js    the cutting model; tuning is in CFG and TIPS at the top
src/js/main.js       the lathe: state, input, frame loop
src/js/platform.js   app or browser, and the browser demo gate
src/js/save.js       the versioned save
src/js/haptics.js    the only code that touches vibration
src/vendor/          three.js
tools/build.mjs      inlines src/ into the single-file lathe.html
tests/               model tests
e2e/                 browser specs; start a new one from e2e/game.mjs
docs/                briefs and reference pictures
```

`lathe.html` is a build output and is not committed. `index.html` at the root only redirects to it.

## Rules

**The game**

- Protect the lathe feel: smooth, rate-capped cutting, pressure from below the log, and the
  finger never covers the cut.
- Keep it modular and data-driven, so woods, items, commissions and currencies are easy to add.
- The free game is complete without diamonds, ads or the unlock.
- No em dashes in player-facing text.
- No save migrations until launch. A save that breaks gets reset. Keep the existing normalize code.

**This repo is public**

- Never commit anything from `private-assets/`, or any bought model or texture.
- Keep private details (tokens, accounts, business matters) out of files, commits and PRs.

**Git and review**

- Branch from `master`. One branch and one PR per part. Commit and push as you go.
- Before review, `npm test` and `npm run e2e` pass, and the screen is checked at 360 x 800.
- When ready, give the preview link, what to try, and what you could not check.
- Don't merge until Brandon says so.
- After a merge, tick off "1.0 Launch Scope". If something waits on Brandon, add it to
  Action items in Notion.
- Ask Brandon before using Fable. It's usually unnecessary.

## CI and deploys

- `test.yml`: model tests and browser specs on every PR and on `master`.
- `pr-preview.yml`: each PR is deployed to
  `https://bdubdesigns.github.io/woodturning/pr-preview/pr-<number>/`.
- `pages.yml`: a push to `master` publishes cozylathe.com.

The shop cat is licensed and lives in a private repo. CI checks it out into `private-assets/`
with the `ASSETS_TOKEN` secret. Without it the build still works and has no cat.

A green PR does not prove the cat was fetched: that step is allowed to fail on PRs, and the cat
specs skip without the model. Read the build log: `tools/build.mjs` ends with
`private assets: cat.glb, cat.png`, or `private assets: none`.
