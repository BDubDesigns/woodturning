/* ============================================================
   Bowl model: pure, renderer-free, testable in Node (issue #52, part 1).

   A bowl is turned in two stages, as a real one is:
     1. "outside": the blank is held by its face and the outside is shaped
        side-on, exactly like a spindle (touch below, push up; pressure is depth).
     2. "inside": REMOUNT flips it onto the chuck by its foot, and the inside is
        hollowed from the open face, seen in a cutaway.

   Along the axis, t = 0 is the foot (the chuck end) and t = 1 the rim. Each slice
   keeps two radii: `outer` and `inner` (0 where the wood is still solid). The wall
   is outer - inner.

   Hollowing works like cutting, turned inside out: the same pressure, rate cap
   and pass depth as cutting.js, but the cut grows `inner` toward the wall instead
   of shrinking `outer` toward the axis. The tool can only reach wood from the open
   face: a slice is in reach once every slice between it and the rim is open wide
   enough for the gouge's shaft, so the first cut starts in solid wood on the centre
   line at the rim and the hollow is worked deeper from there, as a turner does.
   The floor (t < FLOOR_T) is never hollowed: the bowl keeps its bottom.

   Too thin: below WALL_GLOW the wall starts to glow (warnAt rises 0 -> 1) and the
   views tick faster as it thins. A cut that would take it under WALL_CRACK stops at
   WALL_CRACK and the wall cracks there: one crack per spot (cracks closer than
   CRACK_SPAN are the same crack), each costing CRACK_PENALTY of the grade. The
   piece is never destroyed.

   Every number here is a starting point for playtesting.
   ============================================================ */
