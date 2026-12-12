/* FOGBOUND - shared game engine (runs on the Node server and in the browser for offline play).
   Asymmetric 1 killer vs 4 survivors. Original game; mechanics inspired by the asymmetric-horror genre. */
(function (root) {
'use strict';
const G = {};
const PI = Math.PI, TAU = PI * 2;

const C = G.C = {
  MW: 100, MH: 76, CELL: 0.5, R: 0.4, KR: 0.5,
  // movement (m/s)
  S_RUN: 4.0, S_WALK: 2.26, S_CROUCH: 1.13, S_CRAWL: 0.7,
  K_SPD: 4.6, K_CARRY: 4.2, K_LUNGE: 7.0, K_CD_HIT: 1.9, K_CD_MISS: 2.6, K_VEIL: 5.4, K_VEILX: 2.3,
  LUNGE_T: 0.5, HITCD: 2.7, MISSCD: 1.5, HIT_REACH: 1.0,
  // objectives
  GEN_CH: 80, GENS_NEED: 5, N_GENS: 7, N_HOOKS: 9, N_CHESTS: 6,
  HOOK_STAGE: 60, BLEED: 240, HEAL_T: 16, GATE_T: 20, EGC_T: 120, WIGGLE_N: 80,
  TR: 32, VIS_S: 12, VIS_K: 20, KCONE: 55 * PI / 180, K_NEAR: 4,
  HASTE_T: 1.8, BURST_T: 3, EXHAUST_T: 40, STUN_PALLET: 2.0, STUN_WIGGLE: 3,
  // items and survivor help
  CHEST_T: 3, KIT_CH: 24, KIT_SELF: 12, FL_CH: 10, FL_RANGE: 7.5, FL_CONE: 0.32, FL_EXPOSE: 1.2, BLIND_T: 2.5, BLIND_IMMUNE: 15,
  TB_CH: 30, TB_SAB_T: 3, SAB_T: 45, FC_FUSE: 0.8, FC_R: 6, ENDUR_T: 12, STRIKE_T: 40, STRIKE_STUN: 4,
  CAMP_R: 12, CAMP_T: 20, REVEAL_T: 4, LOCKOUT_T: 3,
  // action timings (s)
  V_WIN_FAST: 0.5, V_WIN_SLOW: 1.5, V_PAL_FAST: 1.1, V_PAL_SLOW: 2.0, V_KILLER: 1.7,
  BREAK_T: 2.6, KICK_T: 1.8, PICK_T: 1.8, HOOK_T: 1.2, DROP_T: 0.6, UNHOOK_T: 1.0,
  HATCH_T: 0.6, CLOSEHATCH_T: 1.0, PDROP_T: 0.3, VEIL_IN: 1.5, VEIL_OUT: 1.2,
  SC_EVERY: 6, SELF_UNHOOK: 0.04,
};

// ---------- match settings the host can change ----------
G.RULE_DEFS = [
  { k: 'genTime', label: 'Generator repair time', unit: 's', min: 40, max: 150, step: 5, def: 80, hint: 'one survivor, no bonuses' },
  { k: 'gensNeed', label: 'Generators needed', unit: '', min: 2, max: 7, step: 1, def: 5 },
  { k: 'killerSpeed', label: 'Killer speed', unit: '%', min: 100, max: 130, step: 1, def: 115, hint: 'of survivor running speed' },
  { k: 'hookStage', label: 'Time per hook stage', unit: 's', min: 20, max: 120, step: 5, def: 60 },
  { k: 'palletStun', label: 'Pallet stun', unit: 's', min: 0.5, max: 4, step: 0.5, def: 2 },
  { k: 'blindTime', label: 'Blind time (flashlight, firecracker)', unit: 's', min: 0.5, max: 5, step: 0.5, def: 2.5 },
  { k: 'egc', label: 'End game timer', unit: 's', min: 30, max: 240, step: 10, def: 120 },
  { k: 'bleed', label: 'Bleed-out time', unit: 's', min: 60, max: 300, step: 10, def: 240 },
  { k: 'items', label: 'Survivor items and chests', type: 'bool', def: true },
  { k: 'antiCamp', label: 'Anti-camp (hooked survivor can escape a camper)', type: 'bool', def: true },
  { k: 'bloodlust', label: 'Bloodlust (killer gets faster in long chases)', type: 'bool', def: true },
  { k: 'secondWind', label: 'Gates powered: injured survivors heal', type: 'bool', def: true },
];
G.PRESETS = {
  survivor: { label: 'Survivor-friendly', v: { genTime: 60, killerSpeed: 112, hookStage: 75, palletStun: 2.5, blindTime: 3.5, bloodlust: false } },
  balanced: { label: 'Balanced (default)', v: {} },
  killer: { label: 'Killer-friendly', v: { genTime: 100, killerSpeed: 118, hookStage: 50, palletStun: 1.5, blindTime: 2, bleed: 180, secondWind: false } },
  quick: { label: 'Quick match', v: { genTime: 45, gensNeed: 3, hookStage: 40, egc: 60, bleed: 120 } },
};
G.cleanRules = function (raw) {
  const r = {};
  raw = raw && typeof raw === 'object' ? raw : {};
  for (const d of G.RULE_DEFS) {
    if (d.type === 'bool') r[d.k] = raw[d.k] === undefined ? d.def : !!raw[d.k];
    else { let v = +raw[d.k]; if (!isFinite(v)) v = d.def; v = Math.round(clamp(v, d.min, d.max) / d.step) * d.step; r[d.k] = +v.toFixed(2); }
  }
  return r;
};
G.makeRules = function (raw) {
  const r = G.cleanRules(raw);
  const kspd = C.S_RUN * r.killerSpeed / 100, km = kspd / C.K_SPD;
  return Object.assign({}, C, {
    rules: r, GEN_CH: r.genTime, GENS_NEED: Math.min(r.gensNeed, C.N_GENS), K_SPD: kspd, K_CARRY: C.K_CARRY * km, K_VEIL: C.K_VEIL * km,
    HOOK_STAGE: r.hookStage, STUN_PALLET: r.palletStun, BLIND_T: r.blindTime, EGC_T: r.egc, BLEED: r.bleed,
    ITEMS: r.items, CAMP: r.antiCamp, BLOODLUST: r.bloodlust, SECONDWIND: r.secondWind,
  });
};
G.rulesSummary = function (r) {
  r = G.cleanRules(r);
  return r.gensNeed + ' gens × ' + r.genTime + ' s · killer ' + r.killerSpeed + '% · hook ' + r.hookStage + ' s · stun ' + r.palletStun + ' s' + (r.items ? '' : ' · no items') + (r.antiCamp ? '' : ' · no anti-camp') + (r.bloodlust ? '' : ' · no bloodlust');
};
G.SURV_COLORS = ['#e0a458', '#6cc4a1', '#8fa8ff', '#e07aa8'];
G.SURV_NAMES = ['Ana', 'Ravi', 'Mei', 'Tom'];
G.KILLER_NAME = 'The Hollow';

// ---------- small utils ----------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function rng32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
G.rng32 = rng32;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; };
G.clamp = clamp; G.dist = dist; G.angDiff = angDiff;
function distRect(px, py, r) {
  const dx = Math.max(r.x - px, 0, px - (r.x + r.w));
  const dy = Math.max(r.y - py, 0, py - (r.y + r.h));
  return Math.hypot(dx, dy);
}
G.distRect = distRect;
function rectsOverlap(a, b, m) {
  m = m || 0;
  return a.x - m < b.x + b.w && a.x + a.w + m > b.x && a.y - m < b.y + b.h && a.y + a.h + m > b.y;
}
function inRect(px, py, r) { return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }
G.inRect = inRect;

// ---------- map templates (local coords, metres) ----------
// W wall, N window, P pallet gap, R rock, T tree
const TEMPLATES = {
  shack: [
    ['W', -5, -4, 5, 0.5], ['N', 0, -4, 1.4, 0.5], ['W', 1.4, -4, 3.6, 0.5],
    ['W', -5, 3.5, 3, 0.5], ['W', 0, 3.5, 5, 0.5],
    ['W', -5, -3.5, 0.5, 7],
    ['W', 4.5, -3.5, 0.5, 2.3], ['P', 4.5, -1.2, 0.5, 1.8], ['W', 4.5, 0.6, 0.5, 2.9],
    ['W', -1.5, -1.2, 0.5, 2.6],
    ['R', 7.5, 5.5, 2.2, 1.6], ['W', 7, -7, 0.5, 4], ['P', 7, -3, 0.5, 1.8], ['R', 6.6, -1.2, 1.4, 1.4],
  ],
  jgym: [
    ['W', -4, -4, 5.9, 0.5], ['P', 1.9, -4, 1.6, 0.5], ['W', 3.5, -4, 0.5, 8],
    ['W', -0.5, 3.5, 4, 0.5],
    ['W', -4, -3.5, 0.5, 1.8], ['N', -4, -1.7, 0.5, 1.4], ['W', -4, -0.3, 0.5, 2.3],
    ['T', -7, 5, 1, 1], ['T', 6, -6.5, 1, 1],
  ],
  block: [
    ['W', -3.5, -2, 7, 3],
    ['W', -5, 2.8, 4.1, 0.5], ['P', -0.9, 2.8, 1.8, 0.5], ['W', 0.9, 2.8, 4.1, 0.5],
    ['T', -6.5, -4, 1, 1], ['R', 5, -5, 1.8, 1.4],
  ],
  longwall: [
    ['W', -8, -0.25, 7.3, 0.5], ['N', -0.7, -0.25, 1.4, 0.5], ['W', 0.7, -0.25, 7.3, 0.5],
    ['W', 7.5, -3.5, 0.5, 3.25], ['R', -3, 2.6, 2.5, 1.8], ['T', 3.5, 3, 1, 1],
  ],
  tl: [
    ['W', -5, -0.25, 10, 0.5], ['W', -0.25, 0.25, 0.5, 4.2], ['P', -0.25, 4.45, 0.5, 1.8], ['R', -1, 6.25, 2, 1.6],
    ['T', -5, -4, 1, 1], ['T', 4, -3.5, 1, 1],
  ],
  rocks: [
    ['R', -3.6, -0.9, 2.8, 1.8], ['P', -0.8, -0.25, 1.8, 0.5], ['R', 1, -0.9, 2.8, 1.8],
    ['T', -6, 4, 1, 1], ['T', 5, 4.5, 1, 1], ['T', 0, -5, 1, 1],
  ],
  maze: [
    ['W', -6, -3, 4.5, 0.5], ['N', -1.5, -3, 1.4, 0.5], ['W', -0.1, -3, 0.5, 4],
    ['W', 2.5, -1, 4, 0.5], ['P', 2.5, 0.9 - 1.4, 0.5, 1.4], ['W', 2.5, 0.9, 0.5, 3],
    ['R', -5, 2, 2.4, 1.8],
  ],
  woods: [
    ['T', -5, -4, 1, 1], ['T', -1, -6, 1, 1], ['T', 4, -3, 1, 1], ['T', 2, 3, 1, 1], ['T', -4, 4, 1, 1],
    ['R', -0.5, -0.5, 2, 1.5], ['T', 6, 5, 1, 1],
  ],
};
function xform(it, k, mir, cx, cy) {
  let [t, x, y, w, h] = it;
  if (mir) x = -(x + w);
  for (let i = 0; i < k; i++) { const nx = -(y + h), ny = x; x = nx; y = ny; const tw = w; w = h; h = tw; }
  return { t, x: cx + x, y: cy + y, w, h };
}

// ---------- spatial hash for rects ----------
function makeHash(rects, bucket) {
  const cols = Math.ceil(C.MW / bucket) + 1, rows = Math.ceil(C.MH / bucket) + 1;
  const cells = new Array(cols * rows);
  for (let i = 0; i < cells.length; i++) cells[i] = [];
  rects.forEach((r, idx) => {
    const x0 = clamp(Math.floor(r.x / bucket), 0, cols - 1), x1 = clamp(Math.floor((r.x + r.w) / bucket), 0, cols - 1);
    const y0 = clamp(Math.floor(r.y / bucket), 0, rows - 1), y1 = clamp(Math.floor((r.y + r.h) / bucket), 0, rows - 1);
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) cells[gy * cols + gx].push(idx);
  });
  return {
    bucket, cols, rows, cells, rects,
    query(x0, y0, x1, y1, out) {
      out = out || []; const seen = this._seen || (this._seen = new Uint32Array(rects.length)); this._stamp = (this._stamp || 0) + 1;
      const st = this._stamp;
      const a0 = clamp(Math.floor(x0 / bucket), 0, cols - 1), a1 = clamp(Math.floor(x1 / bucket), 0, cols - 1);
      const b0 = clamp(Math.floor(y0 / bucket), 0, rows - 1), b1 = clamp(Math.floor(y1 / bucket), 0, rows - 1);
      for (let gy = b0; gy <= b1; gy++) for (let gx = a0; gx <= a1; gx++) {
        const c = cells[gy * cols + gx];
        for (let i = 0; i < c.length; i++) { const id = c[i]; if (seen[id] !== st) { seen[id] = st; out.push(rects[id]); } }
      }
      return out;
    },
  };
}

