// Run: node --test tests/
// The bowl model (issue #52, part 1): outside, remount, hollowing from the open face,
// wall warnings and cracks, sanding, and grading.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../src/js/bowl.js");

const { CFG } = B, N = CFG.SEG, DT = 1 / 60;
const idx = (t) => Math.round(t * (N - 1));

/* Hold the tool at t with this pressure for `secs`, a frame at a time. */
function hold(fn, secs) { const out = []; for (let k = 0; k < Math.round(secs / DT); k++) out.push(fn()); return out; }
/* Hollow the way a turner does: from the rim, working deeper a pass at a time, to t = deepest. */
function hollow(b, deepest, opts = {}) {
  const p = opts.pressure ?? 1, secs = opts.secs ?? 0.6, cracks = [];
  for (let t = 0.98; t >= deepest - 1e-9; t -= 0.04) {
    hold(() => { const r = b.cutInside(t, p, "bowlgouge", DT); if (r.cracked) cracks.push(r.cracked); }, secs);
    b.endPass();
  }
  return cracks;
}

test("a bowl blank: short, wide, solid, rough, on its face for the outside", () => {
  const b = new B.Bowl();
  assert.equal(b.phase, "outside");
  assert.ok(CFG.R0 > 1.05 && CFG.LEN < 6.4, "wider and shorter than a spindle blank");
  assert.ok(b.inner.every((v) => v === 0), "no hollow yet");
  assert.ok(b.roughOut.every((v) => v === 1) && b.roughIn.every((v) => v === 1));
  assert.equal(b.thinnest(), Infinity);
});

test("the outside cuts like a spindle: where the tool is, deeper with a firm push, never below MIN_R", () => {
  const b = new B.Bowl(), firm = new B.Bowl();
  hold(() => b.cutOutside(0.5, 0.3, "bowlgouge", DT), 1);
  hold(() => firm.cutOutside(0.5, 1, "bowlgouge", DT), 1);
  const took = (x) => x.startOuter[idx(0.5)] - x.outer[idx(0.5)];
  assert.ok(took(b) > 0, "a light push cuts");
  assert.ok(took(firm) > took(b) * 1.5, "a firm one cuts deeper");
  assert.equal(b.outer[idx(0.9)], b.startOuter[idx(0.9)], "nothing away from the tool");
  for (let k = 0; k < 40; k++) { hold(() => firm.cutOutside(0.5, 1, "bowlgouge", DT), 1); firm.endPass(); }
  assert.ok(Math.min(...firm.outer) >= CFG.MIN_R - 1e-6, "never through the core");
  assert.ok(firm.roughOut[idx(0.5)] < 1, "a cut leaves the gouge's finish");
});

test("before REMOUNT there is no hollowing; after it, no more outside", () => {
  const b = new B.Bowl();
  assert.equal(b.cutInside(0.98, 1, "bowlgouge", DT).removed, 0, "can't hollow on the face mount");
  assert.equal(b.remount(), true);
  assert.equal(b.phase, "inside");
  assert.equal(b.remount(), false, "only once");
  const before = b.outer.slice();
  hold(() => b.cutOutside(0.5, 1, "bowlgouge", DT), 1);
  assert.deepEqual(b.outer, before, "the outside is done once it is remounted");
});

test("hollowing starts on the centre line at the rim: deep wood can't be reached through solid wood", () => {
  const b = new B.Bowl(); b.remount();
  hold(() => b.cutInside(0.4, 1, "bowlgouge", DT), 2);
  assert.ok(b.inner.every((v) => v === 0), "nothing at t=0.4 while the rim is still solid");
  assert.equal(b.reach(), N - 1, "only the rim is in reach");
  hold(() => b.cutInside(0.98, 1, "bowlgouge", DT), 1);
  assert.ok(b.inner[idx(0.98)] > 0, "the first cut at the rim opens the hole");
  assert.ok(b.reach() < N - 1, "and the reach goes deeper as it opens");
});