(function (root) {
  "use strict";

  var Lathe = root.Lathe || {};
  var Game = root.Game || {};
  var Cut = Lathe.CFG ? Lathe : require("./cutting.js");
  var Com = Game.Commissions || require("./commissions.js");

  var CFG = {
    SEG: 160,             // slices from the foot (t = 0) to the rim (t = 1)
    LEN: 3.2,             // world units, foot to rim (a spindle blank is 6.4)
    R0: 1.6,              // blank radius (a spindle blank is 1.05): short and wide
    MM_PER_UNIT: 40,      // as cutting.js: the blank is about 128 mm across, 128 mm deep
    MIN_R: 0.3,           // the outside never goes thinner than this round the axis
    END_MARGIN: 2,        // slices at each end the outside cut leaves alone (held while turning)
    FLOOR_T: 0.12,        // the floor: never hollowed below this t
    OPEN_MIN: 0.1,        // how wide the hollow must be for the gouge's shaft to pass
    WALL_GLOW: 0.2,       // the wall starts to glow below this (about 8 mm)
    WALL_CRACK: 0.08,     // and cracks below this (about 3 mm)
    CRACK_SPAN: 0.08,     // cracks closer than this (in t) are the same crack
    CRACK_PENALTY: 0.15,  // each crack takes this much off the grade (flat, not a fraction of it)
    FINISH_RATE: 9        // as cutting.js: how fast a cut brings the surface to the tool's finish
  };

  /* The bowl gouge: free with the first bowl blueprint, on the rack only while a bowl is
     mounted. Cuts both the outside and the inside. Same fields as cutting.js TIPS. */
  var TIPS = {
    bowlgouge: { short: "BOWL GOUGE", halfWidth: 0.32, rate: 0.2, name: "Bowl gouge", shape: "round", look: "gouge", size: 1.1, finish: 0.5, desc: "Deep flute · outsides and hollowing" }
  };
  function tip(key) { return TIPS[key] || Cut.TIPS[key]; }

  /* The bowls customers order. outer(t): the outside as a fraction of R0, foot to rim.
     wall: the wall thickness the inside is turned to (world units). */
  function S(e0, e1, x) { var u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return u * u * (3 - 2 * u); }
  var SHAPES = {
    salad_bowl:   { name: "Salad bowl", wall: 0.22, outer: function (t) { return 0.4 + 0.55 * (1 - (1 - t) * (1 - t)); } },   // wide and open, walls well clear of the glow
    serving_bowl: { name: "Deep serving bowl", wall: 0.14, outer: function (t) { return 0.5 + 0.45 * Math.sqrt(t); } }      // steep sides, walls inside the glow: where cracks matter
  };

  /* Target profiles for a bowl kind: { outer, inner }, one radius per slice. The inside
     follows the outside at the bowl's wall thickness, easing in from a solid floor. */
  function targetProfiles(kind, cfg) {
    cfg = cfg || CFG;
    var sh = SHAPES[kind];
    if (!sh) throw new Error("unknown bowl: " + kind);
    var n = cfg.SEG, outer = new Float32Array(n), inner = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1), o = sh.outer(t) * cfg.R0;
      outer[i] = o;
      inner[i] = Math.max(0, o - sh.wall) * S(cfg.FLOOR_T, cfg.FLOOR_T + 0.12, t);
    }
    return { outer: outer, inner: inner };
  }

  /* Kernel weight 0..1 at distance d from the tip centre: a rounded trough, 0 with zero
     slope at the edge (as cutting.js for "round" tips), so a cut never leaves a step. */
  function kernel(spec, d) {
    var hw = spec.halfWidth;
    if (d >= hw) return 0;
    var u = d / hw;
    if (spec.shape === "round") { var c = Math.cos(u * Math.PI * 0.5); return c * c; }
    var f = spec.flat == null ? 0.5 : spec.flat;           // a flat bottom with rounded shoulders, as cutting.js
    if (u <= f) return 1;
    var s = (u - f) / (1 - f);
    return 1 - s * s * (3 - 2 * s);
  }

  /* ---------------- the bowl ---------------- */
  function Bowl(cfg) {
    this.cfg = cfg || CFG;
    var n = this.cfg.SEG;
    this.outer = new Float32Array(n);
    this.inner = new Float32Array(n);
    this.startOuter = new Float32Array(n);
    this.refOut = new Float32Array(n);   // pass references, as cutting.js passRef
    this.refIn = new Float32Array(n);
    this.roughOut = new Float32Array(n);
    this.roughIn = new Float32Array(n);
    this._w = new Float32Array(n);
    this.dx = this.cfg.LEN / (n - 1);
    this.version = 0;
    this.reset();
  }
  /* A fresh bowl blank: round, solid, rough-sawn, on its face for the outside. */
  Bowl.prototype.reset = function (seed) {
    var c = this.cfg, n = c.SEG, ph = seed == null ? 1.3 : seed;
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1), end = Math.min(t, 1 - t) * 2;
      this.outer[i] = c.R0 * (0.94 + 0.06 * Math.min(1, end * 6)) * (1 + 0.005 * Math.sin(t * 29 + ph));
    }
    this.startOuter.set(this.outer);
    this.inner.fill(0);
    this.refOut.set(this.outer);
    this.refIn.fill(0);
    this.roughOut.fill(1);
    this.roughIn.fill(1);
    this.phase = "outside";
    this.cracks = [];      // { t, i }: where the wall cracked, once per spot
    this.version++;
  };
  /* REMOUNT: onto the chuck by the foot, open face out. The outside is done after this. */
  Bowl.prototype.remount = function () {
    if (this.phase === "inside") return false;
    this.phase = "inside";
    this.refIn.set(this.inner);
    this.version++;
    return true;
  };
  Bowl.prototype.wallAt = function (i) { return this.outer[i] - this.inner[i]; };
  /* The thinnest wall anywhere hollowed (Infinity before any hollowing). */
  Bowl.prototype.thinnest = function () {
    var m = Infinity;
    for (var i = 0; i < this.cfg.SEG; i++) if (this.inner[i] > 0) m = Math.min(m, this.wallAt(i));
    return m;
  };
  /* How close the wall is to cracking at slice i: 0 at WALL_GLOW or thicker, 1 at WALL_CRACK.
     Only a hollowed slice has a wall to warn about. */
  Bowl.prototype.warnAtSlice = function (i) {
    if (!(this.inner[i] > 0)) return 0;
    var c = this.cfg, w = this.wallAt(i);
    return Math.min(1, Math.max(0, (c.WALL_GLOW - w) / (c.WALL_GLOW - c.WALL_CRACK)));
  };
  /* The strongest warning under a tip at t (what the glow and the ticking follow). */
  Bowl.prototype.warnAt = function (t, tipKey) {
    var spec = tip(tipKey || "bowlgouge"), n = this.cfg.SEG, xc = clampT(t) * (n - 1), hw = spec.halfWidth / this.dx, m = 0;
    for (var i = Math.max(0, Math.floor(xc - hw)); i <= Math.min(n - 1, Math.ceil(xc + hw)); i++) m = Math.max(m, this.warnAtSlice(i));
    return m;
  };
  /* The deepest slice the tool can reach from the open face: every slice from here to the
     rim is open at least OPEN_MIN. Before any hollowing that is the rim slice itself. */
  Bowl.prototype.reach = function () {
    var n = this.cfg.SEG, i = n - 1;
    while (i > 0 && this.inner[i] >= this.cfg.OPEN_MIN) i--;
    return i;
  };
  /* Lifting the tool ends the pass everywhere. */
  Bowl.prototype.endPass = function () { this.refOut.set(this.outer); this.refIn.set(this.inner); };

  function clampT(t) { return Math.min(1, Math.max(0, t)); }

  /* One timestep of cutting the OUTSIDE at t, pressure 0..1, as Workpiece.cut: the
     cutting edge sits at the kernel-weighted surface under the tip less a pass depth,
     and each slice moves toward it no faster than the rate cap. Only before REMOUNT.
     Returns the wood removed (sum of r^2 deltas). */
  Bowl.prototype.cutOutside = function (t, pressure, tipKey, dt, rpm) {
    if (this.phase !== "outside") return 0;
    var c = this.cfg, n = c.SEG, spec = tip(tipKey);
    if (!spec || spec.kind === "abrasive") return 0;
    var p = clampT(pressure);
    if (p < 0.02) { this.endPass(); return 0; }
    var xc = clampT(t) * (n - 1), hw = spec.halfWidth / this.dx;
    var lo = Math.max(c.END_MARGIN, Math.floor(xc - hw)), hi = Math.min(n - 1 - c.END_MARGIN, Math.ceil(xc + hw));
    var r = this.outer, ref = this.refOut, ws = this._w, i, w;
    for (i = 0; i < n; i++) if (i < lo || i > hi) ref[i] = r[i];
    var sumW = 0, sumR = 0;
    for (i = lo; i <= hi; i++) {
      w = ws[i] = kernel(spec, Math.abs(i - xc) * this.dx);
      var bw = 2 * w - 1;
      if (bw > 0) { sumW += bw; sumR += bw * ref[i]; }
    }
    if (sumW <= 0) return 0;
    var edge = sumR / sumW - p * Cut.CFG.PASS_DEPTH, rate = spec.rate * Cut.CFG.RATE_SCALE * Cut.rpmFactor(rpm) * Cut.pressureFactor(p);
    var removed = 0, fin = spec.finish == null ? 0.5 : spec.finish;
    for (i = lo; i <= hi; i++) {
      w = ws[i];
      if (w <= 0) continue;
      var target = Math.max(c.MIN_R, ref[i] - w * (ref[i] - edge));
      if (r[i] <= target) continue;
      var nr = Math.max(target, r[i] - rate * w * dt);
      removed += r[i] * r[i] - nr * nr;
      r[i] = nr;
      this.roughOut[i] += (fin - this.roughOut[i]) * (1 - Math.exp(-c.FINISH_RATE * w * dt));
    }
    if (removed > 0) this.version++;
    return removed;
  };

  /* One timestep of HOLLOWING at t (after REMOUNT): the outside cut turned inside out.
     The edge sits a pass depth beyond the kernel-weighted inner surface, the inside grows
     toward it at the rate cap, only where the tool can reach and never into the floor.
     Where it would take the wall under WALL_CRACK it stops there and the wall cracks
     (once per spot). Returns { removed, cracked } (cracked: the new crack, or null). */
  Bowl.prototype.cutInside = function (t, pressure, tipKey, dt, rpm) {
    var out = { removed: 0, cracked: null };
    if (this.phase !== "inside") return out;
    var c = this.cfg, n = c.SEG, spec = tip(tipKey);
    if (!spec || spec.kind === "abrasive") return out;
    var p = clampT(pressure);
    if (p < 0.02) { this.endPass(); return out; }
    var xc = clampT(t) * (n - 1), hw = spec.halfWidth / this.dx;
    var floorI = Math.ceil(c.FLOOR_T * (n - 1));
    // the tip can poke one kernel width past the open hollow, no further
    var lo = Math.max(floorI, Math.floor(xc - hw), this.reach() - Math.ceil(hw)), hi = Math.min(n - 1, Math.ceil(xc + hw));
    var a = this.inner, ref = this.refIn, ws = this._w, i, w;
    for (i = 0; i < n; i++) if (i < lo || i > hi) ref[i] = a[i];
    if (lo > hi) return out;
    var sumW = 0, sumR = 0;
    for (i = lo; i <= hi; i++) {
      w = ws[i] = kernel(spec, Math.abs(i - xc) * this.dx);
      var bw = 2 * w - 1;
      if (bw > 0) { sumW += bw; sumR += bw * ref[i]; }
    }
    if (sumW <= 0) return out;
    var edge = sumR / sumW + p * Cut.CFG.PASS_DEPTH, rate = spec.rate * Cut.CFG.RATE_SCALE * Cut.rpmFactor(rpm) * Cut.pressureFactor(p);
    var fin = spec.finish == null ? 0.5 : spec.finish, worst = -1, worstT = 0;
    for (i = lo; i <= hi; i++) {
      w = ws[i];
      if (w <= 0) continue;
      var target = ref[i] + w * (edge - ref[i]);
      if (a[i] >= target) continue;
      var limit = this.outer[i] - c.WALL_CRACK;
      var na = Math.min(target, a[i] + rate * w * dt);
      if (na > limit) {                       // pushed past the crack line: the wall gives here
        if (worst < 0 || w > worstT) { worst = i; worstT = w; }
        na = Math.max(a[i], limit);
      }
      if (na > a[i]) {
        out.removed += na * na - a[i] * a[i];
        a[i] = na;
        this.roughIn[i] += (fin - this.roughIn[i]) * (1 - Math.exp(-c.FINISH_RATE * w * dt));
      }
    }
    if (worst >= 0) out.cracked = this._crack(worst);
    if (out.removed > 0 || out.cracked) this.version++;
    return out;
  };
  /* Record a crack at slice i, unless the wall already cracked there. */
  Bowl.prototype._crack = function (i) {
    var t = i / (this.cfg.SEG - 1);
    for (var k = 0; k < this.cracks.length; k++) if (Math.abs(this.cracks[k].t - t) < this.cfg.CRACK_SPAN) return null;
    var cr = { t: t, i: i };
    this.cracks.push(cr);
    return cr;
  };

  /* One timestep of sanding the outside ("out") or the inside ("in") at t: the surface eases
     toward the grit's floor, as cutting.js sand() does for roughness. Sanding a bowl takes
     no wood off (a wall can't be sanded through). grit: { rate, floor } (cutting.js GRIT_80). */
  Bowl.prototype.sand = function (side, t, pressure, dt, grit, rpm) {
    var c = this.cfg, n = c.SEG, p = clampT(pressure);
    if (p < 0.02 || !(dt > 0)) return 0;
    grit = grit || Cut.GRIT_80;
    var rough = side === "in" ? this.roughIn : this.roughOut, spec = Cut.TIPS.sand;
    var xc = clampT(t) * (n - 1), hw = spec.halfWidth / this.dx, eased = 0;
    var fa = 1 - Math.exp(-(grit.rate > 0 ? grit.rate : Cut.GRIT_80.rate) * Cut.pressureFactor(p) * Cut.rpmFactor(rpm) * dt);
    var floor = grit.floor >= 0 ? grit.floor : Cut.GRIT_80.floor;
    for (var i = Math.max(0, Math.floor(xc - hw)); i <= Math.min(n - 1, Math.ceil(xc + hw)); i++) {
      if (side === "in" && !(this.inner[i] > 0)) continue;   // only the hollow has an inside to sand
      var w = kernel(spec, Math.abs(i - xc) * this.dx);
      if (w <= 0 || rough[i] <= floor) continue;
      var nr = Math.max(floor, rough[i] + (floor - rough[i]) * fa * w);
      eased += rough[i] - nr; rough[i] = nr;
    }
    if (eased > 0) this.version++;
    return eased;
  };

  /* ---------------- grading ---------------- */
  /* How close a profile is to its target, 0..1: progress from where it started to within
     SHAPE_FULL of the target, as commissions.js shapeScore (errors as fractions of R0). */
  function profileScore(prof, target, start, cfg) {
    cfg = cfg || CFG;
    var n = cfg.SEG, e = Math.round(Com.CFG.EDGE * (n - 1));
    function err(a) { var s = 0, k = 0; for (var i = e; i < n - e; i++) { s += Math.abs(a[i] - target[i]) / cfg.R0; k++; } return k ? s / k : 1; }
    var got = err(prof), zero = Math.max(err(start), Com.CFG.SHAPE_FULL * 2);
    var u = Math.min(1, Math.max(0, (zero - got) / (zero - Com.CFG.SHAPE_FULL)));
    return Math.pow(u, 1.3);
  }
  function meanRough(rough, from, cfg) {
    var n = cfg.SEG, s = 0, k = 0;
    for (var i = from; i < n; i++) { s += rough[i]; k++; }
    return k ? s / k : 1;
  }
  /* Grade a bowl against its kind. bowl: { outer, inner, startOuter, roughOut, roughIn, cracks }
     (a Bowl, or the same arrays from a saved piece). finish: { paint, sheen } 0..1, the
     outside's paint match and the sheen match (inside and out) from paint.js, which the
     board works out (part 4). Spindle weights, the shape split evenly between the outside
     and the inside, then CRACK_PENALTY off for each crack. */
  function grade(kind, bowl, finish, cfg) {
    cfg = cfg || CFG;
    var tg = targetProfiles(kind, cfg), n = cfg.SEG, start = bowl.startOuter || new Float32Array(n).fill(cfg.R0);
    var outside = profileScore(bowl.outer, tg.outer, start, cfg);
    var inside = profileScore(bowl.inner, tg.inner, new Float32Array(n), cfg);
    var shape = (outside + inside) / 2;
    var rough = (meanRough(bowl.roughOut, 0, cfg) + meanRough(bowl.roughIn, Math.ceil(cfg.FLOOR_T * (n - 1)), cfg)) / 2;
    var smooth = Math.min(1, Math.max(0, (Com.CFG.ROUGH_ZERO - rough) / (Com.CFG.ROUGH_ZERO - Com.CFG.ROUGH_FULL)));
    var paint = finish && finish.paint != null ? finish.paint : 0, sheen = finish && finish.sheen != null ? finish.sheen : 0;
    var cracks = (bowl.cracks || []).length;
    var before = Com.CFG.W_SHAPE * shape + Com.CFG.W_PAINT * paint + Com.CFG.W_SHEEN * sheen + Com.CFG.W_SMOOTH * smooth;
    var total = Math.max(0, before - cfg.CRACK_PENALTY * cracks);
    return { outside: outside, inside: inside, shape: shape, paint: paint, sheen: sheen, smooth: smooth, cracks: cracks, beforeCracks: before, total: total };
  }

  var api = { CFG: CFG, TIPS: TIPS, SHAPES: SHAPES, Bowl: Bowl, targetProfiles: targetProfiles, profileScore: profileScore, grade: grade, kernel: kernel };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  Lathe.Bowl = api;
  root.Lathe = Lathe;
})(typeof window !== "undefined" ? window : globalThis);