// ---------- map generation ----------
function genMap(seed) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const m = tryGenMap((seed + attempt * 7919) >>> 0);
    if (m) { m.seed = seed; return m; }
  }
  throw new Error('map generation failed');
}
G.genMap = genMap;

function tryGenMap(seed) {
  const rnd = rng32(seed);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; } return arr; };
  const rf = (a, b) => a + rnd() * (b - a);
  const MW = C.MW, MH = C.MH, B = 2;
  const solids = [];   // static movement blockers (also used for sight unless see:false)
  const windows = [], pallets = [], gens = [], hooks = [], gates = [];
  const deco = [];     // non-colliding decoration
  const addSolid = (r, kind, see) => { r.k = kind; r.see = see !== false; solids.push(r); return r; };

  // gates
  const vertical = rnd() < 0.5; // gates on top & bottom if true, else left & right
  const gateSpecs = [];
  if (vertical) {
    let x1 = ri(12, MW - 16), x2; do { x2 = ri(12, MW - 16); } while (Math.abs(x1 - x2) < 26);
    gateSpecs.push({ side: 'top', p: x1 }, { side: 'bottom', p: x2 });
  } else {
    let y1 = ri(12, MH - 16), y2; do { y2 = ri(12, MH - 16); } while (Math.abs(y1 - y2) < 18);
    gateSpecs.push({ side: 'left', p: y1 }, { side: 'right', p: y2 });
  }
  const GW = 4;
  // borders split around gate openings
  const borderSeg = (side, a0, a1) => {
    if (a1 - a0 <= 0) return;
    if (side === 'top') addSolid({ x: a0, y: 0, w: a1 - a0, h: B }, 'border');
    if (side === 'bottom') addSolid({ x: a0, y: MH - B, w: a1 - a0, h: B }, 'border');
    if (side === 'left') addSolid({ x: 0, y: a0, w: B, h: a1 - a0 }, 'border');
    if (side === 'right') addSolid({ x: MW - B, y: a0, w: B, h: a1 - a0 }, 'border');
  };
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const len = (side === 'top' || side === 'bottom') ? MW : MH;
    const g = gateSpecs.find(s => s.side === side);
    const lo = (side === 'left' || side === 'right') ? B : 0, hi = (side === 'left' || side === 'right') ? len - B : len;
    if (!g) borderSeg(side, lo, hi);
    else { borderSeg(side, lo, g.p); borderSeg(side, g.p + GW, hi); }
  }
  gateSpecs.forEach((g, i) => {
    let door, esc, sw, nx = 0, ny = 0;
    if (g.side === 'top') { door = { x: g.p, y: 1.3, w: GW, h: 0.7 }; esc = { x: g.p, y: 0, w: GW, h: 1.1 }; sw = { x: g.p - 1.3, y: 2.2, w: 0.7, h: 0.7 }; ny = -1; }
    if (g.side === 'bottom') { door = { x: g.p, y: MH - 2, w: GW, h: 0.7 }; esc = { x: g.p, y: MH - 1.1, w: GW, h: 1.1 }; sw = { x: g.p - 1.3, y: MH - 2.9, w: 0.7, h: 0.7 }; ny = 1; }
    if (g.side === 'left') { door = { x: 1.3, y: g.p, w: 0.7, h: GW }; esc = { x: 0, y: g.p, w: 1.1, h: GW }; sw = { x: 2.2, y: g.p - 1.3, w: 0.7, h: 0.7 }; nx = -1; }
    if (g.side === 'right') { door = { x: MW - 2, y: g.p, w: 0.7, h: GW }; esc = { x: MW - 1.1, y: g.p, w: 1.1, h: GW }; sw = { x: MW - 2.9, y: g.p - 1.3, w: 0.7, h: 0.7 }; nx = 1; }
    addSolid(sw, 'switch', false);
    gates.push({ id: i, side: g.side, door, esc, sw, nx, ny, open: { x: door.x, y: door.y, w: door.w, h: door.h } });
  });

  // zones with templates
  const zones = [];
  for (let zy = 0; zy < 3; zy++) for (let zx = 0; zx < 4; zx++) zones.push({ cx: B + 12 + zx * 24, cy: B + 12 + zy * 24 });
  const order = shuffle(zones.map((_, i) => i));
  const pool = ['jgym', 'block', 'longwall', 'tl', 'rocks', 'maze', 'jgym', 'block', 'tl', 'rocks', 'woods'];
  order.forEach((zi, n) => {
    const z = zones[zi];
    const name = n === 0 ? 'shack' : pool[Math.floor(rnd() * pool.length)];
    z.tpl = name;
    const k = ri(0, 3), mir = rnd() < 0.5;
    const cx = z.cx + rf(-2, 2), cy = z.cy + rf(-2, 2);
    for (const it of TEMPLATES[name]) {
      const r = xform(it, k, mir, cx, cy);
      if (r.t === 'W') addSolid(r, 'wall');
      else if (r.t === 'R') addSolid(r, 'rock');
      else if (r.t === 'T') addSolid(r, 'tree');
      else if (r.t === 'N') windows.push({ id: windows.length, x: r.x, y: r.y, w: r.w, h: r.h, ax: r.w > r.h ? 'y' : 'x' });
      else if (r.t === 'P') pallets.push({ id: pallets.length, x: r.x, y: r.y, w: r.w, h: r.h, ax: r.w > r.h ? 'y' : 'x', st: 0 });
    }
  });
  const blockersFor = () => solids.concat(windows, pallets, gates.map(g => g.door));
  const freeAt = (r, margin) => {
    if (r.x < B + 0.6 || r.y < B + 0.6 || r.x + r.w > MW - B - 0.6 || r.y + r.h > MH - B - 0.6) return false;
    for (const s of blockersFor()) if (rectsOverlap(r, s, margin)) return false;
    return true;
  };
  // extra trees
  zones.forEach(z => {
    const n = ri(2, 5);
    for (let i = 0; i < n; i++) {
      for (let t = 0; t < 30; t++) {
        const s = rnd() < 0.75 ? 1 : 1.6;
        const r = { x: z.cx + rf(-11, 11), y: z.cy + rf(-11, 11), w: s, h: s };
        if (freeAt(r, 1.3)) { addSolid(r, s > 1 ? 'rock' : 'tree'); break; }
      }
    }
  });
  // generators
  const gz = shuffle(zones.map((_, i) => i));
  for (let zi = 0; zi < gz.length && gens.length < C.N_GENS; zi++) {
    const z = zones[gz[zi]];
    for (let t = 0; t < 150; t++) {
      const horiz = rnd() < 0.5;
      const r = { x: z.cx + rf(-10, 9), y: z.cy + rf(-10, 9), w: horiz ? 1.6 : 1.0, h: horiz ? 1.0 : 1.6 };
      if (!freeAt(r, 1.5)) continue;
      if (gens.some(g => dist(g.x + g.w / 2, g.y + g.h / 2, r.x + r.w / 2, r.y + r.h / 2) < 13)) continue;
      const gen = { id: gens.length, x: r.x, y: r.y, w: r.w, h: r.h };
      gens.push(gen); addSolid({ x: r.x, y: r.y, w: r.w, h: r.h }, 'gen', false); break;
    }
  }
  if (gens.length < C.N_GENS) return null;
  // hooks
  for (let t = 0; t < 3000 && hooks.length < C.N_HOOKS; t++) {
    const x = rf(B + 3, MW - B - 3), y = rf(B + 3, MH - B - 3);
    const r = { x: x - 0.25, y: y - 0.25, w: 0.5, h: 0.5 };
    if (!freeAt(r, 1.3)) continue;
    if (hooks.some(h => dist(h.x, h.y, x, y) < 12)) continue;
    if (gens.some(g => distRect(x, y, g) < 4)) continue;
    hooks.push({ id: hooks.length, x, y }); addSolid(r, 'hook', false);
  }
  if (hooks.length < C.N_HOOKS - 1) return null;
  const chests = [];
  for (let t = 0; t < 3000 && chests.length < C.N_CHESTS; t++) {
    const horiz = rnd() < 0.5;
    const x = rf(B + 3, MW - B - 4), y = rf(B + 3, MH - B - 4);
    const r = { x, y, w: horiz ? 1.0 : 0.7, h: horiz ? 0.7 : 1.0 };
    if (!freeAt(r, 1.2)) continue;
    if (chests.some(c => dist(c.x, c.y, x, y) < 12)) continue;
    if (gens.some(g => distRect(x, y, g) < 4) || hooks.some(h => dist(h.x, h.y, x, y) < 4)) continue;
    chests.push({ id: chests.length, x, y, w: r.w, h: r.h }); addSolid({ x, y, w: r.w, h: r.h }, 'chest', false);
  }
  const freePoint = (cx, cy, rad, clear, tries) => {
    for (let t = 0; t < (tries || 300); t++) {
      const x = cx + rf(-rad, rad), y = cy + rf(-rad, rad);
      if (freeAt({ x: x - 0.5, y: y - 0.5, w: 1, h: 1 }, clear)) return { x, y };
    }
    return null;
  };
  const hatch = freePoint(MW / 2, MH / 2, 40, 1.2, 600);
  const kspawn = freePoint(MW / 2, MH / 2, 10, 0.8, 600);
  if (!hatch || !kspawn) return null;
  // survivor spawns: two groups far from killer
  const far = shuffle(zones.filter(z => dist(z.cx, z.cy, kspawn.x, kspawn.y) > 32));
  if (far.length < 2) return null;
  const sspawn = [];
  for (let g = 0; g < 2; g++) for (let i = 0; i < 2; i++) {
    const p = freePoint(far[g].cx, far[g].cy, 9, 0.8, 400); if (!p) return null; sspawn.push(p);
  }
  const map = { MW, MH, solids, windows, pallets, gens, hooks, chests, gates, hatch, kspawn, sspawn, zones };
  buildDerived(map);
  if (!checkConnectivity(map)) return null;
  return map;
}