test("working in from the rim, pass by pass, reaches deep into the bowl but never the floor", () => {
  const b = new B.Bowl(); b.remount();
  hollow(b, 0.2);
  assert.ok(b.inner[idx(0.3)] > CFG.OPEN_MIN, "the hollow goes deep");
  const floor = Math.ceil(CFG.FLOOR_T * (N - 1));
  for (let k = 0; k < 20; k++) { hold(() => b.cutInside(0.05, 1, "bowlgouge", DT), 1); b.endPass(); }
  for (let i = 0; i < floor; i++) assert.equal(b.inner[i], 0, `the floor stays solid (slice ${i})`);
});

test("the inside never passes the outside: it stops at the crack line", () => {
  const b = new B.Bowl(); b.remount();
  for (let k = 0; k < 30; k++) hollow(b, 0.2, { secs: 1 });
  for (let i = 0; i < N; i++) assert.ok(b.inner[i] <= b.outer[i] - CFG.WALL_CRACK + 1e-6, `slice ${i}: wall ${(b.outer[i] - b.inner[i]).toFixed(3)}`);
  assert.ok(b.thinnest() >= CFG.WALL_CRACK - 1e-6);
});

test("the wall warns as it thins: nothing when thick, rising through the glow, full at the crack line", () => {
  const b = new B.Bowl(); b.remount();
  const i = idx(0.8);
  b.inner[i] = b.outer[i] - 0.4;
  assert.equal(b.warnAtSlice(i), 0, "a thick wall: no warning");
  b.inner[i] = b.outer[i] - (CFG.WALL_GLOW + CFG.WALL_CRACK) / 2;
  assert.ok(Math.abs(b.warnAtSlice(i) - 0.5) < 1e-6, "halfway into the glow: half");
  b.inner[i] = b.outer[i] - CFG.WALL_CRACK;
  assert.ok(Math.abs(b.warnAtSlice(i) - 1) < 1e-6, "at the crack line: full");
  assert.ok(Math.abs(b.warnAt(0.8) - 1) < 1e-6, "warnAt under the tool finds it");
  assert.equal(b.warnAtSlice(idx(0.05)), 0, "solid wood has no wall to warn about");
});

test("pushing past the warnings cracks the wall once per spot; another spot is another crack", () => {
  const b = new B.Bowl(); b.remount();
  // already hollowed to a sound 12 mm wall from t = 0.2 out, as if by careful passes
  for (let i = idx(0.2); i < N; i++) b.inner[i] = b.outer[i] - 0.3;
  b.endPass();
  const push = (t, secs) => { const got = []; for (let k = 0; k < Math.round(secs / 0.5); k++) { hold(() => { const r = b.cutInside(t, 1, "bowlgouge", DT); if (r.cracked) got.push(r.cracked); }, 0.5); b.endPass(); } return got; };
  const first = push(0.7, 6);
  assert.equal(first.length, 1, "keep pushing at one spot: one crack");
  assert.ok(Math.abs(first[0].t - 0.7) < CFG.CRACK_SPAN, `where the tool was (t=${first[0].t.toFixed(2)})`);
  assert.equal(push(0.7, 4).length, 0, "the same spot doesn't crack again");
  const second = push(0.4, 6);
  assert.equal(second.length, 1, "a spot further along is a new crack");
  assert.equal(b.cracks.length, 2);
});

test("sanding smooths the outside and the hollow, takes no wood, and can't sand solid wood inside", () => {
  const b = new B.Bowl(); b.remount();
  hollow(b, 0.5);
  const inner = b.inner.slice(), outer = b.outer.slice();
  hold(() => b.sand("in", 0.8, 1, DT), 3);
  hold(() => b.sand("out", 0.5, 1, DT), 3);
  assert.ok(b.roughIn[idx(0.8)] < 0.5, "the inside is sanded");
  assert.ok(b.roughOut[idx(0.5)] < 0.5, "the outside is sanded");
  assert.ok(b.roughIn[idx(0.8)] >= 0.35 - 1e-6, "to 80 grit's floor");
  assert.deepEqual(b.inner, inner); assert.deepEqual(b.outer, outer);
  assert.equal(b.roughIn[idx(0.05)], 1, "solid floor wood has no inside to sand");
});

