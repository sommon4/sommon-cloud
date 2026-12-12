/* FOGBOUND - match simulation + bots. Shared by server and browser. */
(function (root) {
'use strict';
const G = (typeof module !== 'undefined' && module.exports) ? require('./game.js') : root.FG;
const C = G.C, dist = G.dist, clamp = G.clamp, distRect = G.distRect, angDiff = G.angDiff;
const PI = Math.PI;

const DIFF = {
  easy:   { kspd: 0.88, vis: 14, atk: 1.9, react: 0.6, kick: 9,    veil: false, track: false, sc: [0.15, 0.62], pal: 2.9, wig: 0.42, unhookWait: 12 },
  normal: { kspd: 0.87, vis: 18, atk: 2.4, react: 0.35, kick: 0.45, veil: true,  track: true,  sc: [0.25, 0.65], pal: 3.8, wig: 0.30, unhookWait: 7 },
  hard:   { kspd: 0.98, vis: 22, atk: 2.6, react: 0.15, kick: 0.15, veil: true,  track: true,  sc: [0.45, 0.51], pal: 4.2, wig: 0.22, unhookWait: 4 },
};
G.DIFF = DIFF;
const ALIVE = { free: 1, dying: 1, carried: 1, hooked: 1 };
const ITEMS = { kit: { name: 'Med-kit', ch: C.KIT_CH }, fl: { name: 'Flashlight', ch: C.FL_CH }, tb: { name: 'Toolbox', ch: C.TB_CH }, fc: { name: 'Firecracker', ch: 1 } };
G.ITEMS = ITEMS;
function rollItem(r) { const x = r(); return x < 0.34 ? 'kit' : x < 0.6 ? 'fl' : x < 0.84 ? 'tb' : 'fc'; }
function newItem(k) { return { k, ch: ITEMS[k].ch }; }


class Game {
  constructor(opts) {
    this.seed = opts.seed >>> 0;
    this.map = G.genMap(this.seed);
    this.diff = DIFF[opts.diff] ? opts.diff : 'normal';
    this.D = DIFF[this.diff];
    this.R = G.makeRules(opts.rules);
    this.rnd = G.rng32(this.seed ^ 0x9e3779b9);
    this.time = 0; this.events = []; this.over = false; this.result = null; this.scN = 0; this.tickN = 0;
    const m = this.map;
    this.gens = m.gens.map(g => ({ id: g.id, prog: 0, done: false, regress: false, rep: 0 }));
    this.pallets = m.pallets.map(p => ({ id: p.id, st: 0 }));
    this.gates = m.gates.map(g => ({ id: g.id, prog: 0, open: false }));
    this.hooks = m.hooks.map(h => ({ id: h.id, occ: -1, broken: 0 }));
    this.chests = (m.chests || []).map(c => ({ id: c.id, open: false, prog: 0 }));
    this.fcs = [];
    this.powered = false; this.hatch = 0; this.egc = -1; this.gensDone = 0;
    this.markLog = []; this.lastNoise = null;
    this.actors = [];
    if (!this.R.ITEMS) this.chests.forEach(c => { c.open = true; });
    const roster = opts.roster || [];
    for (let id = 0; id < 5; id++) {
      const r = roster.find(x => x.slot === id) || { slot: id, bot: true };
      const isK = id === 0;
      const sp = isK ? m.kspawn : m.sspawn[id - 1];
      const a = {
        id, role: isK ? 'k' : 's', bot: !!r.bot, pid: r.pid || null,
        name: r.name || (isK ? G.KILLER_NAME : G.SURV_NAMES[id - 1]),
        color: isK ? '#c33' : G.SURV_COLORS[id - 1],
        x: sp.x, y: sp.y, dir: isK ? Math.atan2(m.MH / 2 - sp.y, m.MW / 2 - sp.x) : this.rnd() * PI * 2,
        r: isK ? C.KR : C.R, st: 'free', act: null, tp: 0, spd: 0, held: false,
        inp: { mx: 0, my: 0, run: true, cr: false, act: false, it: false, fa: 0, dir: 0, sp: 0, q: 0, att: 0, rmb: 0, wig: 0, pref: null },
        last: { sp: 0, q: 0, att: 0, rmb: 0, wig: 0 }, pend: null, lastAcc: 0,
        hist: [], mv: 0, markT: 0, bloodT: 0,
        stats: { gens: 0, heals: 0, unhooks: 0, hits: 0, hooks: 0, downs: 0, breaks: 0, kicks: 0, stuns: 0, checks: 0, blinds: 0, chests: 0 },
      };
      a.inp.dir = a.dir;
      if (isK) Object.assign(a, { carry: -1, cd: 0, cdHit: false, veil: 0, veilT: 0, blind: 0, blindExp: 0, blindImm: 0, chaseT: 0, chaseSeen: -99 });
      else Object.assign(a, { hp: 2, hookCount: 0, hookProg: 0, hookId: -1, bleed: this.R.BLEED, healProg: 0, haste: 0, burst: 0, exhaust: 0, wiggle: 0, wigT: 0, tries: 0, sc: null, res: '', item: null, reveal: 0, flOn: false, endur: 0, strikeUntil: -1, canStrike: false, camp: 0 });
      if (!isK && this.R.ITEMS) a.item = newItem(rollItem(this.rnd));
      a.ai = { mem: {}, kSeen: -99, kx: 0, ky: 0 };
      this.actors.push(a);
    }
  }
  get killer() { return this.actors[0]; }
  survivors() { return this.actors.slice(1); }
  ev(e) { this.events.push(e); }
  noise(x, y) { this.ev({ k: 'nz', x: +x.toFixed(1), y: +y.toFixed(1) }); this.lastNoise = { x, y, t: this.time }; }
  snd(s, x, y) { this.ev({ k: 'snd', s, x: +x.toFixed(1), y: +y.toFixed(1) }); }
  msg(s) { this.ev({ k: 'msg', s }); }

  locked(a) {
    if (a.role === 's' && !(a.st === 'free' || a.st === 'dying')) return true;
    if (a.held) return true;
    if (a.act && a.act.type !== 'lunge') return true;
    return false;
  }
  speedOf(a) {
    if (a.role === 's') {
      if (a.st === 'dying') return C.S_CRAWL;
      let s = a.inp.cr ? C.S_CROUCH : a.inp.run ? C.S_RUN : C.S_WALK;
      if (!a.inp.cr && a.inp.run && (a.haste > 0 || a.burst > 0)) s *= 1.5;
      return s;
    }
    const m = a.bot ? this.D.kspd : 1;
    return this.killerSpeed(a) * m;
  }
  killerSpeed(a) {
    if (a.act && a.act.type === 'lunge') return C.K_LUNGE;
    if (a.veil === 1 || a.veil === 3) return C.K_VEILX;
    if (a.cd > 0) return a.cdHit ? C.K_CD_HIT : C.K_CD_MISS;
    if (a.veil === 2) return this.R.K_VEIL;
    if (a.carry >= 0) return this.R.K_CARRY;
    return this.R.K_SPD + 0.2 * this.bloodTier(a);
  }

  bloodTier(k) { return this.R.BLOODLUST ? Math.min(3, Math.floor((k.chaseT || 0) / 15)) : 0; }
  // ---------- input from a human client ----------
  setInput(id, m) {
    const a = this.actors[id]; if (!a || a.bot) return;
    const i = a.inp;
    i.mx = clamp(+m.mx || 0, -1, 1); i.my = clamp(+m.my || 0, -1, 1);
    i.run = !!m.run; i.cr = !!m.cr; i.act = !!m.act; i.it = !!m.it;
    if (isFinite(m.fa)) i.fa = +m.fa;
    if (isFinite(m.d)) i.dir = +m.d;
    for (const k of ['sp', 'q', 'att', 'rmb', 'wig']) if (Number.isFinite(m[k]) && m[k] >= i[k]) i[k] = Math.min(m[k], i[k] + 6);
    if (Number.isFinite(m.x) && Number.isFinite(m.y)) a.pend = { x: +m.x, y: +m.y };
  }
  skillResult(id, n, r) {
    const a = this.actors[id]; if (!a || !a.sc || a.sc.n !== n) return;
    this.resolveSC(a, r === 2 ? 2 : r === 1 ? 1 : 0);
  }

  // ---------- main tick ----------
  tick(dt) {
    if (this.over) return;
    this.time += dt; this.tickN++;
    const A = this.actors;
    for (const a of A) { a.px = a.x; a.py = a.y; a.spd = this.speedOf(a); }
    for (const a of A) if (a.bot) { if (a.role === 's') survThink(this, a, dt); else killThink(this, a, dt); }
    for (const a of A) this.handleInput(a, dt);
    for (const a of A) { a.spd = this.speedOf(a); this.applyMove(a, dt); }
    this.updateActions(dt);
    this.updateStatus(dt);
    this.checkLunge();
    for (const a of A) {
      a.mv = dist(a.x, a.y, a.px, a.py) / dt;
      a.hist.push([a.x, a.y]); if (a.hist.length > 8) a.hist.shift();
    }
    this.checkOver();
  }

  applyMove(a, dt) {
    if (a.role === 's' && a.st === 'carried') { const k = this.killer; a.x = k.x; a.y = k.y; return; }
    if (this.locked(a)) { a.pend = null; return; }
    if (!a.bot) {
      if (a.pend) {
        const p = a.pend; a.pend = null;
        const el = Math.min(0.5, this.time - a.lastAcc);
        const allowed = Math.max(a.spd, C.K_LUNGE * (a.role === 'k' ? 1 : 0), a.role === 's' ? C.S_RUN * 1.5 : 0) * el * 1.25 + 0.4;
        const d = dist(a.x, a.y, p.x, p.y);
        if (d <= allowed && !G.collides(this, p.x, p.y, a.r * 0.8)) {
          if (d > 0.01 && a.role === 's') a.dir = Math.atan2(p.y - a.y, p.x - a.x);
          a.x = p.x; a.y = p.y;
        } else if (d > 0.05) a.tp++;
        a.lastAcc = this.time;
      } else a.lastAcc = Math.max(a.lastAcc, this.time - 0.5);
      if (a.role === 'k') a.dir = a.inp.dir;
      return;
    }
    let mx = a.inp.mx, my = a.inp.my;
    if (a.role === 'k') {
      a.dir = turnTo(a.dir, a.inp.dir, (a.act && a.act.type === 'lunge' ? 4 : 9) * dt);
      if (a.act && a.act.type === 'lunge') { mx = Math.cos(a.dir); my = Math.sin(a.dir); }
    }
    const l = Math.hypot(mx, my); if (l < 0.05) return;
    mx /= l; my /= l;
    if (a.role === 's') a.dir = Math.atan2(my, mx);
    G.moveCircle(this, a, mx * a.spd * dt, my * a.spd * dt);
  }

  handleInput(a, dt) {
    const i = a.inp, l = a.last;
    const dsp = i.sp - l.sp, dq = i.q - l.q, datt = i.att - l.att, drmb = i.rmb - l.rmb, dwig = i.wig - l.wig;
    l.sp = i.sp; l.q = i.q; l.att = i.att; l.rmb = i.rmb; l.wig = i.wig;
    if (a.role === 's') {
      if (a.st === 'carried') {
        if (dsp > 0 && a.canStrike) { this.breakFree(a); return; }
        if (dwig > 0 && this.time >= a.wigT) { a.wiggle += 1 / C.WIGGLE_N; a.wigT = this.time + 0.11; if (a.wiggle >= 1) this.wiggleFree(a); }
        return;
      }
      if (a.st === 'hooked') { if (dsp > 0) this.selfUnhook(a); return; }
      if (a.st !== 'free') return;
      if (dq > 0 && a.exhaust <= 0 && !a.act && a.inp.run) { a.burst = C.BURST_T; a.exhaust = C.EXHAUST_T; this.snd('burst', a.x, a.y); }
      if (dsp > 0 && !a.act && !a.sc) this.survSpace(a);
      this.useItem(a, i);
      if (i.act && !a.act) this.survInteract(a);
      if (a.act && a.act.hold && !i.act && a.act.type !== 'selfheal') this.endAct(a);
    } else {
      if (drmb > 0 && !a.act && a.cd <= 0 && a.carry < 0) {
        if (a.veil === 0) { a.veil = 1; a.veilT = C.VEIL_IN; this.snd('veil', a.x, a.y); }
        else if (a.veil === 2) { a.veil = 3; a.veilT = C.VEIL_OUT; this.snd('unveil', a.x, a.y); }
      }
      if (datt > 0) {
        if (a.veil === 2 && !a.act) { a.veil = 3; a.veilT = C.VEIL_OUT; this.snd('unveil', a.x, a.y); }
        else if (!a.act && a.cd <= 0 && a.carry < 0 && a.veil === 0) { a.act = { type: 'lunge', t: 0, dur: C.LUNGE_T }; this.snd('swing', a.x, a.y); }
      }
      if (dsp > 0 && !a.act) this.killerAction(a);
    }
  }

  // ---------- survivor actions ----------
  findVault(a, rects, kind) {
    for (const o of rects) {
      const t = vaultTarget(this, a, o); if (t) return { o, t };
    }
    return null;
  }
  survSpace(a) {
    const m = this.map;
    const moving = Math.hypot(a.inp.mx, a.inp.my) > 0.3 && a.inp.run && !a.inp.cr;
    const w = this.findVault(a, m.windows);
    if (w) { const fast = moving; this.startVault(a, w, fast ? C.V_WIN_FAST : C.V_WIN_SLOW, fast); return; }
    for (const p of m.pallets) {
      if (this.pallets[p.id].st === 0 && distRect(a.x, a.y, p) <= a.r + 0.55) { a.act = { type: 'pdrop', t: 0, dur: C.PDROP_T, pid: p.id }; return; }
    }
    const down = m.pallets.filter(p => this.pallets[p.id].st === 1);
    const pv = this.findVault(a, down);
    if (pv) { const fast = moving; this.startVault(a, pv, fast ? C.V_PAL_FAST : C.V_PAL_SLOW, fast); }
  }
  startVault(a, v, dur, loud) {
    a.act = { type: 'vault', t: 0, dur, sx: a.x, sy: a.y, tx: v.t[0], ty: v.t[1] };
    if (loud) this.noise(a.x, a.y);
    this.snd(a.role === 'k' ? 'kvault' : 'vault', a.x, a.y);
  }
  survInteract(a) {
    const cands = [];
    const pref = a.inp.pref;
    for (const s of this.survivors()) {
      if (s === a) continue;
      if (s.st === 'hooked' && dist(a.x, a.y, s.x, s.y) <= 1.7) cands.push({ p: 6, type: 'unhook', id: s.id });
      if (s.st === 'dying' && !s.held && dist(a.x, a.y, s.x, s.y) <= 1.5) cands.push({ p: 5, type: 'heal', id: s.id });
      if (s.st === 'free' && s.hp === 1 && dist(a.x, a.y, s.x, s.y) <= 1.5) cands.push({ p: 1, type: 'heal', id: s.id });
    }
    this.map.gates.forEach((g, gi) => {
      if (this.powered && !this.gates[gi].open && distRect(a.x, a.y, g.sw) <= 1.1) cands.push({ p: 4, type: 'gate', id: gi });
    });
    if (this.hatch === 1 && dist(a.x, a.y, this.map.hatch.x, this.map.hatch.y) <= 1.3) cands.push({ p: 7, type: 'hatch', id: 0 });
    this.map.chests.forEach((c, ci) => { if (!this.chests[ci].open && distRect(a.x, a.y, c) <= a.r + 0.6) cands.push({ p: 3, type: 'chest', id: ci }); });
    if (this.egc < 0) this.map.gens.forEach((g, gi) => {
      if (!this.gens[gi].done && distRect(a.x, a.y, g) <= a.r + 0.65) cands.push({ p: 2, type: 'repair', id: gi });
    });
    if (!cands.length) return;
    let c = null;
    if (pref) c = cands.find(x => x.type === pref.type && x.id === pref.id);
    if (!c) { cands.sort((x, y) => y.p - x.p); c = cands[0]; }
    if (c.type === 'unhook') a.act = { type: 'unhook', t: 0, dur: C.UNHOOK_T, target: c.id };
    else if (c.type === 'hatch') a.act = { type: 'hatch', t: 0, dur: C.HATCH_T };
    else a.act = { type: c.type, t: 0, hold: true, target: c.id };
    if (c.type === 'repair') { const gs = this.gens[c.id]; if (gs.regress) { gs.regress = false; } }
  }
  endAct(a) { a.act = null; if (a.role === 's') a.sc = null; }

  selfUnhook(a) {
    if (a.camp >= 1) { this.unhook(a, null); this.msg(a.name + ' escaped the hook (the killer stayed too close)'); return; }
    if (a.hookCount !== 1 || a.hookProg >= 0.5 || a.tries >= 3) return;
    a.tries++;
    if (this.rnd() < C.SELF_UNHOOK) { this.unhook(a, null); this.msg(a.name + ' escaped the hook'); }
    else { a.hookProg = Math.min(0.49, a.hookProg + 0.08); this.snd('fail', a.x, a.y); }
  }
  unhook(s, rescuer) {
    const h = this.map.hooks[s.hookId]; this.hooks[s.hookId].occ = -1;
    let ang = rescuer ? Math.atan2(rescuer.y - h.y, rescuer.x - h.x) : this.rnd() * PI * 2;
    const p = freeSpotNear(this, h.x, h.y, ang, s.r);
    s.x = p[0]; s.y = p[1]; s.st = 'free'; s.hp = 1; s.hookId = -1; s.haste = 1.5; s.tp++; s.healProg = 0; s.camp = 0;
    s.endur = C.ENDUR_T; s.strikeUntil = this.time + C.STRIKE_T;
    if (rescuer) { rescuer.stats.unhooks++; this.msg(rescuer.name + ' rescued ' + s.name); }
    this.snd('unhook', s.x, s.y);
  }
  wiggleFree(s) {
    const k = this.killer;
    k.carry = -1; k.act = { type: 'stun', t: 0, dur: C.STUN_WIGGLE }; if (!k.bot) k.tp++;
    const p = freeSpotNear(this, k.x, k.y, k.dir + PI, s.r);
    s.x = p[0]; s.y = p[1]; s.st = 'free'; s.hp = 1; s.wiggle = 0; s.haste = 1.0; s.tp++;
    this.msg(s.name + ' wiggled free'); this.snd('stun', k.x, k.y);
  }

  revealS(s) { s.reveal = C.REVEAL_T; this.ev({ k: 'reveal', id: s.id }); }
  // ---------- items ----------
  useItem(a, i) {
    const it = a.item;
    a.flOn = false;
    if (!i.it || !it || it.ch <= 0 || a.act) return;
    if (it.k === 'fl') { a.flOn = true; a.flAim = i.fa; return; }
    if (it.k === 'kit') { if (a.hp === 1) a.act = { type: 'selfheal', t: 0, hold: true }; return; }
    if (it.k === 'tb') {
      for (const h of this.map.hooks) { const hs = this.hooks[h.id]; if (hs.occ < 0 && hs.broken <= 0 && dist(a.x, a.y, h.x, h.y) <= 1.7) { a.act = { type: 'sabotage', t: 0, dur: C.TB_SAB_T, hook: h.id }; this.snd('breakstart', a.x, a.y); return; } }
      return;
    }
    if (it.k === 'fc' && !a.fcT) { it.ch = 0; this.fcs.push({ x: a.x, y: a.y, t: C.FC_FUSE, by: a.id }); this.snd('fuse', a.x, a.y); this.ev({ k: 'fc', x: +a.x.toFixed(2), y: +a.y.toFixed(2) }); }
  }
  blindKiller(by, how) {
    const k = this.killer;
    if (k.blindImm > 0) return;
    k.blind = this.R.BLIND_T; k.blindImm = this.R.BLIND_IMMUNE + this.R.BLIND_T; k.blindExp = 0;
    if (by) by.stats.blinds++;
    this.snd('blind', k.x, k.y);
    if (k.act && (k.act.type === 'pickup' || k.act.type === 'hook' || k.act.type === 'lunge')) { const t = k.act.target; k.act = null; if (t != null && this.actors[t]) this.actors[t].held = false; }
    if (k.carry >= 0) {
      const s = this.actors[k.carry]; k.carry = -1;
      const sp = freeSpotNear(this, k.x, k.y, k.dir + PI, s.r); s.x = sp[0]; s.y = sp[1]; s.st = 'free'; s.hp = 1; s.wiggle = 0; s.haste = 1.5; s.tp++;
      this.msg((by ? by.name : 'A survivor') + ' saved ' + s.name + ' with a ' + how + '!');
    } else this.msg((by ? by.name : 'A survivor') + ' blinded ' + k.name + ' with a ' + how);
  }
  breakFree(s) {
    const k = this.killer; s.canStrike = false; s.strikeUntil = -1;
    k.carry = -1; k.act = { type: 'stun', t: 0, dur: C.STRIKE_STUN }; if (!k.bot) k.tp++;
    const p = freeSpotNear(this, k.x, k.y, k.dir + PI, s.r);
    s.x = p[0]; s.y = p[1]; s.st = 'free'; s.hp = 1; s.wiggle = 0; s.haste = 2; s.tp++;
    this.msg(s.name + ' broke free and stunned ' + k.name + '!'); this.snd('stun', k.x, k.y);
  }

  // ---------- killer actions ----------
  killerAction(a) {
    const m = this.map;
    if (a.carry >= 0) {
      if (a.veil) return;
      let best = null, bd = 1.9;
      for (const h of m.hooks) { if (this.hooks[h.id].occ >= 0 || this.hooks[h.id].broken > 0) continue; const d = dist(a.x, a.y, h.x, h.y); if (d < bd) { bd = d; best = h; } }
      if (best) { a.act = { type: 'hook', t: 0, dur: C.HOOK_T, hook: best.id }; this.snd('hookstart', a.x, a.y); }
      else a.act = { type: 'drop', t: 0, dur: C.DROP_T };
      return;
    }
    if (a.veil === 0 || a.veil === 2) {
      // vault and break are allowed while veiled; the rest need the veil down
      if (a.veil === 0) for (const s of this.survivors()) {
        if (s.st === 'dying' && !s.held && dist(a.x, a.y, s.x, s.y) <= 1.7) { a.act = { type: 'pickup', t: 0, dur: C.PICK_T, target: s.id }; s.held = true; s.act = null; return; }
      }
      for (const p of m.pallets) if (this.pallets[p.id].st === 1 && distRect(a.x, a.y, p) <= a.r + 0.55) { a.act = { type: 'break', t: 0, dur: C.BREAK_T, pid: p.id }; this.snd('breakstart', a.x, a.y); return; }
      const w = this.findVault(a, m.windows);
      if (w) { this.startVault(a, w, C.V_KILLER, false); return; }
      if (a.veil === 2) return;
      for (const g of m.gens) {
        const gs = this.gens[g.id];
        if (!gs.done && gs.prog > 0 && !gs.regress && gs.rep === 0 && distRect(a.x, a.y, g) <= a.r + 0.6) { a.act = { type: 'kick', t: 0, dur: C.KICK_T, gid: g.id }; return; }
      }
      if (this.hatch === 1 && dist(a.x, a.y, m.hatch.x, m.hatch.y) <= 1.6) { a.act = { type: 'closehatch', t: 0, dur: C.CLOSEHATCH_T }; }
    }
  }

  // ---------- action progress ----------
  updateActions(dt) {
    for (const a of this.actors) {
      const act = a.act; if (!act) continue;
      act.t += dt;
      const done = act.dur && act.t >= act.dur;
      switch (act.type) {
        case 'vault': {
          const p = Math.min(1, act.t / act.dur);
          a.x = act.sx + (act.tx - act.sx) * p; a.y = act.sy + (act.ty - act.sy) * p;
          if (done) { a.act = null; a.tp++; }
          break;
        }
        case 'pdrop': if (done) { a.act = null; this.dropPallet(a, act.pid); } break;
        case 'repair': {
          const g = this.map.gens[act.target];
          if (this.gens[act.target].done || distRect(a.x, a.y, g) > a.r + 0.8 || this.egc >= 0) this.endAct(a);
          break;
        }
        case 'heal': {
          const s = this.actors[act.target];
          const ok = (s.st === 'dying' && !s.held) || (s.st === 'free' && s.hp === 1);
          if (!ok || dist(a.x, a.y, s.x, s.y) > 1.9) this.endAct(a);
          break;
        }
        case 'gate': {
          const gs = this.gates[act.target];
          if (gs.open || !this.powered) { this.endAct(a); break; }
          gs.prog += dt / C.GATE_T;
          if (gs.prog >= 1) { gs.prog = 1; gs.open = true; this.endAct(a); this.msg('An exit gate is open!'); this.snd('gate', a.x, a.y); this.noise(a.x, a.y); if (this.egc < 0) this.egc = this.R.EGC_T; }
          break;
        }
        case 'unhook': {
          const s = this.actors[act.target];
          if (s.st !== 'hooked') { a.act = null; break; }
          if (done) { a.act = null; this.unhook(s, a); }
          break;
        }
        case 'hatch': if (done) { a.act = null; this.escape(a, 'hatch'); } break;
        case 'chest': {
          const cs = this.chests[act.target];
          if (cs.open || distRect(a.x, a.y, this.map.chests[act.target]) > a.r + 0.9) { this.endAct(a); break; }
          cs.prog += dt / C.CHEST_T;
          if (cs.prog >= 1) {
            cs.open = true; this.endAct(a); a.stats.chests++;
            if (a.item && a.item.ch > 0 && this.rnd() < 0.5) { a.item.ch = ITEMS[a.item.k].ch; this.ev({ k: 'item', to: a.id, s: ITEMS[a.item.k].name + ' refilled' }); }
            else { a.item = newItem(rollItem(this.rnd)); this.ev({ k: 'item', to: a.id, s: 'You found a ' + ITEMS[a.item.k].name + '!' }); }
            this.snd('chest', a.x, a.y);
          }
          break;
        }
        case 'selfheal': {
          if (!a.item || a.item.k !== 'kit' || a.item.ch <= 0 || a.hp !== 1 || !a.inp.it) { this.endAct(a); break; }
          a.item.ch -= dt; a.healProg += dt / C.KIT_SELF;
          if (a.healProg >= 1) { a.healProg = 0; a.hp = 2; a.stats.heals++; this.endAct(a); this.snd('healed', a.x, a.y); }
          break;
        }
        case 'sabotage': {
          const hs = this.hooks[act.hook];
          if (!a.item || a.item.k !== 'tb' || hs.occ >= 0 || !a.inp.it) { this.endAct(a); break; }
          if (done) { a.act = null; hs.broken = C.SAB_T; a.item.ch = Math.max(0, a.item.ch - 10); this.snd('break', a.x, a.y); this.msg(a.name + ' sabotaged a hook'); }
          break;
        }
        case 'stun': if (done) { a.act = null; } break;
        case 'lunge': if (done) { a.act = null; a.cd = C.MISSCD; a.cdHit = false; } break;
        case 'pickup': {
          const s = this.actors[act.target];
          if (s.st !== 'dying') { a.act = null; s.held = false; break; }
          if (done) { a.act = null; s.held = false; s.st = 'carried'; s.act = null; s.wiggle = 0; a.carry = s.id; s.canStrike = this.time < s.strikeUntil; s.flOn = false; this.snd('pickup', a.x, a.y); }
          break;
        }
        case 'hook': if (done) { a.act = null; this.hookSurvivor(a, act.hook); } break;
        case 'drop': if (done) {
          a.act = null; const s = this.actors[a.carry]; a.carry = -1;
          if (s && s.st === 'carried') { const p = freeSpotNear(this, a.x, a.y, a.dir, s.r); s.x = p[0]; s.y = p[1]; s.st = 'dying'; s.tp++; }
        } break;
        case 'break': if (done) { a.act = null; a.chaseT = 0; this.pallets[act.pid].st = 2; a.stats.breaks++; this.snd('break', a.x, a.y); a.tp++; } break;
        case 'kick': if (done) {
          a.act = null; const gs = this.gens[act.gid];
          if (!gs.done) { gs.prog = Math.max(0, gs.prog - this.R.GEN_CH * 0.025); gs.regress = gs.prog > 0; a.stats.kicks++; this.snd('kick', a.x, a.y); }
        } break;
        case 'closehatch': if (done) {
          a.act = null; if (this.hatch === 1) { this.hatch = 2; this.power(); if (this.egc < 0) this.egc = this.R.EGC_T; this.msg('The hatch was closed. The gates are powered.'); this.snd('hatchclose', a.x, a.y); }
        } break;
      }
    }
  }

  dropPallet(a, pid) {
    const ps = this.pallets[pid]; if (ps.st !== 0) return;
    ps.st = 1; const p = this.map.pallets[pid];
    this.noise(p.x + p.w / 2, p.y + p.h / 2); this.snd('pallet', p.x + p.w / 2, p.y + p.h / 2);
    const k = this.killer;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const ksideX = Math.sign(k.x - cx) || 1, ksideY = Math.sign(k.y - cy) || 1;
    for (const o of this.actors) {
      if (o.role === 's' && o.st !== 'free' && o.st !== 'dying') continue;
      if (distRect(o.x, o.y, p) < o.r + (o.role === 'k' ? 0.35 : 0)) {
        if (o.role === 'k') {
          o.act = { type: 'stun', t: 0, dur: this.R.STUN_PALLET }; o.cd = 0; o.veil = 0; a.stats.stuns++;
          if (o.carry >= 0) { const s = this.actors[o.carry]; o.carry = -1; const sp = freeSpotNear(this, o.x, o.y, o.dir + PI, s.r); s.x = sp[0]; s.y = sp[1]; s.st = 'free'; s.hp = 1; s.tp++; this.msg(s.name + ' was saved by a pallet'); }
          this.snd('stun', o.x, o.y); this.msg(a.name + ' stunned ' + k.name + '!');
        }
        // push out to the side away from the killer for survivors, to the killer's own side for the killer
        let side;
        if (p.ax === 'x') { side = o.role === 'k' ? (Math.sign(o.x - cx) || ksideX) : -ksideX; o.x = cx + side * (p.w / 2 + o.r + 0.05); }
        else { side = o.role === 'k' ? (Math.sign(o.y - cy) || ksideY) : -ksideY; o.y = cy + side * (p.h / 2 + o.r + 0.05); }
        if (G.collides(this, o.x, o.y, o.r * 0.9)) { const sp = freeSpotNear(this, o.x, o.y, 0, o.r); o.x = sp[0]; o.y = sp[1]; }
        o.tp++;
      }
    }
  }
  hookSurvivor(k, hid) {
    const s = this.actors[k.carry]; k.carry = -1;
    if (!s || s.st !== 'carried') return;
    const h = this.map.hooks[hid];
    if (this.hooks[hid].occ >= 0 || this.hooks[hid].broken > 0) { const p = freeSpotNear(this, k.x, k.y, k.dir, s.r); s.x = p[0]; s.y = p[1]; s.st = 'dying'; s.tp++; return; }
    s.hookCount++; k.stats.hooks++;
    s.x = h.x; s.y = h.y; s.tp++;
    this.snd('hook', h.x, h.y);
    if (s.hookCount >= 3) { this.kill(s, 'sacrificed'); this.msg(s.name + ' was sacrificed'); return; }
    s.st = 'hooked'; s.hookId = hid; this.hooks[hid].occ = s.id; s.tries = 0; s.camp = 0; s.canStrike = false; s.strikeUntil = -1; s.endur = 0;
    if (s.hookCount === 2) s.hookProg = Math.max(s.hookProg, 0.5);
    this.msg(s.name + ' was hooked (' + (s.hookCount === 1 ? 'stage 1' : 'stage 2') + ')');
  }
  kill(s, how) {
    if (s.hookId >= 0) { this.hooks[s.hookId].occ = -1; s.hookId = -1; }
    s.st = 'dead'; s.res = how; s.act = null; s.sc = null;
    this.snd('death', s.x, s.y);
  }
  escape(s, how) {
    s.st = 'escaped'; s.res = 'escaped'; s.act = null; s.sc = null;
    this.msg(s.name + ' escaped' + (how === 'hatch' ? ' through the hatch' : '')); this.snd('escape', s.x, s.y);
  }
  power() {
    if (this.powered) return; this.powered = true;
    if (this.R.SECONDWIND) for (const s of this.survivors()) if (s.st === 'free') { if (s.hp === 1) s.hp = 2; s.haste = Math.max(s.haste, 3); }
    this.msg(this.R.SECONDWIND ? 'The exit gates are powered! Survivors get a second wind.' : 'The exit gates are powered!'); this.ev({ k: 'power' }); this.snd('power', C.MW / 2, C.MH / 2);
  }

  hit(k, s) {
    s.act = null; s.sc = null; s.flOn = false; k.stats.hits++; k.chaseT = 0;
    if (s.hp === 2) { s.hp = 1; s.haste = this.R.HASTE_T; this.snd('hit', s.x, s.y); }
    else if (s.endur > 0) { s.endur = 0; s.haste = this.R.HASTE_T; this.snd('hit', s.x, s.y); this.msg(s.name + ' took the hit and kept going (endurance)'); }
    else { s.hp = 0; s.st = 'dying'; s.bleed = this.R.BLEED; s.healProg = 0; k.stats.downs++; this.snd('down', s.x, s.y); this.msg(s.name + ' is down'); }
    // healers working on this survivor are interrupted
    for (const o of this.survivors()) if (o.act && o.act.type === 'heal' && o.act.target === s.id) this.endAct(o);
  }
  checkLunge() {
    const k = this.killer; if (!k.act || k.act.type !== 'lunge') return;
    const fx = k.x + Math.cos(k.dir) * 0.6, fy = k.y + Math.sin(k.dir) * 0.6;
    for (const s of this.survivors()) {
      if (s.st !== 'free') continue;
      const reach = C.HIT_REACH + s.r;
      let hit = dist(fx, fy, s.x, s.y) <= reach;
      if (!hit && !s.bot && s.hist.length > 4) { const h = s.hist[s.hist.length - 5]; hit = dist(fx, fy, h[0], h[1]) <= reach; }
      if (hit && G.los(this.map, k.x, k.y, s.x, s.y)) {
        k.act = null; k.cd = C.HITCD; k.cdHit = true; this.hit(k, s); if (k.ai) k.ai.chaseT = this.time; return;
      }
    }
  }

  // ---------- status timers ----------
  updateStatus(dt) {
    const S = this.survivors(), k = this.killer;
    // a survivor is only held while the killer is picking them up
    for (const s of S) if (s.held && !(k.act && k.act.type === 'pickup' && k.act.target === s.id)) s.held = false;
    // killer timers
    if (k.cd > 0) k.cd -= dt;
    // chase timer for bloodlust: a standing survivor close by and in sight of the killer
    if (!k.act && k.carry < 0 && k.veil === 0 && k.blind <= 0) {
      const near = S.some(s => s.st === 'free' && dist(s.x, s.y, k.x, k.y) < 12 && G.los(this.map, k.x, k.y, s.x, s.y));
      if (near) { k.chaseT += dt; k.chaseSeen = this.time; } else if (this.time - k.chaseSeen > 3) k.chaseT = 0;
    } else if (k.carry >= 0 || (k.act && k.act.type === 'stun')) k.chaseT = 0;
    if (k.blind > 0) k.blind -= dt;
    if (k.blindImm > 0) k.blindImm -= dt;
    // flashlight beams
    let lit = false;
    for (const s of S) {
      if (!s.flOn || !s.item || s.item.k !== 'fl') continue;
      s.item.ch -= dt; if (s.item.ch <= 0) { s.item.ch = 0; s.flOn = false; continue; }
      const d = dist(s.x, s.y, k.x, k.y);
      if (d > C.FL_RANGE || d < 0.3) continue;
      const toK = Math.atan2(k.y - s.y, k.x - s.x);
      if (Math.abs(angDiff(s.flAim, toK)) > C.FL_CONE) continue;
      if (Math.abs(angDiff(k.dir, toK + PI)) > 1.1) continue;      // the beam must hit the face
      if (!G.los(this.map, s.x, s.y, k.x, k.y)) continue;
      lit = true; k.blindExp += dt;
      if (k.blindExp >= this.R.FL_EXPOSE) {
        if (k.veil === 2 || k.veil === 1) { k.veil = 3; k.veilT = C.VEIL_OUT; k.blindExp = 0; this.snd('unveil', k.x, k.y); this.msg(s.name + ' burned ' + k.name + ' out of the Veil'); }
        else this.blindKiller(s, 'flashlight');
      }
    }
    if (!lit && k.blindExp > 0) k.blindExp = Math.max(0, k.blindExp - dt * 0.5);
    // firecrackers
    for (const f of this.fcs) {
      f.t -= dt;
      if (f.t <= 0) {
        this.snd('firecracker', f.x, f.y); this.noise(f.x, f.y);
        if (dist(f.x, f.y, k.x, k.y) <= C.FC_R && G.los(this.map, f.x, f.y, k.x, k.y)) this.blindKiller(this.actors[f.by], 'firecracker');
      }
    }
    this.fcs = this.fcs.filter(f => f.t > 0);
    for (const hs of this.hooks) if (hs.broken > 0) { hs.broken -= dt; if (hs.broken <= 0) hs.broken = 0; }
    if (k.veil === 1 || k.veil === 3) { k.veilT -= dt; if (k.veilT <= 0) k.veil = k.veil === 1 ? 2 : 0; }
    // generator repair count
    for (const gs of this.gens) gs.rep = 0;
    const healers = {};
    for (const s of S) {
      if (s.act && s.act.type === 'repair') this.gens[s.act.target].rep++;
      if (s.act && s.act.type === 'heal') {
        let w = 1;
        if (s.item && s.item.k === 'kit' && s.item.ch > 0) { w = 1.5; s.item.ch -= dt; }
        healers[s.act.target] = (healers[s.act.target] || 0) + w;
      }
    }
    const EFF = [0, 1, 1.7, 2.1, 2.2];
    for (const gs of this.gens) {
      if (gs.done) continue;
      if (gs.rep > 0 && this.egc < 0) {
        gs.regress = false;
        let tbs = 0;
        for (const s of S) if (s.act && s.act.type === 'repair' && s.act.target === gs.id && s.item && s.item.k === 'tb' && s.item.ch > 0) { tbs++; s.item.ch -= dt; }
        const add = dt * EFF[Math.min(4, gs.rep)] * (1 + 0.6 * tbs / gs.rep);
        gs.prog += add;
        for (const s of S) if (s.act && s.act.type === 'repair' && s.act.target === gs.id) s.stats.gens += add / gs.rep;
        if (gs.prog >= this.R.GEN_CH) this.completeGen(gs);
      } else if (gs.regress) { gs.prog -= dt * 0.25; if (gs.prog <= 0) { gs.prog = 0; gs.regress = false; } }
    }
    for (const s of S) {
      if (s.haste > 0) s.haste -= dt;
      if (s.endur > 0) s.endur -= dt;
      if (s.reveal > 0) s.reveal -= dt;
      if (s.st !== 'carried') s.canStrike = false;
      if (s.burst > 0) s.burst -= dt;
      if (s.exhaust > 0 && s.burst <= 0) s.exhaust -= dt;
      if (s.st === 'dying') {
        if (!s.held) s.bleed -= dt;
        if (s.bleed <= 0) { this.kill(s, 'bled out'); this.msg(s.name + ' bled out'); continue; }
      }
      if (s.st === 'hooked') {
        const camping = this.R.CAMP && dist(k.x, k.y, s.x, s.y) < C.CAMP_R && k.carry < 0;
        if (camping && s.camp < 1) { s.camp = Math.min(1, s.camp + dt / C.CAMP_T); if (s.camp >= 1) this.msg(s.name + ' can now escape the hook: the killer is camping'); }
        if (!camping) s.hookProg += dt / (2 * this.R.HOOK_STAGE);
        if (s.hookCount === 1 && s.hookProg >= 0.5 && s.hookProg - dt / (2 * this.R.HOOK_STAGE) < 0.5) this.msg(s.name + ' is struggling on the hook');
        if (s.hookProg >= 1) { this.kill(s, 'sacrificed'); this.msg(s.name + ' was sacrificed'); continue; }
      }
      // healing progress
      const n = healers[s.id];
      if (n) {
        s.healProg += dt / C.HEAL_T * n * (n > 1.6 ? 0.85 : 1);
        if (s.healProg >= 1) {
          s.healProg = 0;
          for (const o of S) if (o.act && o.act.type === 'heal' && o.act.target === s.id) { o.stats.heals++; this.endAct(o); }
          if (s.st === 'dying') { s.st = 'free'; s.hp = 1; s.tp++; } else s.hp = 2;
          this.snd('healed', s.x, s.y);
        }
      }
      // skill checks
      if (s.st === 'free' && s.act && (s.act.type === 'repair' || s.act.type === 'heal')) {
        if (!s.sc && s.act.t > 1.2 && this.rnd() < dt / C.SC_EVERY) {
          const n2 = ++this.scN, z = 0.32 + this.rnd() * 0.5;
          s.sc = { n: n2, t0: this.time, z, w: 0.11, gw: 0.03, kind: s.act.type };
          this.ev({ k: 'sc', to: s.id, n: n2, z: +z.toFixed(3), w: 0.11, gw: 0.03 });
        }
        if (s.sc) {
          const age = this.time - s.sc.t0;
          if (s.bot && age > 1.3) { const r = this.rnd(), d = this.D.sc; this.resolveSC(s, r < d[0] ? 2 : r < d[0] + d[1] ? 1 : 0); }
          else if (!s.bot && age > 2.8) this.resolveSC(s, 0);
        }
      }
      // scratch marks and blood
      if (s.st === 'free' && s.mv > 3.0) { s.markT -= dt; if (s.markT <= 0) { s.markT = 0.32; const mk = { k: 'mk', x: +(s.x + (this.rnd() - 0.5) * 1.2).toFixed(2), y: +(s.y + (this.rnd() - 0.5) * 1.2).toFixed(2), a: +((this.rnd() - 0.5) * 3).toFixed(2) }; this.ev(mk); this.markLog.push({ x: mk.x, y: mk.y, t: this.time, id: s.id }); } }
      if ((s.st === 'free' && s.hp === 1) || s.st === 'dying') { s.bloodT -= dt; if (s.bloodT <= 0) { s.bloodT = s.st === 'dying' ? 1.6 : 1.0; this.ev({ k: 'mk', b: 1, x: +s.x.toFixed(2), y: +s.y.toFixed(2), a: 0 }); this.markLog.push({ x: s.x, y: s.y, t: this.time, id: s.id }); } }
      // escape through open gates
      if (s.st === 'free') for (const g of this.map.gates) if (this.gates[g.id].open && G.inRect(s.x, s.y, { x: g.esc.x - 0.2, y: g.esc.y - 0.2, w: g.esc.w + 0.4, h: g.esc.h + 0.4 })) { this.escape(s, 'gate'); break; }
    }
    if (this.markLog.length > 400 || (this.markLog.length && this.time - this.markLog[0].t > 12)) this.markLog = this.markLog.filter(m => this.time - m.t < 12);
    // hatch spawns for the last survivor
    const alive = S.filter(s => ALIVE[s.st]);
    if (this.hatch === 0 && alive.length === 1 && !this.gates.some(g => g.open)) { this.hatch = 1; this.msg('The hatch has opened somewhere...'); this.snd('hatch', this.map.hatch.x, this.map.hatch.y); }
    // endgame collapse
    if (this.egc >= 0) {
      const slow = S.some(s => s.st === 'dying' || s.st === 'hooked' || s.st === 'carried');
      this.egc -= dt * (slow ? 0.5 : 1);
      if (this.egc <= 0) { this.egc = 0; for (const s of S) if (ALIVE[s.st]) { this.kill(s, 'sacrificed'); this.msg(s.name + ' was taken by the fog'); } }
    }
  }
  completeGen(gs) {
    gs.prog = this.R.GEN_CH; gs.done = true; gs.regress = false; this.gensDone++;
    for (const s of this.survivors()) if (s.act && s.act.type === 'repair' && s.act.target === gs.id) this.endAct(s);
    const g = this.map.gens[gs.id];
    this.ev({ k: 'gen', id: gs.id }); this.snd('gendone', g.x + g.w / 2, g.y + g.h / 2);
    const left = Math.max(0, this.R.GENS_NEED - this.gensDone);
    this.msg(left ? 'A generator is running. ' + left + ' left.' : 'All generators needed are running!');
    if (this.gensDone >= this.R.GENS_NEED) this.power();
  }
  resolveSC(s, r) {
    const sc = s.sc; s.sc = null; if (!sc) return;
    const act = s.act;
    this.ev({ k: 'scr', to: s.id, r });
    if (!act) return;
    if (act.type === 'repair') {
      const gs = this.gens[act.target];
      if (r === 2) { gs.prog = Math.min(this.R.GEN_CH - 0.01, gs.prog + this.R.GEN_CH * 0.01); s.stats.checks++; }
      if (r === 0) { this.revealS(s); gs.prog = Math.max(0, gs.prog - this.R.GEN_CH * 0.1); const g = this.map.gens[gs.id]; this.noise(g.x + g.w / 2, g.y + g.h / 2); this.snd('explode', g.x + g.w / 2, g.y + g.h / 2); this.endAct(s); }
    } else if (act.type === 'heal') {
      const t = this.actors[act.target];
      if (r === 2) t.healProg = Math.min(0.99, t.healProg + 0.03);
      if (r === 0) { this.revealS(s); t.healProg = Math.max(0, t.healProg - 0.1); this.noise(s.x, s.y); this.snd('fail', s.x, s.y); this.endAct(s); }
    }
  }
  checkOver() {
    const S = this.survivors();
    // nobody is standing and nobody is being carried (no wiggle, no break-free): the killer wins now
    const alive = S.filter(s => ALIVE[s.st]);
    if (alive.length && !alive.some(s => s.st === 'free' || s.st === 'carried')) {
      this.lockout = (this.lockout || 0) + 1 / 30;
      if (this.lockout >= C.LOCKOUT_T) {
        for (const s of alive) this.kill(s, 'sacrificed');
        this.msg('No survivor can stand. The killer wins.');
      }
    } else this.lockout = 0;
    if (S.some(s => ALIVE[s.st])) return;
    this.over = true;
    const k = this.killer;
    const kills = S.filter(s => s.st === 'dead').length;
    this.result = {
      kills, time: Math.round(this.time), gch: this.R.GEN_CH,
      surv: S.map(s => ({ id: s.id, name: s.name, bot: s.bot, res: s.res, st: s.stats })),
      killer: { name: k.name, bot: k.bot, st: k.stats },
    };
    this.ev({ k: 'over', result: this.result });
  }

  // ---------- network snapshot ----------
  snapshot() {
    const r1 = v => Math.round(v * 100) / 100;
    return {
      T: r1(this.time),
      a: this.actors.map(a => {
        const o = { id: a.id, x: r1(a.x), y: r1(a.y), d: r1(a.dir), st: a.st, tp: a.tp, sp: r1(a.spd), lk: this.locked(a) ? 1 : 0, mv: r1(a.mv) };
        if (a.act) { o.ac = a.act.type; o.at = a.act.target; o.ap = a.act.dur ? r1(a.act.t / a.act.dur) : 0; }
        if (a.role === 's') {
          o.hp = a.hp; o.hk = a.hookCount; o.hpg = r1(a.hookProg); o.bl = Math.round(a.bleed); o.hl = r1(a.healProg);
          o.ex = a.exhaust > 0 ? Math.ceil(a.exhaust) : 0; o.bu = a.burst > 0 ? 1 : 0; o.ha = a.haste > 0 ? 1 : 0; o.wg = r1(a.wiggle); o.cr = a.inp.cr ? 1 : 0; o.tr = a.tries; o.hd = a.held ? 1 : 0;
          o.it = a.item ? a.item.k : ''; o.ic = a.item ? r1(Math.max(0, a.item.ch) / ITEMS[a.item.k].ch) : 0; o.fo = a.flOn ? 1 : 0; o.fa = r1(a.flAim || 0); o.en = a.endur > 0 ? 1 : 0; o.cs = a.canStrike ? 1 : 0; o.cp = r1(a.camp); o.rv = a.reveal > 0 ? 1 : 0;
        } else { o.ca = a.carry; o.vl = a.veil; o.cd = r1(Math.max(0, a.cd)); o.bt = this.bloodTier(a); o.bl = r1(Math.max(0, a.blind)); o.be = r1(Math.min(1, a.blindExp / this.R.FL_EXPOSE)); }
        return o;
      }),
      g: this.gens.map(g => [r1(g.prog), g.done ? 1 : 0, g.regress ? 1 : 0, g.rep]),
      p: this.pallets.map(p => p.st),
      hb: this.hooks.map(h => h.broken > 0 ? 1 : 0),
      ch: this.chests.map(c => c.open ? 1 : r1(c.prog) > 0 ? -r1(c.prog) : 0),
      gt: this.gates.map(g => [r1(g.prog), g.open ? 1 : 0]),
      pw: this.powered ? 1 : 0, ht: this.hatch, eg: r1(this.egc), gd: this.gensDone,
    };
  }
  takeEvents() { const e = this.events; this.events = []; return e; }
}
G.Game = Game;

// ---------- helpers ----------
function turnTo(a, b, maxd) { const d = angDiff(b, a); return a + clamp(d, -maxd, maxd); }
function vaultTarget(game, a, o) {
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2, pad = a.r + 0.14;
  let tx, ty;
  if (o.ax === 'x') {
    if (a.y < o.y - 0.15 || a.y > o.y + o.h + 0.15) return null;
    if (Math.abs(a.x - cx) > o.w / 2 + a.r + 0.5) return null;
    const side = a.x < cx ? -1 : 1;
    tx = cx - side * (o.w / 2 + pad); ty = clamp(a.y, o.y + Math.min(0.4, o.h / 2), o.y + o.h - Math.min(0.4, o.h / 2));
  } else {
    if (a.x < o.x - 0.15 || a.x > o.x + o.w + 0.15) return null;
    if (Math.abs(a.y - cy) > o.h / 2 + a.r + 0.5) return null;
    const side = a.y < cy ? -1 : 1;
    ty = cy - side * (o.h / 2 + pad); tx = clamp(a.x, o.x + Math.min(0.4, o.w / 2), o.x + o.w - Math.min(0.4, o.w / 2));
  }
  if (G.collides(game, tx, ty, a.r * 0.9)) return null;
  return [tx, ty];
}
G.vaultTarget = vaultTarget;
function freeSpotNear(game, x, y, ang, r) {
  for (let rad = 0.9; rad < 4; rad += 0.4) for (let k = 0; k < 12; k++) {
    const a = ang + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * PI / 6;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (!G.collides(game, px, py, r) && G.los(game.map, x, y, px, py)) return [px, py];
  }
  return [x, y];
}

// =====================================================================
// BOTS
// =====================================================================
function plainSpec(game, s) {
  if (!s) return true;
  if (s < 1000) return false;
  if (s < 2000) return game.pallets[s - 1000].st !== 1;
  return game.gates[s - 2000].open;
}
function navTo(game, a, tx, ty, near, replan) {
  const ai = a.ai, inp = a.inp, now = game.time;
  near = near || 0.45;
  if (dist(a.x, a.y, tx, ty) < near) { inp.mx = 0; inp.my = 0; return 'arrived'; }
  if (!ai.path || dist(ai.gx, ai.gy, tx, ty) > 1.2 || now > ai.replanAt) {
    const p = G.astar(game.map, game, a.x, a.y, tx, ty, a.role, 25000);
    ai.gx = tx; ai.gy = ty; ai.replanAt = now + (replan || 1.0);
    if (!p) { ai.path = null; inp.mx = 0; inp.my = 0; ai.nopath = (ai.nopath || 0) + 1; return 'nopath'; }
    ai.nopath = 0;
    ai.path = p.map(i => G.cellXY(game.map, i)); ai.spec = p.map(i => game.map.nav.spec[i]); ai.pi = 0;
  }
  const P = ai.path;
  while (ai.pi < P.length - 1 && dist(a.x, a.y, P[ai.pi][0], P[ai.pi][1]) < 0.5) ai.pi++;
  // next special cell (window, dropped pallet) close by -> press action
  for (let j = ai.pi; j < Math.min(P.length, ai.pi + 5); j++) {
    if (!plainSpec(game, ai.spec[j])) {
      if (dist(a.x, a.y, P[j][0], P[j][1]) < 1.15 && now > (ai.spT || 0)) { inp.sp++; ai.spT = now + 0.45; }
      break;
    }
  }
  let target = ai.pi;
  for (let k = Math.min(P.length - 1, ai.pi + 12); k > ai.pi; k--) {
    let special = false;
    for (let j = ai.pi; j <= k; j++) if (!plainSpec(game, ai.spec[j])) { special = true; break; }
    if (special) continue;
    if (G.lineClear(game.map, game, a.x, a.y, P[k][0], P[k][1])) { target = k; break; }
  }
  let px = P[target][0], py = P[target][1];
  if (target === P.length - 1 && G.lineClear(game.map, game, a.x, a.y, tx, ty)) { px = tx; py = ty; }
  let dx = px - a.x, dy = py - a.y; const l = Math.hypot(dx, dy) || 1;
  inp.mx = dx / l; inp.my = dy / l;
  if (a.role === 'k' && !(a.act && a.act.type === 'lunge')) inp.dir = Math.atan2(dy, dx);
  // stuck detection
  if (!ai.stk || now - ai.stk.t > 1.2) {
    if (ai.stk && dist(a.x, a.y, ai.stk.x, ai.stk.y) < 0.35 && !a.act) { ai.replanAt = 0; ai.path = null; ai.wobble = now + 0.35; ai.wa = game.rnd() * PI * 2; }
    ai.stk = { x: a.x, y: a.y, t: now };
  }
  if (ai.wobble && now < ai.wobble) { inp.mx = Math.cos(ai.wa); inp.my = Math.sin(ai.wa); }
  return 'moving';
}
function stop(a) { a.inp.mx = 0; a.inp.my = 0; }
function genPoints(game, gid, r) {
  const g = game.map.gens[gid], pts = [];
  const o = r + 0.12;
  const cand = [[g.x + g.w / 2, g.y - o], [g.x + g.w / 2, g.y + g.h + o], [g.x - o, g.y + g.h / 2], [g.x + g.w + o, g.y + g.h / 2]];
  for (const p of cand) if (!G.collides(game, p[0], p[1], r)) pts.push(p);
  return pts;
}
function survSeesKiller(game, s, k) {
  const d = dist(s.x, s.y, k.x, k.y);
  if (k.veil === 2) return d < 4.5 && G.los(game.map, s.x, s.y, k.x, k.y);
  return d < C.VIS_S + 2 && G.los(game.map, s.x, s.y, k.x, k.y);
}

function survThink(game, a, dt) {
  const ai = a.ai, inp = a.inp, k = game.killer, D = game.D, now = game.time;
  inp.run = true; inp.cr = false; inp.pref = null; inp.it = false;
  if (a.st === 'carried') {
    if (a.canStrike) { if (!ai.strikeAt) ai.strikeAt = now + 0.8 + game.rnd() * 1.5; if (now > ai.strikeAt && game.diff !== 'easy') inp.sp++; }
    if (now > (ai.wigT || 0)) { inp.wig++; ai.wigT = now + D.wig * (0.8 + game.rnd() * 0.4); }
    return;
  }
  ai.strikeAt = 0;
  if (a.st === 'hooked') { if (a.camp >= 1 && now > (ai.spT || 0)) { inp.sp++; ai.spT = now + 0.5; } else if (a.hookCount === 1 && a.tries < 1 && a.hookProg > 0.35 && game.rnd() < 0.004) inp.sp++; return; }
  if (a.st !== 'free' && a.st !== 'dying') return;
  const dK = dist(a.x, a.y, k.x, k.y);
  if (survSeesKiller(game, a, k) || (k.veil !== 2 && dK < 7)) { ai.kx = k.x; ai.ky = k.y; ai.kSeen = now; }
  const known = now - ai.kSeen < 3;
  const kd = known ? dist(a.x, a.y, ai.kx, ai.ky) : 99;
  let chased = known && kd < (a.hp === 2 ? 12 : 15) && k.carry < 0;
  if (ai.flee && k.carry < 0 && now - ai.kSeen < 6 && dist(a.x, a.y, ai.kx, ai.ky) < 20) chased = true;
  const heard = k.veil === 0 && dK < 9 && k.carry < 0; // heartbeat is loud

  if (a.st === 'dying') {
    // crawl away from the killer, towards a teammate if one is near
    const mate = game.survivors().filter(s => s !== a && s.st === 'free').sort((p, q) => dist(a.x, a.y, p.x, p.y) - dist(a.x, a.y, q.x, q.y))[0];
    if (kd < 10) runAway(game, a, ai.kx, ai.ky);
    else if (mate && dist(a.x, a.y, mate.x, mate.y) > 2) navTo(game, a, mate.x, mate.y, 1.5, 1.5);
    else stop(a);
    return;
  }
  if (chased || (heard && a.act && a.act.type !== 'gate')) { inp.act = false; useItemInChase(game, a, dK); flee(game, a, dt); return; }
  ai.flee = null;
  if (trySave(game, a, dK)) return;
  // patch yourself up with a med-kit when it is quiet
  if (a.hp === 1 && a.item && a.item.k === 'kit' && a.item.ch > 0 && dK > 18 && !(a.act && a.act.type === 'heal')) { stop(a); inp.act = false; inp.it = true; return; }
  // being healed by someone: wait
  if (a.hp === 1 && game.survivors().some(o => o !== a && o.act && o.act.type === 'heal' && o.act.target === a.id)) { stop(a); inp.act = false; return; }
  if (now > (ai.goalT || 0) || !goalValid(game, a, ai.goal)) { ai.goal = chooseGoal(game, a); ai.goalT = now + 1.0; }
  const goal = ai.goal;
  if (!goal) { stop(a); inp.act = false; return; }
  inp.pref = { type: goal.type === 'gen' ? 'repair' : goal.type, id: goal.id };
  if (goal.type === 'chest') {
    const c = game.map.chests[goal.id];
    if (a.act && a.act.type === 'chest') { stop(a); inp.act = true; return; }
    if (distRect(a.x, a.y, c) <= a.r + 0.5) { stop(a); inp.act = true; return; }
    inp.act = false; navTo(game, a, c.x + c.w / 2, c.y + c.h / 2, 0.3); return;
  }
  if (a.act && a.act.hold) { const same = (goal.type === 'gen' && a.act.type === 'repair' && a.act.target === goal.id) || (a.act.type === goal.type && a.act.target === goal.id); if (same) { stop(a); inp.act = true; return; } inp.act = false; }
  switch (goal.type) {
    case 'gen': {
      const g = game.map.gens[goal.id];
      if (distRect(a.x, a.y, g) <= a.r + 0.55) { stop(a); inp.act = true; return; }
      inp.act = false;
      if (!ai.gp || ai.gpId !== goal.id) { const pts = genPoints(game, goal.id, a.r); ai.gp = pts.sort((p, q) => dist(a.x, a.y, p[0], p[1]) - dist(a.x, a.y, q[0], q[1]))[0] || [g.x + g.w / 2, g.y + g.h / 2]; ai.gpId = goal.id; }
      if (navTo(game, a, ai.gp[0], ai.gp[1], 0.12) === 'arrived') { const gx = g.x + g.w / 2, gy = g.y + g.h / 2, l = dist(a.x, a.y, gx, gy) || 1; inp.mx = (gx - a.x) / l; inp.my = (gy - a.y) / l; }
      return;
    }
    case 'unhook': case 'heal': {
      const s = game.actors[goal.id];
      const rng = goal.type === 'unhook' ? 1.4 : 1.2;
      if (dist(a.x, a.y, s.x, s.y) <= rng) { stop(a); inp.act = true; return; }
      inp.act = false; navTo(game, a, s.x, s.y, rng * 0.8, 0.6); return;
    }
    case 'gate': {
      const g = game.map.gates[goal.id];
      if (game.gates[goal.id].open) { ai.goal = { type: 'escape', id: goal.id }; return; }
      const sx = g.sw.x + 0.35, sy = g.sw.y + 0.35;
      if (distRect(a.x, a.y, g.sw) <= 0.95) { stop(a); inp.act = true; return; }
      inp.act = false;
      const tx = sx - g.nx * 1.0 + (g.ny ? 0 : 0), ty = sy - g.ny * 1.0;
      navTo(game, a, tx, ty, 0.35); return;
    }
    case 'escape': {
      const g = game.map.gates[goal.id]; inp.act = false;
      navTo(game, a, g.esc.x + g.esc.w / 2, g.esc.y + g.esc.h / 2, 0.1, 0.8); return;
    }
    case 'hatch': {
      const h = game.map.hatch;
      if (dist(a.x, a.y, h.x, h.y) <= 1.0) { stop(a); inp.act = true; return; }
      inp.act = false; navTo(game, a, h.x, h.y, 0.6); return;
    }
  }
}
function goalValid(game, a, g) {
  if (!g) return false;
  if (g.type === 'gen') return !game.gens[g.id].done && game.egc < 0;
  if (g.type === 'unhook') return game.actors[g.id].st === 'hooked';
  if (g.type === 'heal') { const s = game.actors[g.id]; return (s.st === 'dying' && !s.held) || (s.st === 'free' && s.hp === 1); }
  if (g.type === 'gate') return game.powered;
  if (g.type === 'escape') return game.gates[g.id].open;
  if (g.type === 'hatch') return game.hatch === 1;
  if (g.type === 'chest') return !game.chests[g.id].open && game.egc < 0;
  return false;
}
function chooseGoal(game, a) {
  const k = game.killer, S = game.survivors(), now = game.time, ai = a.ai;
  if (game.hatch === 1) return { type: 'hatch', id: 0 };
  const freeBots = S.filter(s => s.st === 'free');
  const closest = (x, y) => freeBots.slice().sort((p, q) => dist(p.x, p.y, x, y) - dist(q.x, q.y, x, y))[0];
  // rescue hooked teammates
  for (const s of S) {
    if (s.st !== 'hooked') continue;
    const hs = ai.hookSeen || (ai.hookSeen = {});
    if (!hs[s.id] || hs[s.id].c !== s.hookCount) hs[s.id] = { c: s.hookCount, t: now, w: game.D.unhookWait * (0.6 + game.rnd() * 0.8) };
    const waited = now - hs[s.id].t > hs[s.id].w || s.hookProg > 0.8 || (s.hookProg > 0.45 && s.hookCount >= 2);
    if (waited && dist(k.x, k.y, s.x, s.y) > 11 && closest(s.x, s.y) === a) return { type: 'unhook', id: s.id };
  }
  // pick up dying teammates when the killer is far away
  for (const s of S) if (s.st === 'dying' && !s.held && dist(k.x, k.y, s.x, s.y) > 15 && closest(s.x, s.y) === a) return { type: 'heal', id: s.id };
  if (game.powered) {
    const open = game.map.gates.filter(g => game.gates[g.id].open);
    const list = open.length ? open : game.map.gates;
    const g = list.slice().sort((p, q) => dist(a.x, a.y, p.sw.x, p.sw.y) - dist(a.x, a.y, q.sw.x, q.sw.y))[0];
    return game.gates[g.id].open ? { type: 'escape', id: g.id } : { type: 'gate', id: g.id };
  }
  // look for an item in a chest when empty-handed
  if (!a.item || a.item.ch <= 0) {
    let bc = null, bd = 22;
    for (const c of game.map.chests) { if (game.chests[c.id].open) continue; const d = dist(a.x, a.y, c.x, c.y); if (d < bd && dist(k.x, k.y, c.x, c.y) > 14) { bd = d; bc = c; } }
    if (bc) return { type: 'chest', id: bc.id };
  }
  // heal an injured teammate close by
  if (a.hp === 2) for (const s of S) if (s !== a && s.st === 'free' && s.hp === 1 && dist(a.x, a.y, s.x, s.y) < 9 && dist(k.x, k.y, s.x, s.y) > 18) return { type: 'heal', id: s.id };
  // generators
  let best = null, bs = 1e9;
  for (const g of game.map.gens) {
    const gs = game.gens[g.id]; if (gs.done) continue;
    const gx = g.x + g.w / 2, gy = g.y + g.h / 2;
    const others = S.filter(s => s !== a && s.st === 'free' && s.ai && s.ai.goal && s.ai.goal.type === 'gen' && s.ai.goal.id === g.id).length;
    let sc = dist(a.x, a.y, gx, gy) - gs.prog * 0.25 + others * 14;
    if (now - ai.kSeen < 20 && dist(ai.kx, ai.ky, gx, gy) < 18) sc += 40;
    if (ai.avoid === g.id && now < ai.avoidT) sc += 50;
    if (sc < bs) { bs = sc; best = g.id; }
  }
  return best === null ? null : { type: 'gen', id: best };
}
function runAway(game, a, kx, ky) {
  const ai = a.ai, now = game.time;
  if (!ai.runPt || now > ai.runT || dist(a.x, a.y, ai.runPt[0], ai.runPt[1]) < 1.5) {
    let best = null, bs = -1e9;
    for (let i = 0; i < 16; i++) {
      const ang = i / 16 * PI * 2, r = 9 + game.rnd() * 6;
      const px = clamp(a.x + Math.cos(ang) * r, 3, C.MW - 3), py = clamp(a.y + Math.sin(ang) * r, 3, C.MH - 3);
      if (G.cellCost(game.map, game, G.cellOf(game.map, px, py), 's') !== 0) continue;
      const sc = dist(px, py, kx, ky) - 0.6 * dist(px, py, a.x, a.y) + (Math.cos(ang) * (a.x - kx) + Math.sin(ang) * (a.y - ky) > 0 ? 6 : -6);
      if (sc > bs) { bs = sc; best = [px, py]; }
    }
    ai.runPt = best; ai.runT = now + 1.2;
  }
  if (ai.runPt) navTo(game, a, ai.runPt[0], ai.runPt[1], 0.8, 0.6); else stop(a);
}
function aimNoise(game) { return (game.rnd() - 0.5) * (game.diff === 'easy' ? 0.9 : game.diff === 'normal' ? 0.35 : 0.12); }
function useItemInChase(game, a, dK) {
  const k = game.killer, it = a.item; if (!it || it.ch <= 0) return;
  const see = k.veil !== 2 && G.los(game.map, a.x, a.y, k.x, k.y);
  if (it.k === 'fl' && dK < C.FL_RANGE - 0.5 && see && k.blindImm <= 0) {
    const toMe = Math.atan2(a.y - k.y, a.x - k.x);
    if (Math.abs(angDiff(k.dir, toMe)) < 0.9) { a.inp.it = true; a.inp.fa = Math.atan2(k.y - a.y, k.x - a.x) + aimNoise(game); }
  }
  if (it.k === 'fc' && dK < 4 && see && k.blindImm <= 0) a.inp.it = true;
}
// go and help a teammate who is being carried: blind the killer or break the closest hook
function trySave(game, a, dK) {
  const k = game.killer, ai = a.ai, it = a.item, inp = a.inp;
  if (k.carry < 0 || !it || it.ch <= 0 || dK > 18 || k.blindImm > 0) return false;
  if (it.k === 'tb') {
    let bh = null, bd = 1e9;
    for (const h of game.map.hooks) { const hs = game.hooks[h.id]; if (hs.occ >= 0 || hs.broken > 0) continue; const d = dist(k.x, k.y, h.x, h.y); if (d < bd) { bd = d; bh = h; } }
    if (!bh || dist(a.x, a.y, bh.x, bh.y) > 14 || bd > 16) return false;
    if (dist(a.x, a.y, bh.x, bh.y) <= 1.5) { stop(a); inp.it = true; return true; }
    navTo(game, a, bh.x, bh.y, 1.2, 0.5); return true;
  }
  if (it.k !== 'fl' && it.k !== 'fc') return false;
  const see = G.los(game.map, a.x, a.y, k.x, k.y);
  if (see && dK < (it.k === 'fl' ? 6.5 : 4.5)) {
    stop(a);
    inp.it = true; inp.fa = Math.atan2(k.y - a.y, k.x - a.x) + aimNoise(game);
    return true;
  }
  navTo(game, a, k.x, k.y, 3.5, 0.4);
  return true;
}
function loopObjects(game) {
  const m = game.map;
  if (!m.loopRects) m.loopRects = m.solids.filter(r => (r.k === 'wall' || r.k === 'rock') && Math.max(r.w, r.h) >= 2.2 && Math.max(r.w, r.h) <= 11);
  return m.loopRects;
}
function flee(game, a, dt) {
  const ai = a.ai, k = game.killer, inp = a.inp, now = game.time, D = game.D, m = game.map;
  const kx = ai.kx, ky = ai.ky, dK = dist(a.x, a.y, k.x, k.y);
  if (!ai.flee) { ai.flee = { t0: now }; ai.avoid = ai.goal && ai.goal.type === 'gen' ? ai.goal.id : -1; ai.avoidT = now + 25; }
  if (a.exhaust <= 0 && dK < 5.5 && a.hp === 2 && game.rnd() < 0.06) inp.q++;
  if (a.exhaust <= 0 && dK < 3.5 && a.hp === 1) inp.q++;
  // drop pallets on the killer once we are through the gap
  for (const p of m.pallets) {
    if (game.pallets[p.id].st !== 0 || distRect(a.x, a.y, p) > a.r + 0.5) continue;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const sS = p.ax === 'x' ? Math.sign(a.x - cx) : Math.sign(a.y - cy);
    const sK = p.ax === 'x' ? Math.sign(k.x - cx) : Math.sign(k.y - cy);
    if (sS !== sK && dK < D.pal && dK > 0.9 && !a.act) { inp.sp++; return; }
  }
  // pick an object to loop around
  const L0 = ai.loop;
  let exhausted = false;
  if (L0) {
    if (L0.kind === 'p0' && game.pallets[L0.o.id].st === 1) L0.kind = 'p1';
    if (L0.kind === 'p1' && game.pallets[L0.o.id].st === 2) exhausted = true;
  }
  if (!L0 || exhausted || now > ai.loopT) {
    if (L0) { ai.used = L0.o; ai.usedT = now; }
    let best = null, bs = -1e9;
    const consider = (o, kind, bonus) => {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      const ds = dist(a.x, a.y, cx, cy), dk = dist(kx, ky, cx, cy);
      if (ds > 22) return;
      let sc = dk - ds * 1.3 + bonus + game.rnd() * 2;
      if (ai.used === o && now - ai.usedT < 10) sc -= 30;
      if (dk < ds) sc -= 12;
      if (sc > bs) { bs = sc; best = { o, kind }; }
    };
    m.pallets.forEach(p => { const st = game.pallets[p.id].st; if (st === 0) consider(p, 'p0', 6); else if (st === 1) consider(p, 'p1', 3); });
    m.windows.forEach(w => consider(w, 'w', 4));
    loopObjects(game).forEach(r => consider(r, 'b', 0));
    if (best && bs > -14) { ai.loop = { o: best.o, kind: best.kind }; ai.loopT = now + 10 + game.rnd() * 8; }
    else { ai.loop = null; ai.loopT = now + 1; }
  }
  const L = ai.loop;
  if (L) {
    const o = L.o, cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    // stand on the far side of the object from the killer; as the killer moves, this point swings round
    let ux = cx - kx, uy = cy - ky; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const R = Math.max(o.w, o.h) / 2 + 2.2;
    let tx = clamp(cx + ux * R, 1, C.MW - 1), ty = clamp(cy + uy * R, 1, C.MH - 1);
    if (L.kind === 'p0' && dist(a.x, a.y, cx, cy) < 3.5 && dK < D.pal + 2) {
      // go through the gap so the pallet ends up between us and the killer
      tx = o.ax === 'x' ? cx - (Math.sign(kx - cx) || 1) * 1.4 : cx; ty = o.ax === 'x' ? cy : cy - (Math.sign(ky - cy) || 1) * 1.4;
    }
    const busy = k.act && k.act.type !== 'lunge';
    if (busy && dK < 9) { ai.loopT = 0; runAway(game, a, kx, ky); return; }   // killer is stunned or busy: make distance
    const r = navTo(game, a, tx, ty, 0.6, dK < 8 ? 0.3 : 0.6);
    if (r === 'nopath') ai.loop = null;
    else if (r === 'arrived' && dK < 4.5 && k.cd <= 0) {
      // the killer is coming straight through: move round the object, away from the killer's side
      const px = -uy, py = ux, side = ((a.x - cx) * px + (a.y - cy) * py) >= 0 ? 1 : -1;
      navTo(game, a, clamp(cx + px * side * R, 1, C.MW - 1), clamp(cy + py * side * R, 1, C.MH - 1), 0.3, 0.3);
    }
    return;
  }
  runAway(game, a, kx, ky);
}

function killThink(game, a, dt) {
  const ai = a.ai, inp = a.inp, D = game.D, now = game.time, m = game.map;
  inp.pref = null;
  if (a.act && a.act.type !== 'lunge') { stop(a); return; }
  if (a.blind > 0) {       // blinded: cannot see, swings around wildly
    ai.target = null; for (const id in ai.mem) ai.mem[id].t = -99;
    if (a.carry >= 0) { stop(a); return; }
    if (!ai.blindDir || game.rnd() < 0.05) ai.blindDir = game.rnd() * PI * 2;
    inp.mx = Math.cos(ai.blindDir) * 0.5; inp.my = Math.sin(ai.blindDir) * 0.5; inp.dir = ai.blindDir; return;
  }
  // perception
  const S = game.survivors();
  let seen = null, sd = 1e9;
  for (const s of S) {
    if (s.st !== 'free' && s.st !== 'dying') continue;
    const d = dist(a.x, a.y, s.x, s.y);
    const ang = Math.abs(angDiff(Math.atan2(s.y - a.y, s.x - a.x), a.dir));
    let vis = (d < C.K_NEAR || (d < D.vis && ang < C.KCONE + 0.15)) && G.los(m, a.x, a.y, s.x, s.y);
    if (!vis && s.act && s.act.type === 'repair' && d < 9) vis = true;            // generators are loud
    if (!vis && s.reveal > 0 && d < 30) vis = true;                                          // failed skill check gives them away
    if (!vis && s.st === 'free' && s.hp === 1 && d < 7 && D.track) vis = true;    // grunts of pain
    if (s.inp.cr && d > 7 && vis && !s.act) vis = d < D.vis * 0.6;
    if (vis) {
      const mem = ai.mem[s.id] || (ai.mem[s.id] = { first: now });
      if (now - (mem.t || -99) > 2) mem.first = now;
      mem.x = s.x; mem.y = s.y; mem.t = now; mem.vx = s.x - (s.hist.length > 3 ? s.hist[s.hist.length - 4][0] : s.x); mem.vy = s.y - (s.hist.length > 3 ? s.hist[s.hist.length - 4][1] : s.y);
      const pen = s.endur > 0 ? 14 : 0;      // do not tunnel the survivor who was just rescued
      if (now - mem.first >= D.react && d + pen < sd) { sd = d + pen; seen = s; }
    }
  }
  // veil handling
  if (a.veil === 2 && seen && sd < 11) inp.rmb++;
  // carrying -> nearest hook
  if (a.carry >= 0) {
    if (a.veil === 2) inp.rmb++;
    let best = null, bd = 1e9;
    for (const h of m.hooks) { if (game.hooks[h.id].occ >= 0 || game.hooks[h.id].broken > 0) continue; const d = dist(a.x, a.y, h.x, h.y); if (d < bd) { bd = d; best = h; } }
    if (!best) { inp.sp++; return; }
    if (bd < 1.6) { stop(a); if (now > (ai.spT || 0)) { inp.sp++; ai.spT = now + 0.5; } return; }
    navTo(game, a, best.x, best.y, 1.2, 1.0); ai.lastHook = best.id; ai.afterHook = now;
    return;
  }
  // pick up downed survivors we know about
  const downed = S.filter(s => s.st === 'dying' && !s.held && ai.mem[s.id] && now - ai.mem[s.id].t < 20)
    .sort((p, q) => dist(a.x, a.y, p.x, p.y) - dist(a.x, a.y, q.x, q.y))[0];
  // chase target
  let tgt = ai.target != null ? game.actors[ai.target] : null;
  if (tgt && (tgt.st !== 'free' || now - (ai.mem[tgt.id] ? ai.mem[tgt.id].t : -99) > 6)) { ai.target = null; tgt = null; }
  if (tgt && ai.chaseT && now - ai.chaseT > 50 && tgt.stats) { ai.giveUp = { id: tgt.id, t: now }; ai.target = null; tgt = null; }
  if (seen && ai.giveUp && ai.giveUp.id === seen.id && now - ai.giveUp.t < 20) seen = null;
  if (seen && seen.st === 'free' && (!tgt || (seen !== tgt && sd < dist(a.x, a.y, tgt.x, tgt.y) - 4))) { ai.target = seen.id; tgt = seen; ai.chaseT = now; }
  if (downed && (!tgt || dist(a.x, a.y, downed.x, downed.y) < 12 || !seen)) {
    if (a.veil === 2) inp.rmb++;
    const d = dist(a.x, a.y, downed.x, downed.y);
    if (d < 1.5) { stop(a); inp.dir = Math.atan2(downed.y - a.y, downed.x - a.x); if (a.veil === 0 && now > (ai.spT || 0)) { inp.sp++; ai.spT = now + 0.4; } return; }
    navTo(game, a, downed.x, downed.y, 1.2, 0.5); return;
  }
  if (tgt) {
    const mem = ai.mem[tgt.id]; const visible = now - mem.t < 0.25;
    const d = dist(a.x, a.y, tgt.x, tgt.y);
    if (visible) {
      if (a.veil === 1) { /* finishing cloak */ }
      if (a.veil === 2 && d < 11) inp.rmb++;
      const lead = Math.min(1, d / 6);
      const tx = tgt.x + (mem.vx || 0) * lead, ty = tgt.y + (mem.vy || 0) * lead;
      if (d < D.atk && a.cd <= 0 && !a.act && a.veil === 0 && G.los(m, a.x, a.y, tgt.x, tgt.y)) {
        inp.dir = Math.atan2(tgt.y - a.y, tgt.x - a.x); inp.att++;
      }
      if (a.act && a.act.type === 'lunge') { inp.dir = Math.atan2(tgt.y - a.y, tgt.x - a.x); return; }
      if (d < 2.5 && G.lineClear(m, game, a.x, a.y, tx, ty)) { const l = Math.hypot(tx - a.x, ty - a.y) || 1; inp.mx = (tx - a.x) / l; inp.my = (ty - a.y) / l; inp.dir = Math.atan2(ty - a.y, tx - a.x); return; }
      navTo(game, a, tx, ty, 0.3, 0.25);
      return;
    }
    // lost sight: last seen position, then follow fresh scratch marks
    if (!ai.lost || ai.lost.id !== tgt.id || ai.lost.t !== mem.t) ai.lost = { id: tgt.id, t: mem.t, x: mem.x + (mem.vx || 0) * 3, y: mem.y + (mem.vy || 0) * 3, stage: 0 };
    const L = ai.lost;
    if (D.track) {
      const marks = game.markLog.filter(mk => mk.id === tgt.id && now - mk.t < 5 && dist(mk.x, mk.y, a.x, a.y) < 14 && dist(mk.x, mk.y, a.x, a.y) > 1.5);
      if (marks.length) { const mk = marks[marks.length - 1]; navTo(game, a, mk.x, mk.y, 0.8, 0.4); return; }
    }
    if (dist(a.x, a.y, L.x, L.y) > 1.2 && now - mem.t < 6) { navTo(game, a, L.x, L.y, 1, 0.5); return; }
    ai.target = null;
  }
  // close the hatch
  if (game.hatch === 1) {
    const h = m.hatch, d = dist(a.x, a.y, h.x, h.y);
    if (d < 25) { if (a.veil === 2) inp.rmb++; if (d < 1.4) { stop(a); if (now > (ai.spT || 0)) { inp.sp++; ai.spT = now + 0.5; } return; } navTo(game, a, h.x, h.y, 1.0); return; }
  }
  // investigate noise
  const nz = game.lastNoise;
  if (nz && now - nz.t < 7 && dist(a.x, a.y, nz.x, nz.y) < 45 && (!ai.nzDone || ai.nzDone !== nz.t)) {
    if (dist(a.x, a.y, nz.x, nz.y) < 2) ai.nzDone = nz.t;
    else { navTo(game, a, nz.x, nz.y, 1.5, 1.0); veilFor(game, a, dist(a.x, a.y, nz.x, nz.y)); return; }
  }
  // patrol generators (and the exit gates in the end game)
  if (!ai.patrol || now > ai.patrolT || ai.patrolDone) {
    let pts;
    if (game.powered) pts = m.gates.filter(g => !game.gates[g.id].open || true).map(g => ({ x: g.sw.x + 0.35 - g.nx * 2, y: g.sw.y + 0.35 - g.ny * 2, gid: -1, w: 1 + game.gates[g.id].prog * 3 }));
    else pts = m.gens.filter(g => !game.gens[g.id].done).map(g => ({ x: g.x + g.w / 2, y: g.y + g.h / 2, gid: g.id, w: 0.5 + game.gens[g.id].prog / game.R.GEN_CH * 3 }));
    let best = null, bs = -1e9;
    for (const p of pts) {
      let sc = p.w * 10 - dist(a.x, a.y, p.x, p.y) * 0.35 + game.rnd() * 8;
      if (ai.patrol && ai.patrol.x === p.x && ai.patrol.y === p.y) sc -= 25;
      if (ai.afterHook && now - ai.afterHook < 20 && ai.lastHook != null) { const h = m.hooks[ai.lastHook]; if (dist(h.x, h.y, p.x, p.y) < 15) sc -= 15; }
      if (sc > bs) { bs = sc; best = p; }
    }
    ai.patrol = best; ai.patrolT = now + 25; ai.patrolDone = false;
  }
  if (ai.patrol) {
    const p = ai.patrol;
    const d = dist(a.x, a.y, p.x, p.y);
    veilFor(game, a, d);
    if (d < 2.4) {
      if (p.gid >= 0) {
        const gs = game.gens[p.gid];
        if (!gs.done && !gs.regress && gs.prog / game.R.GEN_CH >= D.kick && a.veil === 0 && now > (ai.spT || 0)) { inp.sp++; ai.spT = now + 0.6; inp.dir = Math.atan2(p.y - a.y, p.x - a.x); stop(a); ai.patrolDone = true; return; }
      }
      ai.patrolDone = true; return;
    }
    navTo(game, a, p.x, p.y, 1.8, 1.5);
  } else stop(a);
}
function veilFor(game, a, d) {
  if (!game.D.veil) return;
  if (a.veil === 0 && d > 18 && a.cd <= 0 && game.rnd() < 0.05) a.inp.rmb++;
}

G.survThink = survThink; G.killThink = killThink;
if (typeof module !== 'undefined' && module.exports) module.exports = G;
})(typeof window !== 'undefined' ? window : globalThis);