function buildDerived(map) {
  map.sight = map.solids.filter(r => r.see);
  map.hashSolid = makeHash(map.solids, 4);
  map.hashSight = makeHash(map.sight, 4);
  buildNav(map);
}
G.buildDerived = buildDerived;
// plain data for the network; the receiver calls buildDerived()
G.serializeMap = function (m) {
  const r1 = v => Math.round(v * 1000) / 1000;
  const R = o => ({ x: r1(o.x), y: r1(o.y), w: r1(o.w), h: r1(o.h) });
  return {
    seed: m.seed, MW: m.MW, MH: m.MH,
    solids: m.solids.map(o => Object.assign(R(o), { k: o.k, see: o.see })),
    windows: m.windows.map(o => Object.assign(R(o), { id: o.id, ax: o.ax })),
    pallets: m.pallets.map(o => Object.assign(R(o), { id: o.id, ax: o.ax })),
    gens: m.gens.map(o => Object.assign(R(o), { id: o.id })),
    hooks: m.hooks.map(o => ({ id: o.id, x: r1(o.x), y: r1(o.y) })),
    chests: m.chests.map(o => Object.assign(R(o), { id: o.id })),
    gates: m.gates.map(g => ({ id: g.id, side: g.side, nx: g.nx, ny: g.ny, door: R(g.door), esc: R(g.esc), sw: R(g.sw) })),
    hatch: m.hatch, kspawn: m.kspawn, sspawn: m.sspawn,
  };
};