test("targets: each bowl's inside follows its outside at its wall, from a solid floor", () => {
  for (const kind of Object.keys(B.SHAPES)) {
    const tg = B.targetProfiles(kind), wall = B.SHAPES[kind].wall;
    assert.equal(tg.inner[0], 0, `${kind}: a solid foot`);
    const i = idx(0.7);
    assert.ok(Math.abs(tg.outer[i] - tg.inner[i] - wall) < 1e-5, `${kind}: wall ${wall} mid-bowl`);
    assert.ok(Math.max(...tg.outer) <= CFG.R0, `${kind}: fits the blank`);
  }
  assert.ok(B.SHAPES.serving_bowl.wall < CFG.WALL_GLOW && B.SHAPES.salad_bowl.wall > CFG.WALL_GLOW, "the deep bowl's walls sit in the glow, the salad bowl's clear of it");
  assert.ok(B.SHAPES.serving_bowl.wall > CFG.WALL_CRACK, "but never at the crack line");
});

/* A bowl turned exactly to its targets, sanded smooth. */
function perfect(kind) {
  const b = new B.Bowl(), tg = B.targetProfiles(kind);
  b.outer.set(tg.outer); b.remount(); b.inner.set(tg.inner); b.roughOut.fill(0.05); b.roughIn.fill(0.05);
  return b;
}

test("grading: a perfect bowl scores full; an untouched blank scores no shape", () => {
  const g = B.grade("salad_bowl", perfect("salad_bowl"), { paint: 1, sheen: 1 });
  assert.ok(g.outside > 0.99 && g.inside > 0.99 && g.total > 0.99, JSON.stringify(g));
  const raw = B.grade("salad_bowl", new B.Bowl(), { paint: 0, sheen: 0 });
  assert.ok(raw.outside < 0.05 && raw.inside === 0 && raw.total < 0.05, JSON.stringify(raw));
});

test("grading: the shape is split evenly between the outside and the inside", () => {
  const b = perfect("serving_bowl");
  b.inner.fill(0);   // the outside done, never hollowed
  const g = B.grade("serving_bowl", b, { paint: 1, sheen: 1 });
  assert.ok(g.outside > 0.99 && g.inside === 0);
  assert.ok(Math.abs(g.shape - 0.5) < 1e-3, `half the shape (${g.shape})`);
});

test("grading: each crack takes a flat 15% off, never below zero", () => {
  const b = perfect("serving_bowl");
  const g0 = B.grade("serving_bowl", b, { paint: 1, sheen: 1 }).total;
  b.cracks = [{ t: 0.5, i: idx(0.5) }];
  assert.ok(Math.abs(B.grade("serving_bowl", b, { paint: 1, sheen: 1 }).total - (g0 - 0.15)) < 1e-9, "one crack");
  b.cracks.push({ t: 0.8, i: idx(0.8) });
  assert.ok(Math.abs(B.grade("serving_bowl", b, { paint: 1, sheen: 1 }).total - (g0 - 0.3)) < 1e-9, "two");
  b.cracks = new Array(9).fill({ t: 0.5 });
  assert.equal(B.grade("serving_bowl", b, { paint: 1, sheen: 1 }).total, 0);
});

test("a real hollowing to the target scores well: the model can make the bowl it grades", () => {
  const b = new B.Bowl(), tg = B.targetProfiles("salad_bowl");
  b.outer.set(tg.outer); b.remount();
  // hollow from the rim inward, stopping at each spot once it reaches the line: a careful turner
  // pass after pass (a pass only cuts so deep, as on a spindle), lifting between them
  for (let t = 0.98; t >= CFG.FLOOR_T; t -= 0.02) {
    for (let pass = 0; pass < 40 && b.inner[idx(t)] < tg.inner[idx(t)] - 0.01; pass++) {
      for (let k = 0; k < 15 && b.inner[idx(t)] < tg.inner[idx(t)] - 0.01; k++) b.cutInside(t, 0.5, "bowlgouge", DT);
      b.endPass();
    }
  }
  const g = B.grade("salad_bowl", b, { paint: 1, sheen: 1 });
  assert.ok(g.inside > 0.7, `inside ${g.inside.toFixed(2)}`);
  assert.equal(b.cracks.length, 0, "the salad bowl's walls never come near cracking");
});