// ---------- navigation grid ----------
function buildNav(map) {
  const cs = C.CELL, cols = Math.round(C.MW / cs), rows = Math.round(C.MH / cs);
  const blk = new Uint8Array(cols * rows), spec = new Int16Array(cols * rows);
  const R = C.R + 0.05, tmp = [];
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const x = (gx + 0.5) * cs, y = (gy + 0.5) * cs, i = gy * cols + gx;
    tmp.length = 0; map.hashSolid.query(x - 1, y - 1, x + 1, y + 1, tmp);
    for (const r of tmp) if (distRect(x, y, r) < R) { blk[i] = 1; break; }
    if (x < 0.5 || y < 0.5 || x > C.MW - 0.5 || y > C.MH - 0.5) blk[i] = 1;
    if (blk[i]) continue;
    for (const w of map.windows) if (distRect(x, y, w) < R) { spec[i] = 1 + w.id; break; }
    if (spec[i]) continue;
    for (const p of map.pallets) if (distRect(x, y, p) < R) { spec[i] = 1000 + p.id; break; }
    if (spec[i]) continue;
    for (const g of map.gates) if (distRect(x, y, g.door) < R) { spec[i] = 2000 + g.id; break; }
  }
  map.nav = { cols, rows, cs, blk, spec, g: new Float32Array(cols * rows), par: new Int32Array(cols * rows), stamp: new Uint32Array(cols * rows), closed: new Uint32Array(cols * rows), st: 0 };
}
G.cellOf = (map, x, y) => {
  const n = map.nav; const gx = clamp(Math.floor(x / n.cs), 0, n.cols - 1), gy = clamp(Math.floor(y / n.cs), 0, n.rows - 1);
  return gy * n.cols + gx;
};
G.cellXY = (map, i) => { const n = map.nav; return [((i % n.cols) + 0.5) * n.cs, (Math.floor(i / n.cols) + 0.5) * n.cs]; };

// state is game (for pallets/gates); role 's' or 'k'. returns extra cost or -1 (blocked)
function cellCost(map, state, i, role) {
  const n = map.nav;
  if (n.blk[i]) return -1;
  const s = n.spec[i];
  if (!s) return 0;
  if (s < 1000) return role === 'k' ? 10 : 3;          // window
  if (s < 2000) {
    const st = state ? state.pallets[s - 1000].st : 0;   // 0 up 1 down 2 broken
    if (st === 1) return role === 'k' ? 12 : 4;
    return 0;
  }
  const gi = s - 2000; if (state && state.gates[gi].open) return 0; return -1;
}
G.cellCost = cellCost;
function cellPlain(map, state, i) {
  const n = map.nav; if (n.blk[i]) return false;
  const s = n.spec[i]; if (!s) return true;
  if (s < 1000) return false;
  if (s < 2000) return !state || state.pallets[s - 1000].st !== 1;
  return !!(state && state.gates[s - 2000].open);
}
G.cellPlain = cellPlain;

// binary heap A*
function astar(map, state, sx, sy, tx, ty, role, maxIter) {
  const n = map.nav, cols = n.cols, rows = n.rows;
  let s = G.cellOf(map, sx, sy), t = G.cellOf(map, tx, ty);
  if (cellCost(map, state, t, role) < 0) { t = nearestOpen(map, state, tx, ty, role); if (t < 0) return null; }
  if (cellCost(map, state, s, role) < 0) { s = nearestOpen(map, state, sx, sy, role); if (s < 0) return null; }
  n.st++; const st = n.st;
  const heap = [], hf = [];
  const push = (i, f) => { heap.push(i); hf.push(f); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= hf[k]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; [hf[p], hf[k]] = [hf[k], hf[p]]; k = p; } };
  const pop = () => { const top = heap[0]; const li = heap.pop(), lf = hf.pop(); if (heap.length) { heap[0] = li; hf[0] = lf; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && hf[l] < hf[m]) m = l; if (r < heap.length && hf[r] < hf[m]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; [hf[m], hf[k]] = [hf[k], hf[m]]; k = m; } } return top; };
  const txc = t % cols, tyc = Math.floor(t / cols);
  const h = i => { const dx = Math.abs(i % cols - txc), dy = Math.abs(Math.floor(i / cols) - tyc); return (dx + dy) + (1.4142 - 2) * Math.min(dx, dy); };
  n.g[s] = 0; n.stamp[s] = st; n.par[s] = -1; push(s, h(s));
  let it = 0; maxIter = maxIter || 40000;
  while (heap.length) {
    const c = pop();
    if (n.closed[c] === st) continue; n.closed[c] = st;
    if (c === t) break;
    if (++it > maxIter) return null;
    const cx = c % cols, cy = (c - cx) / cols;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const ni = ny * cols + nx;
      const cc = cellCost(map, state, ni, role); if (cc < 0) continue;
      if (dx && dy) { if (cellCost(map, state, cy * cols + nx, role) < 0 || cellCost(map, state, ny * cols + cx, role) < 0) continue; }
      const ng = n.g[c] + (dx && dy ? 1.4142 : 1) + cc;
      if (n.stamp[ni] !== st || ng < n.g[ni]) { n.stamp[ni] = st; n.g[ni] = ng; n.par[ni] = c; if (n.closed[ni] !== st) push(ni, ng + h(ni)); }
    }
  }
  if (n.closed[t] !== st) return null;
  const path = []; let c = t; while (c >= 0 && path.length < 5000) { path.push(c); if (c === s) break; c = n.par[c]; }
  path.reverse(); return path;
}
G.astar = astar;
function nearestOpen(map, state, x, y, role) {
  const n = map.nav; const c0 = G.cellOf(map, x, y); const cx0 = c0 % n.cols, cy0 = Math.floor(c0 / n.cols);
  for (let rad = 1; rad < 14; rad++) {
    let best = -1, bd = 1e9;
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
      const nx = cx0 + dx, ny = cy0 + dy; if (nx < 0 || ny < 0 || nx >= n.cols || ny >= n.rows) continue;
      const i = ny * n.cols + nx; if (cellCost(map, state, i, role) !== 0) continue;
      const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) return best;
  }
  return -1;
}
G.nearestOpen = nearestOpen;
// straight line walkable without specials (sampled)
function lineClear(map, state, ax, ay, bx, by) {
  const d = dist(ax, ay, bx, by), steps = Math.ceil(d / 0.25);
  for (let k = 1; k <= steps; k++) {
    const t = k / steps; if (!cellPlain(map, state, G.cellOf(map, ax + (bx - ax) * t, ay + (by - ay) * t))) return false;
  }
  return true;
}
G.lineClear = lineClear;

function checkConnectivity(map) {
  const n = map.nav, seen = new Uint8Array(n.cols * n.rows);
  const start = G.cellOf(map, map.sspawn[0].x, map.sspawn[0].y);
  if (n.blk[start]) return false;
  const q = [start]; seen[start] = 1;
  const passable = i => !n.blk[i] && (n.spec[i] < 2000);
  while (q.length) {
    const c = q.pop(); const cx = c % n.cols, cy = (c - cx) / n.cols;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= n.cols || ny >= n.rows) continue;
      const ni = ny * n.cols + nx; if (!seen[ni] && passable(ni)) { seen[ni] = 1; q.push(ni); }
    }
  }
  const reach = (x, y, rad) => {
    for (let dy = -rad; dy <= rad; dy += n.cs) for (let dx = -rad; dx <= rad; dx += n.cs) {
      const i = G.cellOf(map, x + dx, y + dy); if (seen[i]) return true;
    }
    return false;
  };
  if (!reach(map.kspawn.x, map.kspawn.y, 0.5)) return false;
  for (const p of map.sspawn) if (!reach(p.x, p.y, 0.5)) return false;
  for (const g of map.gens) if (!reach(g.x + g.w / 2, g.y + g.h / 2, 1.6)) return false;
  for (const h of map.hooks) if (!reach(h.x, h.y, 1.2)) return false;
  for (const g of map.gates) if (!reach(g.sw.x + 0.35, g.sw.y + 0.35, 1.2)) return false;
  if (!reach(map.hatch.x, map.hatch.y, 0.8)) return false;
  for (const c of map.chests) if (!reach(c.x + c.w / 2, c.y + c.h / 2, 1.3)) return false;
  // also: no isolated pockets bigger than tiny ones (enclosed spaces) are fine since nothing important is there
  return true;
}

// ---------- geometry: collision, sight ----------
// dynamic blockers for movement: windows, dropped pallets, closed doors
function blockersNear(game, x, y, rad, out) {
  out = out || [];
  game.map.hashSolid.query(x - rad, y - rad, x + rad, y + rad, out);
  const m = game.map;
  for (const w of m.windows) if (Math.abs(w.x - x) < rad + 2 && Math.abs(w.y - y) < rad + 2) out.push(w);
  for (const p of m.pallets) if (game.pallets[p.id].st === 1 && Math.abs(p.x - x) < rad + 2 && Math.abs(p.y - y) < rad + 2) out.push(p);
  for (const g of m.gates) if (!game.gates[g.id].open && Math.abs(g.door.x - x) < rad + 4 && Math.abs(g.door.y - y) < rad + 4) out.push(g.door);
  return out;
}
G.blockersNear = blockersNear;
function collides(game, x, y, r) {
  const list = blockersNear(game, x, y, r + 0.5);
  for (const b of list) if (distRect(x, y, b) < r - 0.02) return true;
  return x < r || y < r || x > C.MW - r || y > C.MH - r;
}
G.collides = collides;
function moveCircle(game, a, dx, dy) {
  const r = a.r, len = Math.hypot(dx, dy), steps = Math.max(1, Math.ceil(len / 0.2));
  const sx = dx / steps, sy = dy / steps, list = [];
  for (let s = 0; s < steps; s++) {
    a.x += sx; a.y += sy;
    list.length = 0; blockersNear(game, a.x, a.y, r + 0.6, list);
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const b of list) {
        const cx = clamp(a.x, b.x, b.x + b.w), cy = clamp(a.y, b.y, b.y + b.h);
        let ex = a.x - cx, ey = a.y - cy; const d = Math.hypot(ex, ey);
        if (d < r) {
          if (d < 1e-6) { // centre inside rect: push out by the shortest axis
            const l = a.x - b.x, rr = b.x + b.w - a.x, t = a.y - b.y, bb = b.y + b.h - a.y, mn = Math.min(l, rr, t, bb);
            if (mn === l) a.x = b.x - r; else if (mn === rr) a.x = b.x + b.w + r; else if (mn === t) a.y = b.y - r; else a.y = b.y + b.h + r;
          } else { a.x = cx + ex / d * r; a.y = cy + ey / d * r; }
          moved = true;
        }
      }
      if (!moved) break;
    }
    a.x = clamp(a.x, r, C.MW - r); a.y = clamp(a.y, r, C.MH - r);
  }
}
G.moveCircle = moveCircle;

function rayRect(ox, oy, dx, dy, r) {
  let tmin = 0, tmax = 1e9;
  if (Math.abs(dx) < 1e-9) { if (ox < r.x || ox > r.x + r.w) return -1; }
  else { let t1 = (r.x - ox) / dx, t2 = (r.x + r.w - ox) / dx; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); }
  if (Math.abs(dy) < 1e-9) { if (oy < r.y || oy > r.y + r.h) return -1; }
  else { let t1 = (r.y - oy) / dy, t2 = (r.y + r.h - oy) / dy; if (t1 > t2) { const t = t1; t1 = t2; t2 = t; } tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); }
  if (tmax < tmin) return -1;
  return tmin;
}
function los(map, ax, ay, bx, by) {
  const tmp = map._losTmp || (map._losTmp = []); tmp.length = 0;
  map.hashSight.query(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by), tmp);
  const dx = bx - ax, dy = by - ay;
  for (const r of tmp) {
    if (inRect(ax, ay, r)) continue;
    const t = rayRect(ax, ay, dx, dy, r); if (t >= 0 && t < 1) return false;
  }
  return true;
}
G.los = los;
// visibility polygon (array of [x,y]); cone: half angle (or 0 for full circle), farR inside cone/circle, nearR outside cone
function visPoly(map, ex, ey, dir, cone, farR, nearR) {
  const rects = []; map.hashSight.query(ex - farR, ey - farR, ex + farR, ey + farR, rects);
  const use = rects.filter(r => !inRect(ex, ey, r));
  const angs = [];
  const full = !cone;
  const step = full ? 4 : 2;
  if (full) for (let a = 0; a < 360; a += step) angs.push(a * PI / 180);
  else {
    for (let a = -cone; a <= cone + 1e-6; a += step * PI / 180) angs.push(dir + a);
    angs.push(dir + cone - 1e-4, dir - cone + 1e-4, dir + cone + 1e-4, dir - cone - 1e-4);
    for (let a = 0; a < 360; a += 12) angs.push(a * PI / 180);
  }
  for (const r of use) for (const [cx, cy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
    if (dist(ex, ey, cx, cy) > farR + 1) continue;
    const a = Math.atan2(cy - ey, cx - ex); angs.push(a - 0.0005, a + 0.0005);
  }
  const pts = [];
  for (const a0 of angs) {
    const a = Math.atan2(Math.sin(a0), Math.cos(a0));
    const inCone = full || Math.abs(angDiff(a, dir)) <= cone;
    const R = inCone ? farR : nearR;
    const dx = Math.cos(a), dy = Math.sin(a);
    let t = R;
    for (const r of use) { const tt = rayRect(ex, ey, dx, dy, r); if (tt >= 0 && tt < t) t = tt; }
    pts.push([a, ex + dx * t, ey + dy * t]);
  }
  pts.sort((p, q) => p[0] - q[0]);
  return pts;
}
G.visPoly = visPoly;

root.FG = G;
if (typeof module !== 'undefined' && module.exports) module.exports = G;
})(typeof window !== 'undefined' ? window : globalThis);
