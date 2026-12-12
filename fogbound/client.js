/* FOGBOUND - browser client: rendering, input, audio, lobby, offline + online play */
(function () {
'use strict';
const G = window.FG, C = G.C, PI = Math.PI, TAU = PI * 2;
const $ = id => document.getElementById(id);
const dist = G.dist, clamp = G.clamp, angDiff = G.angDiff;
const cv = $('cv'), ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
}
addEventListener('resize', resize); resize();

// ---------------- settings ----------------
const store = {
  get(k, d) { try { const v = localStorage.getItem('fog_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('fog_' + k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
};
const settings = { rules: G.cleanRules(store.get('rules', {})), name: store.get('name', ''), autorun: store.get('autorun', true), muted: store.get('muted', false), diff: store.get('diff', 'normal') };
$('name').value = settings.name; $('autorun').checked = settings.autorun; $('diff').value = settings.diff;
$('mute').textContent = 'Sound: ' + (settings.muted ? 'off' : 'on');
const myName = () => ($('name').value.trim() || 'Player').slice(0, 16);
$('name').addEventListener('change', () => store.set('name', $('name').value.trim()));
$('autorun').addEventListener('change', () => { settings.autorun = $('autorun').checked; store.set('autorun', settings.autorun); });
$('diff').addEventListener('change', () => store.set('diff', $('diff').value));

// ---------------- screens ----------------
const screens = ['menu', 'lobby', 'help', 'pause', 'end', 'rules'];
function show(id) { for (const s of screens) $(s).classList.toggle('hidden', s !== id); }
function hideAll() { for (const s of screens) $(s).classList.add('hidden'); }
let helpBack = 'menu';
$('openHelp').onclick = () => { helpBack = 'menu'; show('help'); };
$('closeHelp').onclick = () => { if (helpBack === 'pause') show('pause'); else show(helpBack); };
$('pHelp').onclick = () => { helpBack = 'pause'; show('help'); };
function status(t, ms) { const el = $('status'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(status.tm); if (ms) status.tm = setTimeout(() => el.classList.add('hidden'), ms); }

// ---------------- match settings ----------------
let rulesMode = 'offline';
function rulesNow() { return rulesMode === 'lobby' && Net.lobby ? G.cleanRules(Net.lobby.rules) : settings.rules; }
function rulesEditable() { return rulesMode === 'offline' || (Net.lobby && Net.lobby.host === Net.pid); }
function updateRuleLines() {
  $('menuRules').textContent = G.rulesSummary(settings.rules) + '.';
  if (Net.lobby) $('lobbyRules').textContent = G.rulesSummary(Net.lobby.rules) + '.';
}
function presetOf(r) {
  for (const k in G.PRESETS) { const want = G.cleanRules(G.PRESETS[k].v); if (G.RULE_DEFS.every(d => want[d.k] === r[d.k])) return k; }
  return 'custom';
}
function setRules(r) {
  r = G.cleanRules(r);
  if (rulesMode === 'offline') { settings.rules = r; store.set('rules', r); updateRuleLines(); renderRules(); }
  else { Net.send({ t: 'rules', rules: r }); if (Net.lobby) { Net.lobby.rules = r; updateRuleLines(); } renderRules(true); }
}
function renderRules(keepFocus) {
  const r = rulesNow(), ed = rulesEditable(), def = G.cleanRules({});
  $('rulesNote').textContent = rulesMode === 'offline' ? 'These settings are for matches against bots on this computer.' : ed ? 'You are the host. Everyone in the room plays with these settings.' : 'Only the host can change these settings.';
  const sel = $('preset');
  sel.innerHTML = Object.keys(G.PRESETS).map(k => '<option value="' + k + '">' + G.PRESETS[k].label + '</option>').join('') + '<option value="custom">Custom</option>';
  sel.value = presetOf(r); sel.disabled = !ed;
  if (keepFocus && document.activeElement && document.activeElement.closest && document.activeElement.closest('#rulesBody')) {
    for (const d of G.RULE_DEFS) { const el = document.getElementById('rv_' + d.k); if (el) el.textContent = d.type === 'bool' ? '' : r[d.k] + d.unit; }
    return;
  }
  const body = $('rulesBody'); body.innerHTML = '';
  for (const d of G.RULE_DEFS) {
    const row = document.createElement('div'); row.className = 'rule' + (r[d.k] !== def[d.k] ? ' changed' : '');
    const lab = document.createElement('div'); lab.className = 'lab'; lab.textContent = d.label;
    if (d.hint) { const h = document.createElement('small'); h.textContent = d.hint + ' · default ' + (d.type === 'bool' ? (d.def ? 'on' : 'off') : d.def + d.unit); lab.appendChild(h); }
    else { const h = document.createElement('small'); h.textContent = 'default ' + (d.type === 'bool' ? (d.def ? 'on' : 'off') : d.def + d.unit); lab.appendChild(h); }
    row.appendChild(lab);
    const inp = document.createElement('input'); inp.disabled = !ed;
    const val = document.createElement('div'); val.className = 'val'; val.id = 'rv_' + d.k;
    if (d.type === 'bool') { inp.type = 'checkbox'; inp.checked = r[d.k]; inp.onchange = () => setRules(Object.assign({}, rulesNow(), { [d.k]: inp.checked })); row.appendChild(document.createElement('div')); row.appendChild(inp); }
    else {
      inp.type = 'range'; inp.min = d.min; inp.max = d.max; inp.step = d.step; inp.value = r[d.k]; val.textContent = r[d.k] + d.unit;
      inp.oninput = () => { val.textContent = inp.value + d.unit; };
      inp.onchange = () => setRules(Object.assign({}, rulesNow(), { [d.k]: +inp.value }));
      row.appendChild(inp); row.appendChild(val);
    }
    body.appendChild(row);
  }
}
function openRules(mode) { rulesMode = mode; renderRules(); show('rules'); }
$('preset').onchange = () => { const k = $('preset').value; if (G.PRESETS[k]) setRules(G.PRESETS[k].v); };
$('rulesReset').onclick = () => setRules({});
$('rulesDone').onclick = () => show(rulesMode === 'lobby' && Net.lobby ? 'lobby' : 'menu');
$('menuRulesBtn').onclick = () => openRules('offline');
$('lobbyRulesBtn').onclick = () => openRules('lobby');
setTimeout(updateRuleLines, 0);

// ---------------- audio (all synthesised) ----------------
const Snd = {
  ac: null, master: null, nb: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ac = new AC(); this.master = this.ac.createGain(); this.master.gain.value = settings.muted ? 0 : 0.7; this.master.connect(this.ac.destination);
      const len = this.ac.sampleRate; this.nb = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const d = this.nb.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.ambient();
    } catch (e) { this.ac = null; }
  },
  mute(m) { settings.muted = m; store.set('muted', m); if (this.master) this.master.gain.value = m ? 0 : 0.7; },
  ambient() {
    const ac = this.ac, src = ac.createBufferSource(); src.buffer = this.nb; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    const g = ac.createGain(); g.gain.value = 0.05;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 180; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
    const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sine'; o.frequency.value = 43; og.gain.value = 0.03; o.connect(og); og.connect(this.master); o.start();
  },
  tone(f0, dur, type, vol, f1, delay) {
    const ac = this.ac; if (!ac || vol <= 0.003) return;
    const t = ac.currentTime + (delay || 0);
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, freq, type, vol, q, delay, f1) {
    const ac = this.ac; if (!ac || vol <= 0.003) return;
    const t = ac.currentTime + (delay || 0);
    const s = ac.createBufferSource(); s.buffer = this.nb;
    const f = ac.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.setValueAtTime(freq, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = q || 1;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  },
  thump(f, dur, vol, delay) { this.tone(f * 1.8, dur, 'sine', vol, f, delay); },
  heartbeat(v) { this.thump(58, 0.16, v); this.thump(50, 0.18, v * 0.75, 0.2); },
  play(name, v) {
    if (!this.ac || v <= 0.01) return;
    switch (name) {
      case 'hit': this.noise(0.14, 2600, 'bandpass', 0.7 * v, 2); this.tone(640, 0.35, 'sawtooth', 0.22 * v, 300); this.thump(70, 0.2, 0.6 * v); break;
      case 'down': this.tone(520, 0.8, 'sawtooth', 0.22 * v, 160); this.thump(60, 0.3, 0.8 * v); break;
      case 'swing': this.noise(0.22, 1600, 'highpass', 0.3 * v, 0.7, 0, 4000); break;
      case 'pallet': this.thump(70, 0.3, 1.0 * v); this.noise(0.25, 700, 'lowpass', 0.6 * v); break;
      case 'break': for (let i = 0; i < 4; i++) this.noise(0.12, 1400 + i * 300, 'bandpass', 0.6 * v, 3, i * 0.07); this.thump(80, 0.2, 0.5 * v); break;
      case 'vault': this.noise(0.25, 900, 'bandpass', 0.35 * v, 1.5); break;
      case 'kvault': this.noise(0.4, 500, 'bandpass', 0.4 * v, 1.5); this.thump(60, 0.2, 0.5 * v, 0.3); break;
      case 'stun': this.tone(260, 0.45, 'square', 0.12 * v, 120); this.thump(55, 0.3, 0.8 * v); break;
      case 'hook': this.tone(1250, 0.25, 'triangle', 0.25 * v, 1180); this.tone(760, 1.2, 'sawtooth', 0.18 * v, 280, 0.05); break;
      case 'gendone': this.tone(110, 1.6, 'sawtooth', 0.12 * v, 165); this.tone(220, 1.4, 'triangle', 0.15 * v, 330, 0.1); this.thump(50, 0.4, 0.6 * v); break;
      case 'power': this.tone(98, 2.6, 'sawtooth', 0.16 * v); this.tone(147, 2.6, 'sawtooth', 0.12 * v, 0, 0.15); this.tone(196, 2.4, 'triangle', 0.1 * v, 0, 0.3); break;
      case 'explode': this.noise(0.6, 500, 'lowpass', 1.0 * v); this.thump(45, 0.4, 0.9 * v); this.noise(0.3, 4000, 'highpass', 0.3 * v); break;
      case 'fail': this.tone(180, 0.3, 'square', 0.15 * v, 90); break;
      case 'gong': this.tone(880, 0.6, 'triangle', 0.28 * v); this.tone(1320, 0.4, 'sine', 0.1 * v); break;
      case 'good': this.tone(1180, 0.09, 'sine', 0.22 * v); break;
      case 'great': this.tone(1500, 0.12, 'sine', 0.22 * v); this.tone(2000, 0.15, 'sine', 0.18 * v, 0, 0.06); break;
      case 'unhook': this.tone(420, 0.35, 'triangle', 0.2 * v, 640); break;
      case 'healed': this.tone(660, 0.25, 'sine', 0.2 * v); this.tone(880, 0.3, 'sine', 0.16 * v, 0, 0.1); break;
      case 'gate': this.noise(1.0, 300, 'bandpass', 0.5 * v, 2); this.tone(70, 1, 'sawtooth', 0.1 * v); break;
      case 'escape': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.18 * v, 0, i * 0.09)); break;
      case 'burst': this.noise(0.3, 1200, 'bandpass', 0.3 * v, 1, 0, 3000); break;
      case 'veil': this.tone(320, 1.2, 'sine', 0.18 * v, 70); this.noise(1.0, 400, 'lowpass', 0.2 * v); break;
      case 'unveil': this.tone(70, 1.0, 'sine', 0.2 * v, 300); break;
      case 'hatch': this.tone(65, 2.5, 'sine', 0.3 * v); this.tone(98, 2.5, 'sine', 0.15 * v); break;
      case 'hatchclose': this.thump(50, 0.5, 1.0 * v); this.noise(0.4, 600, 'lowpass', 0.6 * v); break;
      case 'death': this.tone(340, 1.8, 'sawtooth', 0.16 * v, 55); this.noise(1.5, 200, 'lowpass', 0.4 * v); break;
      case 'kick': this.thump(70, 0.25, 0.9 * v); this.noise(0.2, 2500, 'bandpass', 0.4 * v, 4); break;
      case 'pickup': case 'hookstart': case 'breakstart': this.thump(90, 0.15, 0.4 * v); break;
      case 'chest': this.tone(520, 0.15, 'triangle', 0.2 * v); this.tone(780, 0.25, 'triangle', 0.2 * v, 0, 0.1); this.tone(1040, 0.3, 'sine', 0.15 * v, 0, 0.2); break;
      case 'blind': this.noise(0.5, 3000, 'highpass', 0.4 * v); this.tone(900, 0.6, 'sawtooth', 0.12 * v, 200); break;
      case 'fuse': this.noise(0.8, 5000, 'highpass', 0.12 * v); break;
      case 'firecracker': for (let i = 0; i < 7; i++) { this.noise(0.08, 2500 + i * 300, 'bandpass', 0.7 * v, 2, i * 0.06); this.thump(120, 0.06, 0.4 * v, i * 0.06); } break;
    }
  },
};
const GLOBAL_SND = { gendone: 0.3, power: 0.7, hook: 0.45, death: 0.4, hatch: 0.35, escape: 0.3, gate: 0.25 };

// ---------------- input ----------------
const keys = {}; let mouseL = false, mouseR = false, mouseX = 0, mouseY = 0;
const counters = { sp: 0, q: 0, att: 0, rmb: 0, wig: 0 };
let lastWig = '';
addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  if (!S) return;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') { togglePause(); return; }
  if (e.repeat) return;
  keys[e.code] = true;
  Snd.init();
  if (e.code === 'Space') onSpace();
  if (e.code === 'KeyE' && S.role === 'k') counters.sp++;
  if (e.code === 'KeyQ') counters.q++;
  if (e.code === 'KeyR' && S.role === 's') counters.sp++;
  if (e.code === 'Tab') cycleSpectate();
  if (e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    const side = (e.code === 'KeyA' || e.code === 'ArrowLeft') ? 'L' : 'R';
    if (side !== lastWig) { counters.wig++; lastWig = side; }
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseL = mouseR = false; });
cv.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY; });
cv.addEventListener('mousedown', e => {
  Snd.init(); if (!S) return;
  if (e.button === 0) { mouseL = true; if (S.role === 'k') { counters.att++; predictLunge(); } }
  if (e.button === 2) { mouseR = true; if (S.role === 'k') counters.rmb++; }
});
addEventListener('mouseup', e => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
function onSpace() {
  if (S.sc && !S.sc.done && performance.now() >= S.sc.start) { resolveSkill(); return; }
  if (S.sc && !S.sc.done) return; // warning phase: do nothing
  counters.sp++;
}

// ---------------- networking ----------------
const Net = {
  ws: null, pid: null, lobby: null, pending: null,
  url() { const base = location.pathname.replace(/[^/]*$/, ''); return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + base + 'ws'; },
  open(onReady) {
    if (location.protocol === 'file:') { $('menuErr').textContent = 'Online play needs the game server. Open the game from its web address.'; return; }
    if (this.ws && this.ws.readyState === 1) { onReady(); return; }
    if (this.ws && this.ws.readyState === 0) { this.pending = onReady; return; }
    status('Connecting…');
    let ws;
    try { ws = new WebSocket(this.url()); } catch (e) { $('menuErr').textContent = 'Could not connect to the game server.'; return; }
    this.ws = ws; this.pending = onReady;
    ws.onopen = () => { $('status').classList.add('hidden'); const f = this.pending; this.pending = null; if (f) f(); };
    ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } this.handle(m); };
    ws.onclose = () => {
      const was = this.ws === ws; this.ws = null;
      if (!was) return;
      if (S && S.mode === 'online') { endMatch(); show('menu'); }
      else if (!$('lobby').classList.contains('hidden')) show('menu');
      $('menuErr').textContent = 'The connection to the game server closed.';
      status('Disconnected', 3000);
    };
    ws.onerror = () => { $('menuErr').textContent = 'Could not connect to the game server.'; };
  },
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); },
  handle(m) {
    switch (m.t) {
      case 'hello': this.pid = m.pid; break;
      case 'err': $('menuErr').textContent = m.msg; $('lobbyErr').textContent = m.msg; status(m.msg, 3000); break;
      case 'lobby': this.lobby = m; updateRuleLines(); if (!$('rules').classList.contains('hidden') && rulesMode === 'lobby') { renderRules(true); break; } if (!S || S.over) { if (S && S.over && !$('end').classList.contains('hidden')) { /* keep end screen until player clicks */ } else { endMatch(); renderLobby(); show('lobby'); } } break;
      case 'start': startOnline(m); break;
      case 's': if (S && S.mode === 'online') onState(m.s, m.e || []); break;
    }
  },
};
function renderLobby() {
  const L = Net.lobby; if (!L) return;
  $('lcode').textContent = L.code;
  const link = location.origin + location.pathname + '#' + L.code;
  $('llink').value = link;
  try { history.replaceState(null, '', '#' + L.code); } catch (e) { /* ignore */ }
  const host = L.host === Net.pid;
  $('start').disabled = !host; $('start').textContent = host ? 'Start match' : 'Waiting for host…';
  $('ldiff').value = L.diff; $('ldiff').disabled = !host;
  const box = $('slots'); box.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const p = L.players.find(x => x.slot === i);
    const d = document.createElement('div'); d.className = 'slot' + (p && p.pid === Net.pid ? ' me' : '');
    const col = i === 0 ? '#c33' : G.SURV_COLORS[i - 1];
    d.innerHTML = '<span class="dot" style="background:' + col + '"></span><span class="role">' + (i === 0 ? 'Killer' : 'Survivor ' + i) + '</span><span class="who ' + (p ? '' : 'bot') + '"></span>';
    d.querySelector('.who').textContent = p ? p.name + (p.pid === L.host ? ' (host)' : '') : 'Bot';
    d.onclick = () => Net.send({ t: 'slot', slot: i });
    box.appendChild(d);
  }
  const spect = L.players.filter(p => p.slot < 0);
  if (spect.length) { const d = document.createElement('div'); d.className = 'small'; d.textContent = 'Watching: ' + spect.map(p => p.name).join(', '); box.appendChild(d); }
}
$('create').onclick = () => { $('menuErr').textContent = ''; Snd.init(); store.set('name', myName()); Net.open(() => Net.send({ t: 'create', name: myName(), diff: $('diff').value, rules: settings.rules })); };
$('join').onclick = () => {
  $('menuErr').textContent = ''; Snd.init(); store.set('name', myName());
  const code = $('joincode').value.trim().toUpperCase(); if (!code) { $('menuErr').textContent = 'Type a room code.'; return; }
  Net.open(() => Net.send({ t: 'join', code, name: myName() }));
};
$('joincode').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
$('copy').onclick = () => {
  const v = $('llink').value;
  const done = () => { $('copy').textContent = 'Copied!'; setTimeout(() => $('copy').textContent = 'Copy link', 1500); };
  if (navigator.clipboard) navigator.clipboard.writeText(v).then(done, () => { $('llink').select(); document.execCommand('copy'); done(); });
  else { $('llink').select(); document.execCommand('copy'); done(); }
};
$('leave').onclick = () => { Net.send({ t: 'leave' }); Net.lobby = null; try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } show('menu'); };
$('start').onclick = () => Net.send({ t: 'start' });
$('ldiff').onchange = () => Net.send({ t: 'diff', diff: $('ldiff').value });
{
  const m = location.hash.match(/^#([A-Za-z]{4,5})$/);
  if (m) { $('joincode').value = m[1].toUpperCase(); $('join').textContent = 'Join ' + m[1].toUpperCase(); $('join').classList.add('primary'); $('menuErr').style.color = '#e7c36a'; $('menuErr').textContent = 'You were invited to room ' + m[1].toUpperCase() + '. Type your name and press Join.'; }
}

// ---------------- match state ----------------
let S = null;          // the current match view
let OFF = null;        // offline simulation
function setupMatch(info) {
  const map = info.map;
  S = {
    mode: info.mode, map, me: info.you, roster: info.roster, diff: info.diff, R: G.makeRules(info.rules),
    role: info.you === 0 ? 'k' : info.you > 0 ? 's' : 'x',
    view: { map, pallets: map.pallets.map(() => ({ st: 0 })), gates: map.gates.map(() => ({ open: false })) },
    snaps: [], last: null, px: 0, py: 0, pdir: 0, aim: 0, lastTp: -1, inited: false,
    marks: [], noises: [], feed: [], parts: [], sc: null, scFx: null, flashes: [], faim: 0,
    over: false, result: null, spec: info.you > 0 ? info.you : (info.you === 0 ? 0 : 1),
    cam: { x: map.kspawn.x, y: map.kspawn.y }, shake: 0, beatNext: 0, beatPulse: 0, powerT: -1e9,
    sendT: 0, lungeUntil: 0, t0: performance.now(), deco: null, ppm: 48, ox: 0, oy: 0, PX: 3,
  };
  for (const k in counters) counters[k] = 0;
  for (const k in keys) keys[k] = false;
  buildGround(map);
  hideAll();
  Snd.init();
  if (S.role === 'k') feed('You are the killer. Find them. Hook them.');
  else if (S.role === 's') feed('Repair 5 generators, open a gate, escape.');
  else feed('You are watching this match.');
}
function endMatch() {
  if (OFF) { clearInterval(OFF.timer); OFF = null; }
  S = null;
}
function startOffline(role) {
  Snd.init();
  store.set('name', myName());
  const diff = $('diff').value;
  const slot = role === 'k' ? 0 : 1 + Math.floor(Math.random() * 4);
  const seed = (Math.random() * 2 ** 31) >>> 0;
  const game = new G.Game({ seed, diff, rules: settings.rules, roster: [{ slot, name: myName(), bot: false }] });
  const roster = game.actors.map(a => ({ id: a.id, name: a.name, bot: a.bot, color: a.color, role: a.role }));
  endMatch();
  setupMatch({ mode: 'offline', map: game.map, you: slot, roster, diff, rules: settings.rules });
  OFF = { game, role, last: performance.now(), acc: 0 };
  OFF.timer = setInterval(() => {
    const now = performance.now(); OFF.acc += Math.min(0.25, (now - OFF.last) / 1000); OFF.last = now;
    let n = 0;
    while (OFF.acc >= 1 / 30 && n < 8) { OFF.acc -= 1 / 30; n++; game.tick(1 / 30); }
    if (n) onState(game.snapshot(), game.takeEvents());
  }, 1000 / 60);
}
function startOnline(m) {
  const map = m.map; G.buildDerived(map);
  endMatch();
  setupMatch({ mode: 'online', map, you: m.you, roster: m.roster, diff: m.diff, rules: m.rules });
}
$('soloS').onclick = () => startOffline('s');
$('soloK').onclick = () => startOffline('k');
function sendInput(msg) {
  if (!S) return;
  if (S.mode === 'offline' && OFF) OFF.game.setInput(S.me, msg);
  else Net.send(Object.assign({ t: 'i' }, msg));
}
function sendSkill(n, r) {
  if (S.mode === 'offline' && OFF) OFF.game.skillResult(S.me, n, r);
  else Net.send({ t: 'sc', n, r });
}

function onState(snap, events) {
  if (!S) return;
  const now = performance.now();
  S.snaps.push({ t: now, s: snap }); if (S.snaps.length > 40) S.snaps.shift();
  S.last = snap;
  snap.p.forEach((st, i) => { S.view.pallets[i].st = st; });
  snap.gt.forEach((g, i) => { S.view.gates[i].open = !!g[1]; });
  const me = S.me >= 0 ? snap.a[S.me] : null;
  if (me) {
    if (!S.inited) { S.inited = true; S.px = me.x; S.py = me.y; S.pdir = me.d; S.lastTp = me.tp; S.cam.x = me.x; S.cam.y = me.y; }
    if (S.sc && !S.sc.done && !(me.ac === 'repair' || me.ac === 'heal')) S.sc = null;
  }
  for (const e of events) handleEvent(e, now);
}
function viewer() {
  if (!S || !S.last) return null;
  const A = S.last.a;
  if (S.me >= 0) { const me = A[S.me]; if (S.me === 0 || me.st !== 'dead' && me.st !== 'escaped') return { id: S.me, x: S.px, y: S.py, role: S.role, a: me }; }
  let id = S.spec; if (!A[id] || A[id].st === 'dead' || A[id].st === 'escaped') { const alive = A.filter(a => a.id > 0 && a.st !== 'dead' && a.st !== 'escaped'); id = alive.length ? alive[0].id : 0; S.spec = id; }
  const p = interpActor(id); return { id, x: p.x, y: p.y, role: id === 0 ? 'k' : 's', a: A[id], spectating: true };
}
function cycleSpectate() {
  if (!S || !S.last) return;
  const A = S.last.a;
  if (S.me >= 0 && !(A[S.me].st === 'dead' || A[S.me].st === 'escaped')) return;
  const ids = A.filter(a => a.id === 0 || (a.st !== 'dead' && a.st !== 'escaped')).map(a => a.id);
  const i = ids.indexOf(S.spec); S.spec = ids[(i + 1) % ids.length];
}
function feed(text) { if (S) { S.feed.push({ text, t: performance.now() }); if (S.feed.length > 6) S.feed.shift(); } }
function sndAt(name, x, y) {
  const v = viewer(); let vol = 1;
  if (v && x != null) { const d = dist(v.x, v.y, x, y); vol = Math.pow(clamp(1 - d / 34, 0, 1), 1.3); }
  if (GLOBAL_SND[name]) vol = Math.max(vol, GLOBAL_SND[name]);
  Snd.play(name, vol);
}
function handleEvent(e, now) {
  switch (e.k) {
    case 'snd': {
      sndAt(e.s, e.x, e.y);
      if (e.s === 'hit' || e.s === 'down') { burst(e.x, e.y, '#a3141c', 18, 3.5); const v = viewer(); if (v && dist(v.x, v.y, e.x, e.y) < 3) S.shake = 0.35; }
      if (e.s === 'break') burst(e.x, e.y, '#8a6236', 16, 3);
      if (e.s === 'explode') burst(e.x, e.y, '#ffcf6a', 26, 5);
      if (e.s === 'pallet') burst(e.x, e.y, '#6d6257', 12, 2);
      if (e.s === 'stun') { burst(e.x, e.y, '#ffe9a0', 10, 2.5); const v = viewer(); if (v && v.role === 'k') S.shake = 0.5; }
      if (e.s === 'death') burst(e.x, e.y, '#2a0b0e', 30, 2);
      break;
    }
    case 'nz': S.noises.push({ x: e.x, y: e.y, t: now }); break;
    case 'mk': S.marks.push({ x: e.x, y: e.y, a: e.a, b: e.b, t: now }); if (S.marks.length > 500) S.marks.splice(0, 100); break;
    case 'msg': feed(e.s); break;
    case 'sc': if (e.to === S.me) { S.sc = { n: e.n, z: e.z, w: e.w, gw: e.gw, start: now + 600, dur: 1100, done: false }; Snd.play('gong', 1); } break;
    case 'scr': if (e.to === S.me) { S.scFx = { r: e.r, t: now }; if (e.r === 2) Snd.play('great', 1); else if (e.r === 1) Snd.play('good', 1); } break;
    case 'gen': break;
    case 'power': S.powerT = now; break;
    case 'item': if (e.to === S.me) { feed(e.s); S.itemFx = now; } break;
    case 'reveal': if (e.id === S.me) feed('You missed the skill check. The killer can see where you are!'); break;
    case 'fc': S.flashes.push({ x: e.x, y: e.y, t: now + 800 }); break;
    case 'over': S.over = true; S.result = e.result; setTimeout(() => showEnd(), 2200); break;
  }
}
function resolveSkill() {
  const sc = S.sc; if (!sc || sc.done) return;
  const f = (performance.now() - sc.start) / sc.dur;
  let r = 0;
  if (f >= sc.z && f <= sc.z + sc.gw) r = 2; else if (f >= sc.z && f <= sc.z + sc.w) r = 1;
  sc.done = true; sendSkill(sc.n, r);
  if (r === 0) S.scFx = { r: 0, t: performance.now() };
}
function predictLunge() {
  const me = S.last && S.last.a[0]; if (!me || S.me !== 0) return;
  if (!me.ac && me.cd <= 0 && me.ca < 0 && me.vl === 0) S.lungeUntil = performance.now() + C.LUNGE_T * 1000;
}

// ---------------- local movement + input sending ----------------
function localUpdate(dt) {
  const snap = S.last; if (!snap || S.me < 0) return;
  const me = snap.a[S.me];
  // facing / aim
  { const mxw = (mouseX / S.PX - S.ox) / PPM, myw = (mouseY / S.PX - S.oy) / PPM + (S.role === 'k' ? 1.0 : 0.8); const a = Math.atan2(myw - S.py, mxw - S.px); if (isFinite(a)) { if (S.role === 'k') S.aim = a; else S.faim = a; } }
  if (me.tp !== S.lastTp) { S.lastTp = me.tp; S.px = me.x; S.py = me.y; }
  const locked = me.lk || (S.role === 's' && me.st !== 'free' && me.st !== 'dying');
  let mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  let my = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
  const ml = Math.hypot(mx, my); if (ml) { mx /= ml; my /= ml; }
  const shift = keys.ShiftLeft || keys.ShiftRight;
  const run = settings.autorun ? !shift : shift;
  const cr = !!(keys.KeyC || keys.ControlLeft);
  const now = performance.now();
  if (locked) {
    const p = interpActor(S.me);
    S.px += (p.x - S.px) * Math.min(1, dt * 14); S.py += (p.y - S.py) * Math.min(1, dt * 14);
  } else {
    let spd, vx = mx, vy = my;
    if (S.role === 's') {
      if (me.st === 'dying') spd = C.S_CRAWL;
      else { spd = cr ? C.S_CROUCH : run ? C.S_RUN : C.S_WALK; if (run && !cr && (me.ha || me.bu)) spd *= 1.5; }
    } else {
      spd = me.sp;
      if (now < S.lungeUntil) { spd = C.K_LUNGE; vx = Math.cos(S.aim); vy = Math.sin(S.aim); }
      else if (now - S.lungeUntil < 250 && me.ac !== 'lunge') spd = Math.min(spd, C.K_CD_MISS);
    }
    if (vx || vy) {
      const a = { x: S.px, y: S.py, r: S.role === 'k' ? C.KR : C.R };
      G.moveCircle(S.view, a, vx * spd * dt, vy * spd * dt);
      S.px = a.x; S.py = a.y;
      if (S.role === 's') S.pdir = Math.atan2(vy, vx);
    }
    if (dist(S.px, S.py, me.x, me.y) > 4.5) { S.px = me.x; S.py = me.y; }
  }
  S.sendT -= dt;
  if (S.sendT <= 0) {
    S.sendT = 1 / 30;
    sendInput({ x: +S.px.toFixed(3), y: +S.py.toFixed(3), d: +(S.role === 'k' ? S.aim : S.pdir).toFixed(3), mx: +mx.toFixed(2), my: +my.toFixed(2), run, cr, act: !!(keys.KeyE || (mouseL && S.role === 's')) && S.role === 's', sp: counters.sp, q: counters.q, att: counters.att, rmb: counters.rmb, wig: counters.wig, it: S.role === 's' && !!(keys.KeyF || mouseR), fa: +(S.faim || 0).toFixed(3) });
  }
  // skill check timeout
  if (S.sc && !S.sc.done && now > S.sc.start + S.sc.dur) { S.sc.done = true; sendSkill(S.sc.n, 0); S.scFx = { r: 0, t: now }; }
}

// ---------------- interpolation ----------------
function interpActor(id) {
  const buf = S.snaps; if (!buf.length) return { x: 0, y: 0, d: 0 };
  const rt = performance.now() - 110;
  let a = buf[0], b = buf[buf.length - 1];
  for (let i = buf.length - 1; i > 0; i--) { if (buf[i - 1].t <= rt) { a = buf[i - 1]; b = buf[i]; break; } }
  const A = a.s.a[id], B = b.s.a[id];
  if (!A || !B) return B || A;
  if (A.tp !== B.tp && dist(A.x, A.y, B.x, B.y) > 1.5) return B;
  const span = b.t - a.t, f = span > 0 ? clamp((rt - a.t) / span, 0, 1) : 1;
  return { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, d: A.d + angDiff(B.d, A.d) * f };
}

// ---------------- pixel renderer (2.5D, low resolution, scaled up crisp) ----------------
const PPM = 16;                               // low-res pixels per metre
const lo = document.createElement('canvas'), L = lo.getContext('2d');
const fogLo = document.createElement('canvas'), FL = fogLo.getContext('2d');
let PX = 3, Wl = 0, Hl = 0, OX = 0, OY = 0;
let SPR = null, ground = null;
function sizeLo() {
  PX = clamp(Math.round(H / 400), 2, 4); Wl = Math.ceil(W / PX); Hl = Math.ceil(H / PX);
  if (lo.width !== Wl || lo.height !== Hl) { lo.width = Wl; lo.height = Hl; fogLo.width = Wl; fogLo.height = Hl; }
}
const wx = x => Math.round(x * PPM + OX), wy = y => Math.round(y * PPM + OY);
function R(x, y, w, h, c) { if (w <= 0 || h <= 0) return; L.fillStyle = c; L.fillRect(x, y, w, h); }
function disc(cx, cy, r, c) { L.fillStyle = c; for (let dy = -r; dy <= r; dy++) { const w = Math.floor(Math.sqrt(r * r - dy * dy + r * 0.8)); L.fillRect(cx - w, cy + dy, 2 * w + 1, 1); } }
function oval(cx, cy, rx, ry, c) { L.fillStyle = c; for (let dy = -ry; dy <= ry; dy++) { const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry + 0.5)))); L.fillRect(cx - w, cy + dy, 2 * w + 1, 1); } }
const H_ = Art.hash;
function makeDeco() { return null; }
function buildGround(map) { if (!SPR) SPR = Art.build(); ground = Art.ground(map.MW, map.MH, PPM, (map.seed || 1) % 100000); }

// ---------------- particles ----------------
function burst(x, y, col, n, sp) {
  if (!S) return;
  for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = Math.random() * sp; S.parts.push({ x, y, z: 0.6 + Math.random() * 0.4, vz: 1 + Math.random() * 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.7, t: 0, col }); }
  if (S.parts.length > 400) S.parts.splice(0, S.parts.length - 400);
}

// ---------------- visibility ----------------
function canSee(v, x, y, extra) {
  const d = dist(v.x, v.y, x, y);
  if (v.role === 'k') {
    if (d > C.VIS_K + (extra || 0)) return false;
    if (d > C.K_NEAR && Math.abs(angDiff(Math.atan2(y - v.y, x - v.x), v.dir)) > C.KCONE + 0.05) return false;
  } else if (d > C.VIS_S + (extra || 0)) return false;
  return G.los(S.map, v.x, v.y, x, y);
}

// ---------------- frame loop ----------------
let lastFrame = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  sizeLo();
  if (!S) { drawIdle(now); return; }
  if (!S.last) { ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
  localUpdate(dt);
  draw(now, dt);
}
requestAnimationFrame(frame);

let idleGround = null;
function drawIdle(now) {
  if (!SPR) SPR = Art.build();
  if (!idleGround) idleGround = Art.ground(60, 40, PPM, 77);
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalAlpha = 1;
  const t = now / 1000;
  const ox = Math.round(-((t * 6) % (idleGround.width - Wl - 1)));
  L.fillStyle = '#000'; L.fillRect(0, 0, Wl, Hl);
  L.drawImage(idleGround, ox > -(idleGround.width - Wl) ? ox : 0, 0);
  // a few trees and the killer walking through the fog
  for (let i = 0; i < 9; i++) { const x = ((i * 97 + 30) % (Wl + 60)) - 30, y = 40 + ((i * 53) % (Hl - 60)); tree(x, y + 20); }
  const kx = ((t * 18) % (Wl + 80)) - 40, ky = Math.round(Hl * 0.62);
  oval(Math.round(kx), ky + 1, 9, 3, 'rgba(0,0,0,0.45)');
  const fr = SPR.killer.right[Math.floor(t * 5) % 4];
  L.drawImage(fr, Math.round(kx - fr.width / 2), ky - fr.height + 2);
  const sx = ((t * 18) % (Wl + 80)) - 40 + 70, sfr = SPR.surv[2].right[Math.floor(t * 9) % 4];
  oval(Math.round(sx), ky + 1, 6, 2, 'rgba(0,0,0,0.45)'); L.drawImage(sfr, Math.round(sx - sfr.width / 2), ky - sfr.height + 2);
  L.fillStyle = 'rgba(5,8,22,0.55)'; L.fillRect(0, 0, Wl, Hl);
  for (let i = 0; i < 6; i++) {
    const x = (Math.sin(t / 9 + i * 1.7) * 0.5 + 0.5) * Wl, y = (Math.cos(t / 11 + i * 2.3) * 0.5 + 0.5) * Hl, r = 60 + i * 14;
    const g = L.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(150,160,190,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    L.fillStyle = g; L.fillRect(0, 0, Wl, Hl);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
  ctx.drawImage(lo, 0, 0, Wl * PX * DPR, Hl * PX * DPR);
}

// ---------------- environment pieces ----------------
const WALLH = 20;
const PAL = {
  wall: { top: '#5d6272', hi: '#737a8c', front: '#3d414e', front2: '#353844', mortar: '#2a2c36' },
  border: { top: '#263322', hi: '#324330', front: '#1a2418', front2: '#16201a', mortar: '#111a11' },
};
function wallStrip(r, y0, y1, last, kind) {
  const P = PAL[kind] || PAL.wall, hh = kind === 'border' ? 26 : WALLH;
  const X = wx(r.x), X2 = wx(r.x + r.w), w = X2 - X, Y0 = wy(y0), Y1 = wy(y1);
  const first = Math.abs(y0 - r.y) < 1e-6;
  R(X, Y0 - hh, w, Y1 - Y0, P.top);
  if (kind === 'border') { for (let yy = Y0 - hh; yy < Y1 - hh; yy += 2) for (let xx = X + ((yy & 2) ? 1 : 0); xx < X2; xx += 4) if (H_(xx - OX, yy - OY, 5) < 0.45) R(xx, yy, 1, 1, P.hi); }
  else if (first) R(X, Y0 - hh, w, 1, P.hi);
  R(X - 1, Y0 - hh, 1, Y1 - Y0, '#0b0c10'); R(X2, Y0 - hh, 1, Y1 - Y0, '#0b0c10');
  if (first) R(X - 1, Y0 - hh - 1, w + 2, 1, '#0b0c10');
  if (last) {
    const fy = Y1 - hh;
    R(X, fy, w, hh, P.front);
    for (let row = 0, yy = fy + 4; yy < Y1 - 1; yy += 5, row++) {
      R(X, yy, w, 1, P.mortar);
      const off = row % 2 ? 4 : 0;
      for (let xx = X + ((8 - ((X - OX + off) % 8)) % 8); xx < X2; xx += 8) R(xx, yy - 4, 1, 4, P.mortar);
    }
    if (kind === 'border') for (let xx = X; xx < X2; xx += 3) if (H_(xx - OX, 9, 4) < 0.5) R(xx, fy + 1 + Math.floor(H_(xx, 3, 1) * 6), 1, 2, P.hi);
    R(X, fy, w, 1, P.front2); R(X, Y1 - 1, w, 1, '#0b0c10');
    R(X - 1, fy, 1, hh, '#0b0c10'); R(X2, fy, 1, hh, '#0b0c10');
  }
}
function windowPiece(wd) {
  const X = wx(wd.x), X2 = wx(wd.x + wd.w), Y0 = wy(wd.y), Y1 = wy(wd.y + wd.h), w = X2 - X;
  const hh = WALLH;
  R(X, Y0 - hh, w, Y1 - Y0, '#6b5236'); R(X - 1, Y0 - hh - 1, w + 2, 1, '#0b0c10');
  R(X - 1, Y0 - hh, 1, Y1 - Y0, '#0b0c10'); R(X2, Y0 - hh, 1, Y1 - Y0, '#0b0c10');
  if (wd.ax === 'x') R(X + Math.floor(w / 2), Y0 - hh + 1, 1, Y1 - Y0 - 2, '#2a1f14');
  // front face: wall below the sill + a dark opening with a wooden frame
  const fy = Y1 - hh;
  R(X, fy, w, hh, '#3d414e');
  if (wd.ax === 'y') {
    R(X + 1, fy + 2, w - 2, hh - 9, '#7a5c3a'); R(X + 2, fy + 3, w - 4, hh - 11, '#0e1520');
    R(X + 3, fy + 4, 2, 1, '#9fb4c8'); R(X + w - 6, fy + hh - 11, 2, 1, '#6f8296');
  } else { R(X, fy + 2, w, 3, '#7a5c3a'); }
  R(X, Y1 - 1, w, 1, '#0b0c10'); R(X - 1, fy, 1, hh, '#0b0c10'); R(X2, fy, 1, hh, '#0b0c10');
}
function tree(X, Yb) {
  oval(X + 3, Yb, 11, 4, 'rgba(0,0,0,0.4)');
  R(X - 2, Yb - 12, 5, 12, '#3a2a20'); R(X + 1, Yb - 12, 2, 12, '#2a1d16'); R(X - 3, Yb - 1, 7, 1, '#2a1d16');
  const cy = Yb - 26;
  disc(X, cy, 15, '#0a120c'); disc(X, cy, 14, '#16301d'); disc(X - 2, cy - 2, 11, '#1e3f26'); disc(X - 4, cy - 4, 7, '#285331'); disc(X - 6, cy - 6, 3, '#346a3d');
  for (let i = 0; i < 9; i++) { const a = H_(X - OX, i, 2) * TAU, d = 4 + H_(i, X - OX, 3) * 9; R(X + Math.round(Math.cos(a) * d), cy + Math.round(Math.sin(a) * d), 2, 1, i % 2 ? '#0f2214' : '#2f5e38'); }
}
function rock(r) {
  const X = wx(r.x), X2 = wx(r.x + r.w), Y0 = wy(r.y), Y1 = wy(r.y + r.h), w = X2 - X, hh = 11;
  const cx = Math.round((X + X2) / 2), rx = Math.round(w / 2);
  oval(cx + 2, Y1, rx + 2, 3, 'rgba(0,0,0,0.4)');
  const top = Y0 - hh, bot = Y1, ry = Math.round((bot - top) / 2), cy = top + ry;
  oval(cx, cy, rx + 1, ry + 1, '#0b0c10');
  oval(cx, cy, rx, ry, '#4a4842');
  oval(cx - 1, cy - 2, rx - 1, ry - 2, '#615e56');
  oval(cx - 2, cy - 4, Math.max(1, rx - 4), Math.max(1, ry - 5), '#78746a');
  R(cx - Math.round(rx * 0.5), cy - ry + 2, Math.max(2, Math.round(rx * 0.4)), 1, '#8f8a7e');
  for (let i = 0; i < 6; i++) R(cx - rx + 2 + Math.floor(H_(i, r.x * 10 | 0, 4) * (w - 4)), cy - ry + 1 + Math.floor(H_(r.y * 10 | 0, i, 5) * 3), 2, 1, '#3e5a34');
  R(cx + Math.round(rx * 0.2), cy - 1, 1, Math.max(2, ry - 2), '#3d3b36');
}
function genPiece(g, gs, now) {
  const X = wx(g.x), X2 = wx(g.x + g.w), Y0 = wy(g.y), Y1 = wy(g.y + g.h), w = X2 - X, hh = 14;
  const prog = gs[0] / S.R.GEN_CH, done = gs[1], reg = gs[2], rep = gs[3];
  const jx = rep && !done ? (Math.random() < 0.5 ? 1 : 0) : 0;
  oval(Math.round((X + X2) / 2) + 2, Y1, Math.round(w / 2) + 2, 3, 'rgba(0,0,0,0.45)');
  const x = X + jx;
  R(x - 1, Y0 - hh - 1, w + 2, Y1 - Y0 + hh + 2, '#0b0c10');
  R(x, Y0 - hh, w, Y1 - Y0, '#6e5a3c'); R(x, Y0 - hh, w, 1, '#8a7148'); R(x + 1, Y0 - hh + 1, w - 2, Y1 - Y0 - 2, '#5e4c33');
  // pistons on top
  const np = Math.max(2, Math.floor(w / 6));
  for (let i = 0; i < np; i++) {
    const ph = done ? Math.sin(now / 70 + i * 2) : rep ? Math.sin(now / 130 + i * 2) : 0;
    const px = x + 2 + Math.floor(i * (w - 4) / np), py = Y0 - hh + 2 - Math.round(ph * 2 + (rep || done ? 1 : 0));
    R(px, py - 3, 3, 5, '#a29c82'); R(px, py - 3, 3, 1, '#c2bc9e'); R(px + 2, py - 2, 1, 4, '#6f6a55');
  }
  // antenna + lamp
  R(x + w - 3, Y0 - hh - 7, 1, 7, '#5a5648');
  R(x + w - 4, Y0 - hh - 9, 3, 3, done ? '#ffe27a' : reg ? '#ff5a3a' : '#3a3628');
  // front face with grille and progress lamps
  R(x, Y1 - hh, w, hh, '#4a3d2b'); R(x, Y1 - hh, w, 1, '#6e5a3c');
  for (let xx = x; xx < x + w; xx += 4) { R(xx, Y1 - hh + 1, 2, 2, '#d9a92a'); R(xx + 2, Y1 - hh + 1, 2, 2, '#1d1a14'); }
  for (let yy = Y1 - hh + 5; yy < Y1 - 5; yy += 2) R(x + 2, yy, w - 4, 1, '#33291d');
  for (let i = 0; i < 5; i++) {
    const on = done || prog > i / 5 + 0.08;
    R(x + 2 + Math.floor(i * (w - 5) / 4), Y1 - 4, 2, 2, done ? '#ffe27a' : on ? '#c9a24a' : '#24211a');
  }
  R(x, Y1 - 1, w, 1, '#2b2920');
  if (reg && !done && Math.random() < 0.25) burst(g.x + g.w / 2, g.y + g.h / 2, '#ff6a3a', 1, 1.5);
  if (rep && !done && Math.random() < 0.05) burst(g.x + g.w / 2, g.y + g.h / 2, '#ffd36a', 1, 1);
}
function hookPiece(h, now) {
  const X = wx(h.x), Y = wy(h.y);
  oval(X + 2, Y + 1, 6, 2, 'rgba(0,0,0,0.45)');
  R(X - 4, Y - 2, 9, 3, '#3c3a3a'); R(X - 4, Y - 2, 9, 1, '#4e4b4a');
  R(X - 2, Y - 34, 4, 33, '#0b0c10'); R(X - 1, Y - 33, 2, 32, '#4a3a30'); R(X, Y - 33, 1, 32, '#382b24');
  R(X - 2, Y - 35, 10, 3, '#0b0c10'); R(X - 1, Y - 34, 9, 1, '#5a4a3e');
  R(X + 6, Y - 32, 1, 5, '#9aa0a8'); R(X + 5, Y - 27, 1, 2, '#9aa0a8'); R(X + 6, Y - 25, 2, 1, '#c3c8ce'); R(X + 8, Y - 27, 1, 2, '#9aa0a8');
  R(X - 1, Y - 20, 2, 3, '#7a1a1e'); R(X + 1, Y - 18, 1, 3, '#5e1216');
}
function chestPiece(c, st, now) {
  const X = wx(c.x), X2 = wx(c.x + c.w), Y0 = wy(c.y), Y1 = wy(c.y + c.h), w = X2 - X, hh = 9;
  oval(Math.round((X + X2) / 2) + 2, Y1, Math.round(w / 2) + 2, 2, 'rgba(0,0,0,0.45)');
  const open = st === 1;
  if (open) { R(X - 1, Y0 - hh - 9, w + 2, 9, '#0b0c10'); R(X, Y0 - hh - 8, w, 8, '#6b4424'); R(X, Y0 - hh - 8, w, 1, '#c9a24a'); R(X + 1, Y0 - hh - 7, w - 2, 1, '#8a5a30'); }
  R(X - 1, Y0 - hh - 1, w + 2, Y1 - Y0 + hh + 2, '#0b0c10');
  R(X, Y0 - hh, w, Y1 - Y0, open ? '#1a0f08' : '#8a5a30');
  if (!open) { R(X, Y0 - hh, w, 1, '#a8733e'); R(X + Math.floor(w / 3), Y0 - hh, 1, Y1 - Y0, '#c9a24a'); R(X + Math.floor(2 * w / 3), Y0 - hh, 1, Y1 - Y0, '#c9a24a'); }
  else if (Math.floor(now / 300) % 2) R(X + 2, Y0 - hh + 1, 1, 1, '#ffe27a');
  R(X, Y1 - hh, w, hh, '#5e3a1e'); R(X, Y1 - hh, w, 1, '#c9a24a'); R(X, Y1 - 1, w, 1, '#3a220f');
  R(X + Math.floor(w / 3), Y1 - hh, 1, hh, '#c9a24a'); R(X + Math.floor(2 * w / 3), Y1 - hh, 1, hh, '#c9a24a');
  if (!open) { R(X + Math.floor(w / 2) - 1, Y1 - hh + 2, 3, 3, '#e7c36a'); R(X + Math.floor(w / 2), Y1 - hh + 3, 1, 1, '#3a220f'); }
  if (st < 0) { R(X - 3, Y0 - hh - 6, w + 6, 4, '#0b0c10'); R(X - 2, Y0 - hh - 5, Math.round((w + 4) * -st), 2, '#e7c36a'); }
}
function hookBroken(h) {
  const X = wx(h.x), Y = wy(h.y);
  oval(X + 2, Y + 1, 6, 2, 'rgba(0,0,0,0.45)');
  R(X - 4, Y - 2, 9, 3, '#3c3a3a');
  R(X - 2, Y - 12, 4, 11, '#0b0c10'); R(X - 1, Y - 11, 2, 10, '#4a3a30');
  R(X + 3, Y - 2, 6, 1, '#5a4a3e'); R(X + 5, Y - 1, 2, 1, '#9aa0a8'); R(X - 6, Y, 3, 1, '#5a4a3e');
}
function palletUp(p) {
  // stood on its end at one side of the gap
  const horiz = p.w > p.h;
  const X = horiz ? wx(p.x) : wx(p.x + p.w / 2) - 3, Y = horiz ? wy(p.y + p.h) : wy(p.y) + 3, w = 6, hh = 20;
  R(X - 1, Y - hh - 1, w + 2, hh + 2, '#0b0c10');
  R(X, Y - hh, w, hh, '#9a7442'); R(X + w - 2, Y - hh, 2, hh, '#7a5a32');
  for (let yy = Y - hh + 3; yy < Y; yy += 5) R(X, yy, w, 1, '#5e4426');
  R(X, Y - hh, w, 1, '#b48a52');
}
function palletDown(p) {
  const X = wx(p.x), X2 = wx(p.x + p.w), Y0 = wy(p.y), Y1 = wy(p.y + p.h), w = X2 - X, hh = 5;
  R(X - 1, Y0 - hh - 1, w + 2, Y1 - Y0 + hh + 2, '#0b0c10');
  R(X, Y0 - hh, w, Y1 - Y0, '#9a7442');
  if (p.w > p.h) for (let xx = X + 2; xx < X2; xx += 4) R(xx, Y0 - hh, 1, Y1 - Y0, '#6e5130');
  else for (let yy = Y0 - hh + 2; yy < Y1 - hh; yy += 4) R(X, yy, w, 1, '#6e5130');
  R(X, Y1 - hh, w, hh, '#6e5130'); R(X, Y1 - hh, w, 1, '#86643c');
}
function palletBroken(p) {
  const X = wx(p.x), Y = wy(p.y);
  for (let i = 0; i < 6; i++) R(X + Math.floor(H_(i, p.id, 7) * p.w * PPM), Y + Math.floor(H_(p.id, i, 8) * p.h * PPM), 3, 1, i % 2 ? '#6e5130' : '#9a7442');
}
function gatePieces(g, gs, powered, now, push) {
  const d = g.door, open = gs[1], prog = gs[0];
  const horiz = d.w > d.h;
  // two pillars
  const pil = horiz ? [{ x: d.x - 0.6, y: d.y - 0.3, w: 0.6, h: d.h + 0.6 }, { x: d.x + d.w, y: d.y - 0.3, w: 0.6, h: d.h + 0.6 }] : [{ x: d.x - 0.3, y: d.y - 0.6, w: d.w + 0.6, h: 0.6 }, { x: d.x - 0.3, y: d.y + d.h, w: d.w + 0.6, h: 0.6 }];
  for (const p of pil) push(p.y + p.h, () => { const X = wx(p.x), X2 = wx(p.x + p.w), Y0 = wy(p.y), Y1 = wy(p.y + p.h), hh = 32; R(X - 1, Y0 - hh - 1, X2 - X + 2, Y1 - Y0 + hh + 2, '#0b0c10'); R(X, Y0 - hh, X2 - X, Y1 - Y0, '#6a6e7c'); R(X, Y1 - hh, X2 - X, hh, '#454956'); R(X, Y1 - hh, X2 - X, 1, '#7d8292'); R(X + 1, Y0 - hh - 3, X2 - X - 2, 3, powered ? (open ? '#7dff9a' : '#ff4040') : '#2a2a30'); });
  push(d.y + d.h, () => {
    const X = wx(d.x), X2 = wx(d.x + d.w), Y0 = wy(d.y), Y1 = wy(d.y + d.h), hh = 26;
    if (!open) {
      if (horiz) { R(X, Y1 - hh, X2 - X, 2, '#2b2d33'); for (let xx = X + 1; xx < X2; xx += 3) R(xx, Y1 - hh, 2, hh, '#6f747f'); R(X, Y1 - Math.floor(hh / 2), X2 - X, 1, '#2b2d33'); }
      else { R(X, Y0 - hh, X2 - X, Y1 - Y0, '#5c6068'); for (let yy = Y0 - hh; yy < Y1 - hh; yy += 3) R(X, yy, X2 - X, 1, '#2b2d33'); R(X, Y1 - hh, X2 - X, hh, '#6f747f'); }
    } else {
      const e = g.esc; const ex = wx(e.x), ey = wy(e.y);
      L.fillStyle = 'rgba(220,235,255,0.18)'; L.fillRect(ex, ey, wx(e.x + e.w) - ex, wy(e.y + e.h) - ey);
    }
  });
  const s = g.sw;
  push(s.y + s.h, () => {
    const X = wx(s.x), Y0 = wy(s.y), Y1 = wy(s.y + s.h), w = wx(s.x + s.w) - X, hh = 15;
    R(X - 1, Y0 - hh - 1, w + 2, Y1 - Y0 + hh + 2, '#0b0c10'); R(X, Y0 - hh, w, Y1 - Y0, '#3a3c44'); R(X, Y1 - hh, w, hh, '#2a2b31');
    for (let i = 0; i < 3; i++) { const lit = open || prog > (i + 1) / 3 - 0.01; R(X + 2 + i * 3, Y1 - hh + 2, 2, 2, lit ? (open ? '#7dff9a' : '#ff4040') : powered ? '#5a1d1d' : '#1a1a1d'); }
    R(X + w - 3, Y1 - hh + 6, 2, 5, powered && !open ? '#d8b34a' : '#4a4a50');
  });
}
function hatchPiece(h, st, now) {
  const X = wx(h.x), Y = wy(h.y), s = 10;
  R(X - s - 1, Y - s - 1, 2 * s + 2, 2 * s + 2, '#0b0c10');
  if (st === 1) {
    R(X - s, Y - s, 2 * s, 2 * s, '#020306');
    const r = 4 + Math.round(2 + 2 * Math.sin(now / 200));
    L.fillStyle = 'rgba(170,195,255,0.8)'; for (let a = 0; a < 16; a++) { const an = a / 16 * TAU + now / 600; L.fillRect(X + Math.round(Math.cos(an) * r), Y + Math.round(Math.sin(an) * r), 1, 1); }
  } else { R(X - s, Y - s, 2 * s, 2 * s, '#4b4e57'); R(X - s + 2, Y - s + 2, 2 * s - 4, 2 * s - 4, '#3d4048'); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) R(X + a * (s - 3), Y + b * (s - 3), 1, 1, '#777'); }
}

// ---------------- actors ----------------
function dirKey(d) { const c = Math.cos(d), s = Math.sin(d); if (Math.abs(c) > Math.abs(s) * 1.15) return c < 0 ? 'left' : 'right'; return s > 0 ? 'down' : 'up'; }
function blit(img, X, Yf, alpha) {
  if (alpha != null && alpha < 1) L.globalAlpha = alpha;
  L.drawImage(img, Math.round(X - img.width / 2), Math.round(Yf - img.height + 1));
  L.globalAlpha = 1;
}
function survivorSprite(a, p, now) {
  const set = SPR.surv[a.id - 1], X = wx(p.x), Y = wy(p.y);
  if (a.st === 'hooked') {
    const sw = Math.round(Math.sin(now / 500) * 1);
    blit(set.hang, X + 6 + sw, Y - 2);
    return;
  }
  if (a.st === 'dying') {
    oval(X + 1, Y + 1, 12, 4, 'rgba(110,8,14,0.65)');
    const img = Math.cos(p.d || 0) > 0 ? set.lieR : set.lieL;
    L.drawImage(img, X - 13, Y - 10);
    return;
  }
  oval(X + 1, Y + 1, 6, 2, 'rgba(0,0,0,0.5)');
  const k = dirKey(p.d || 0);
  const moving = a.mv > 0.4 || (a.id === S.me && (keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD || keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight) && !a.lk);
  const rate = a.mv > 3.2 ? 95 : 150;
  const f = moving ? Math.floor(now / rate) % 4 : 0;
  let img = set[k][f];
  const bob = !moving && Math.floor(now / 600) % 2 ? 1 : 0;
  if (a.cr) {
    // crouch: draw squashed
    L.drawImage(img, 0, 0, img.width, img.height, X - img.width / 2, Y - Math.round(img.height * 0.72) + 1, img.width, Math.round(img.height * 0.72));
  } else blit(img, X, Y + bob);
  if (a.hp === 1) { R(X - 2, Y - 11, 1, 2, '#c3121c'); R(X + 1, Y - 9, 2, 1, '#c3121c'); if (Math.floor(now / 400) % 3 === 0) R(X, Y - 4, 1, 1, '#c3121c'); }
  if (a.ac === 'repair' || a.ac === 'heal' || a.ac === 'gate' || a.ac === 'unhook') { if (Math.floor(now / 250) % 2) R(X + 5, Y - 26, 2, 2, '#ffd36a'); }
}
function killerSprite(a, p, now, alpha) {
  const X = wx(p.x), Y = wy(p.y), k = dirKey(p.d || 0), set = SPR.killer;
  oval(X + 1, Y + 1, 9, 3, 'rgba(0,0,0,0.5)');
  const moving = a.mv > 0.4;
  const f = moving ? Math.floor(now / (a.ac === 'lunge' ? 70 : 140)) % 4 : 0;
  let img = (a.ac === 'lunge' && a.ap > 0.15) || (a.cd > 2) ? set.atk[k] : set[k][f];
  if (a.vl === 2 || a.vl === 1 || a.vl === 3) {
    // shimmer: draw in slices with a sideways wobble
    L.globalAlpha = alpha;
    const y0 = Math.round(Y - img.height + 1), x0 = Math.round(X - img.width / 2);
    for (let yy = 0; yy < img.height; yy += 2) { const dx = Math.round(Math.sin(now / 90 + yy * 0.6) * 1.5); L.drawImage(img, 0, yy, img.width, 2, x0 + dx, y0 + yy, img.width, 2); }
    L.globalAlpha = 1;
  } else blit(img, X, Y, alpha);
  if (a.ca >= 0) { // carried survivor over the shoulder
    const set2 = SPR.surv[a.ca - 1]; const img2 = Math.cos(p.d || 0) > 0 ? set2.lieL : set2.lieR;
    L.drawImage(img2, X - 13, Y - 40);
  }
  if (a.ac === 'stun') for (let i = 0; i < 3; i++) { const t = now / 250 + i * TAU / 3; R(X + Math.round(Math.cos(t) * 8), Y - 40 + Math.round(Math.sin(t) * 2), 2, 2, '#ffe9a0'); }
}

// ---------------- main draw ----------------
function draw(now, dt) {
  const v = viewer(); if (!v) return;
  const snap = S.last, A = snap.a, map = S.map;
  v.dir = v.id === S.me ? (S.role === 'k' ? S.aim : S.pdir) : (interpActor(v.id).d || 0);
  const isK = v.role === 'k';
  // camera (metres), rounded to whole low-res pixels
  let tx = v.x, ty = v.y - 0.6;
  if (isK) { tx += Math.cos(v.dir) * 3; ty += Math.sin(v.dir) * 3; }
  if (!isFinite(tx) || !isFinite(ty)) { tx = v.x; ty = v.y; }
  if (!isFinite(S.cam.x) || !isFinite(S.cam.y)) { S.cam.x = tx; S.cam.y = ty; }
  S.cam.x += (tx - S.cam.x) * Math.min(1, dt * 6); S.cam.y += (ty - S.cam.y) * Math.min(1, dt * 6);
  let shx = 0, shy = 0; if (S.shake > 0) { S.shake -= dt; shx = Math.round((Math.random() - 0.5) * 4 * S.shake * 3); shy = Math.round((Math.random() - 0.5) * 4 * S.shake * 3); }
  OX = Math.round(Wl / 2 - S.cam.x * PPM) + shx; OY = Math.round(Hl / 2 - S.cam.y * PPM) + shy;
  S.ox = OX; S.oy = OY; S.PX = PX; S.ppm = PPM * PX;
  const x0 = -OX / PPM - 3, y0 = -OY / PPM - 2, x1 = (Wl - OX) / PPM + 3, y1 = (Hl - OY) / PPM + 4;
  const inView = (x, y, m) => x > x0 - (m || 0) && x < x1 + (m || 0) && y > y0 - (m || 0) && y < y1 + (m || 0);
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalAlpha = 1; L.globalCompositeOperation = 'source-over';
  L.fillStyle = '#05070a'; L.fillRect(0, 0, Wl, Hl);
  L.drawImage(ground, -OX, -OY, Wl, Hl, 0, 0, Wl, Hl);
  // ground-level marks
  for (const m of S.marks) if (m.b && inView(m.x, m.y)) { const age = (now - m.t) / 1000; if (age > 14) continue; L.globalAlpha = 0.8 * (1 - age / 14); R(wx(m.x) - 1, wy(m.y), 3, 1, '#7a0a12'); R(wx(m.x), wy(m.y) - 1, 1, 1, '#7a0a12'); L.globalAlpha = 1; }
  if (snap.ht && (canSee(v, map.hatch.x, map.hatch.y) || snap.ht === 2)) hatchPiece(map.hatch, snap.ht, now);
  map.pallets.forEach((p, i) => { if (inView(p.x, p.y, 2)) { if (snap.p[i] === 2) palletBroken(p); } });
  // depth-sorted list
  const list = [];
  const push = (key, fn) => list.push([key, fn]);
  for (const r of map.solids) {
    if (!inView(r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) / 2 + 2)) continue;
    if (r.k === 'tree') { push(r.y + r.h, () => tree(wx(r.x + r.w / 2), wy(r.y + r.h))); continue; }
    if (r.k === 'rock') { push(r.y + r.h, () => rock(r)); continue; }
    if (r.k === 'wall' || r.k === 'border') {
      const ny = Math.max(1, Math.ceil(r.h / 1));
      for (let i = 0; i < ny; i++) {
        const a0 = r.y + i * r.h / ny, a1 = r.y + (i + 1) * r.h / ny, last = i === ny - 1;
        if (a1 < y0 - 2 || a0 > y1 + 2) continue;
        push(a1, () => wallStrip(r, a0, a1, last, r.k));
      }
    }
  }
  for (const w of map.windows) if (inView(w.x, w.y, 3)) push(w.y + w.h, () => windowPiece(w));
  map.gens.forEach((g, i) => { if (inView(g.x, g.y, 3)) push(g.y + g.h, () => genPiece(g, snap.g[i], now)); });
  map.hooks.forEach((h, i) => { if (inView(h.x, h.y, 3)) push(h.y, () => snap.hb && snap.hb[i] ? hookBroken(h) : hookPiece(h, now)); });
  (map.chests || []).forEach((c, i) => { if (inView(c.x, c.y, 3)) push(c.y + c.h, () => chestPiece(c, snap.ch ? snap.ch[i] : 0, now)); });
  map.pallets.forEach((p, i) => { if (!inView(p.x, p.y, 3)) return; if (snap.p[i] === 0) push(p.y + p.h, () => palletUp(p)); else if (snap.p[i] === 1) push(p.y + p.h, () => palletDown(p)); });
  map.gates.forEach((g, i) => { if (inView(g.door.x, g.door.y, 5)) gatePieces(g, snap.gt[i], snap.pw, now, push); });
  const actorsDrawn = [];
  for (const a of A) {
    if (a.st === 'dead' || a.st === 'escaped' || a.st === 'carried') continue;
    const p = a.id === S.me && !a.lk ? { x: S.px, y: S.py, d: S.role === 'k' ? S.aim : S.pdir } : interpActor(a.id);
    if (a.id === S.me && S.role === 'k') p.d = S.aim;
    if (!inView(p.x, p.y, 2)) continue;
    let vis = a.id === v.id || canSee(v, p.x, p.y, 0.6), alpha = 1;
    if (a.id === 0 && a.vl === 2 && !isK) { vis = vis && dist(v.x, v.y, p.x, p.y) < 5; alpha = 0.25; }
    if (a.id === 0 && (a.vl === 1 || a.vl === 3)) alpha = 0.6;
    if (a.id === 0 && a.vl === 2 && isK) alpha = 0.5;
    if (a.st === 'hooked' && !isK) vis = true;
    if (!vis) continue;
    actorsDrawn.push([a, p]);
    push(p.y + 0.05, () => a.id === 0 ? killerSprite(a, p, now, alpha) : survivorSprite(a, p, now));
  }
  list.sort((a, b) => a[0] - b[0]);
  for (const it of list) it[1]();
  // your own character stays visible as a faint silhouette when trees or walls cover it
  const mine = actorsDrawn.find(x => x[0].id === v.id);
  if (mine && mine[0].st !== 'hooked') { L.globalAlpha = 0.35; (mine[0].id === 0 ? killerSprite : survivorSprite)(mine[0], mine[1], now, 1); L.globalAlpha = 1; }
  // particles (with a little height)
  for (const q of S.parts) { q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.9; q.vy *= 0.9; q.vz -= 6 * dt; q.z = Math.max(0, q.z + q.vz * dt); }
  S.parts = S.parts.filter(q => q.t < q.life);
  for (const q of S.parts) { L.globalAlpha = 1 - q.t / q.life; R(wx(q.x), wy(q.y) - Math.round(q.z * PPM), 1, 1, q.col); }
  L.globalAlpha = 1;

  // ---- fog of war ----
  drawFog(v, snap, now);
  L.drawImage(fogLo, 0, 0);

  // drifting fog wisps
  for (let i = 0; i < 7; i++) {
    const t = now / 1000, px = ((i * 211 + t * (3 + i % 3)) % (Wl + 240)) - 120, py = ((i * 137 + Math.sin(t / 7 + i) * 30) % (Hl + 120)) - 60, r = 70 + (i % 4) * 25;
    const g = L.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(140,150,180,0.07)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    L.fillStyle = g; L.fillRect(px - r, py - r, 2 * r, 2 * r);
  }
  // ---- light and overlays after the fog ----
  L.globalCompositeOperation = 'lighter';
  for (const a of A) {
    if (!a.id || !a.fo || a.st !== 'free') continue;
    const p = a.id === S.me ? { x: S.px, y: S.py } : interpActor(a.id);
    const ang = a.id === S.me ? S.faim : a.fa;
    if (!(a.id === v.id || canSee(v, p.x, p.y, 4) || canSee(v, p.x + Math.cos(ang) * 3, p.y + Math.sin(ang) * 3, 2))) continue;
    const X = wx(p.x), Y = wy(p.y) - 10, Rr = C.FL_RANGE * PPM;
    const g = L.createRadialGradient(X, Y, 2, X, Y, Rr); g.addColorStop(0, 'rgba(255,245,200,0.55)'); g.addColorStop(1, 'rgba(255,240,190,0)');
    L.fillStyle = g; L.beginPath(); L.moveTo(X, Y); L.arc(X, Y, Rr, ang - C.FL_CONE, ang + C.FL_CONE); L.closePath(); L.fill();
  }
  for (const f of S.flashes) { const life = (f.t - now) / 800; if (life <= 0 || !inView(f.x, f.y, 4)) continue; const X = wx(f.x), Y = wy(f.y), rr = Math.round(C.FC_R * PPM * (1 - life * 0.5)); const g = L.createRadialGradient(X, Y, 0, X, Y, rr); g.addColorStop(0, 'rgba(255,255,255,' + (0.9 * life) + ')'); g.addColorStop(1, 'rgba(255,200,120,0)'); L.fillStyle = g; L.fillRect(X - rr, Y - rr, 2 * rr, 2 * rr); }
  S.flashes = S.flashes.filter(f => f.t > now);
  L.globalCompositeOperation = 'source-over';
  L.globalCompositeOperation = 'lighter';
  const glow = (x, y, r, col) => { const X = wx(x), Y = wy(y), g = L.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); L.fillStyle = g; L.fillRect(X - r, Y - r, 2 * r, 2 * r); };
  map.gens.forEach((g, i) => { if (snap.g[i][1] && inView(g.x, g.y, 6)) { glow(g.x + g.w / 2, g.y + g.h / 2 - 0.8, 70, 'rgba(255,200,90,0.28)'); glow(g.x + g.w - 0.15, g.y - 1.3, 10, 'rgba(255,230,140,0.7)'); } });
  if (snap.pw) map.gates.forEach((g, i) => { if (snap.gt[i][1]) glow(g.esc.x + g.esc.w / 2, g.esc.y + g.esc.h / 2, 60, 'rgba(150,200,255,0.3)'); });
  if (snap.ht === 1 && canSee(v, map.hatch.x, map.hatch.y)) glow(map.hatch.x, map.hatch.y, 30, 'rgba(120,150,255,0.35)');
  for (const [a, p] of actorsDrawn) if (a.id === 0 && !a.vl) {
    glow(p.x + (Math.cos(p.d) > 0 ? 0.05 : -0.05), p.y - 1.75, 5, 'rgba(255,40,40,0.9)');
    if (!isK) { const X = wx(p.x), Y = wy(p.y); const g = L.createRadialGradient(X, Y, 2, X, Y, 70); g.addColorStop(0, 'rgba(255,20,20,0.28)'); g.addColorStop(1, 'rgba(255,20,20,0)'); L.fillStyle = g; L.beginPath(); L.moveTo(X, Y); L.arc(X, Y, 70, (p.d || 0) - 0.4, (p.d || 0) + 0.4); L.closePath(); L.fill(); }
  }
  L.globalCompositeOperation = 'source-over';
  if (isK) {
    for (const m of S.marks) {
      if (m.b) continue; const age = (now - m.t) / 1000; if (age > 9 || !inView(m.x, m.y) || dist(v.x, v.y, m.x, m.y) > 26) continue;
      L.globalAlpha = 0.75 * (1 - age / 9);
      const X = wx(m.x), Y = wy(m.y), sgn = m.a > 0 ? 1 : -1;
      for (let i = 0; i < 5; i++) R(X - 2 + i, Y + sgn * (i - 2), 1, 1, '#ff6a2a');
      for (let i = 0; i < 4; i++) R(X - 1 + i, Y + 2 - sgn * (i - 1), 1, 1, '#ff8a3a');
      L.globalAlpha = 1;
    }
    for (const n of S.noises) {
      const age = (now - n.t) / 1000; if (age > 2.4) continue;
      for (let k = 0; k < 2; k++) { const f = (age * 1.2 + k * 0.5) % 1; L.globalAlpha = 0.95 * (1 - f) * (1 - age / 2.4); pring(wx(n.x), wy(n.y), Math.round(5 + f * 34), '#ffd65a'); }
      L.globalAlpha = 1;
    }
    S.noises = S.noises.filter(n => now - n.t < 2400);
  }
  // auras (seen through walls)
  if (!isK) {
    for (const a of A) if (a.id && a.id !== v.id && (a.st === 'hooked' || a.st === 'dying')) { const p = interpActor(a.id); auraPx(p.x, p.y, a.st === 'hooked' ? '#ff4d4d' : '#ff8a6a', now); }
    if (snap.pw && now - S.powerT < 12000) map.gates.forEach(g => auraPx(g.sw.x + 0.35, g.sw.y + 0.35, '#ffd25a', now));
  } else {
    if (A[0].ca >= 0) map.hooks.forEach(h => auraPx(h.x, h.y - 1, '#ff5a5a', now));
    for (const a of A) if (a.id && a.rv && a.st === 'free') { const p = interpActor(a.id); auraPx(p.x, p.y, '#ffd65a', now); auraPx(p.x, p.y - 0.5, '#ff9a3a', now); }
    if (snap.pw) map.gates.forEach(g => auraPx(g.sw.x + 0.35, g.sw.y + 0.35, '#ffd25a', now));
  }
  // generator progress for survivors close by
  if (!isK) map.gens.forEach((g, i) => {
    const gs = snap.g[i], gx = g.x + g.w / 2, gy = g.y + g.h / 2;
    if (gs[1] || dist(v.x, v.y, gx, gy) > 7) return;
    const X = wx(g.x) - 2, Y = wy(g.y) - 26, w = wx(g.x + g.w) - wx(g.x) + 4;
    R(X - 1, Y - 1, w + 2, 4, '#0b0c10'); R(X, Y, w, 2, '#2a2620'); R(X, Y, Math.round(w * gs[0] / S.R.GEN_CH), 2, gs[2] ? '#e2553a' : '#f0d070');
  });
  // bars over actors
  for (const [a, p] of actorsDrawn) {
    const X = wx(p.x), Y = wy(p.y);
    if (a.id && a.st === 'hooked') { const w = 20, f = 1 - a.hpg; R(X - 5, Y - 46, w + 2, 4, '#0b0c10'); R(X - 4, Y - 45, Math.round(w * f), 2, a.hpg >= 0.5 ? '#ff3b3b' : '#e07a5a'); if (a.cp > 0) { R(X - 5, Y - 50, w + 2, 3, '#0b0c10'); R(X - 4, Y - 49, Math.round(w * a.cp), 1, '#ffffff'); } }
    if (a.id && a.st === 'dying' && a.hl > 0) { R(X - 11, Y + 5, 22, 4, '#0b0c10'); R(X - 10, Y + 6, Math.round(20 * a.hl), 2, '#7fe0a0'); }
    if (a.id === 0 && a.ca >= 0) { const s = A[a.ca]; if (s) { R(X - 11, Y + 5, 22, 4, '#0b0c10'); R(X - 10, Y + 6, Math.round(20 * s.wg), 2, '#ffd36a'); } }
  }
  // ---- to the screen ----
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
  ctx.drawImage(lo, 0, 0, Wl * PX * DPR, Hl * PX * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // name tags (full resolution text)
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.font = '700 12px system-ui,sans-serif';
  for (const [a, p] of actorsDrawn) {
    if (a.id === 0 || a.id === v.id || a.st === 'hooked') continue;
    const sx = (wx(p.x)) * PX, sy = (wy(p.y) - 30) * PX;
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText(S.roster[a.id].name, sx + 1, sy + 1); ctx.fillStyle = S.roster[a.id].color; ctx.fillText(S.roster[a.id].name, sx, sy);
  }
  if (isK) drawNoiseArrows(v, now);
  if (isK && v.a) {
    if (v.a.bl > 0) { ctx.fillStyle = 'rgba(255,252,235,' + Math.min(0.92, 0.35 + v.a.bl / S.R.BLIND_T * 0.6).toFixed(2) + ')'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center'; ctx.fillStyle = '#5a4a2a'; ctx.font = '800 22px system-ui'; ctx.fillText('BLINDED', W / 2, H / 2 - 60); }
    else if (v.a.be > 0) { const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.7); g.addColorStop(0, 'rgba(255,255,230,0)'); g.addColorStop(1, 'rgba(255,255,230,' + (v.a.be * 0.6).toFixed(2) + ')'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  }
  heartbeat(v, A, now);
  drawHUD(v, snap, now);
}
function pring(cx, cy, r, col) { L.fillStyle = col; const n = Math.max(12, r * 4); for (let i = 0; i < n; i++) { const a = i / n * TAU; L.fillRect(cx + Math.round(Math.cos(a) * r), cy + Math.round(Math.sin(a) * r * 0.75), 1, 1); } }
function auraPx(x, y, col, now) {
  const X = wx(x), Y = wy(y) - 10, p = 0.6 + 0.4 * Math.sin(now / 260);
  L.globalAlpha = p; pring(X, Y, 10, col); pring(X, Y, 11, col); L.globalAlpha = 0.18 * p; disc(X, Y, 9, col); L.globalAlpha = 1;
}

function drawFog(v, snap, now) {
  const f = FL;
  f.setTransform(1, 0, 0, 1, 0, 0); f.globalCompositeOperation = 'source-over';
  f.clearRect(0, 0, Wl, Hl);
  f.fillStyle = 'rgba(4,7,22,0.72)'; f.fillRect(0, 0, Wl, Hl);
  f.globalCompositeOperation = 'destination-out';
  f.setTransform(PPM, 0, 0, PPM, OX, OY);
  const isK = v.role === 'k', blinded = isK && v.a && v.a.bl > 0, far = blinded ? 2.5 : isK ? C.VIS_K : C.VIS_S;
  const poly = G.visPoly(S.map, v.x, v.y, v.dir, isK && !blinded ? C.KCONE : 0, far, blinded ? 2.5 : C.K_NEAR);
  const g = f.createRadialGradient(v.x, v.y, 0, v.x, v.y, far);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(isK ? 0.5 : 0.6, 'rgba(0,0,0,0.95)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  f.fillStyle = g; f.beginPath(); poly.forEach((p, i) => i ? f.lineTo(p[1], p[2]) : f.moveTo(p[1], p[2])); f.closePath(); f.fill();
  // walls stand up out of the visible ground: reveal their raised part too
  f.fillStyle = 'rgba(0,0,0,0.75)';
  for (const r of S.map.solids) {
    if (r.k !== 'wall' && r.k !== 'rock' && r.k !== 'tree') continue;
    const d = G.distRect(v.x, v.y, r); if (d > far) continue;
    const cx = clamp(v.x, r.x, r.x + r.w), cy = clamp(v.y, r.y, r.y + r.h);
    if (!G.los(S.map, v.x, v.y, cx + (v.x - cx) * 0.02, cy + (v.y - cy) * 0.02)) continue;
    const k = 1 - d / far;
    f.globalAlpha = Math.min(1, k * 1.3);
    if (r.k === 'tree') { f.beginPath(); f.arc(r.x + r.w / 2, r.y + r.h - 1.6, 1.1, 0, TAU); f.fill(); }
    else f.fillRect(r.x, r.y - WALLH / PPM, r.w, r.h + WALLH / PPM);
  }
  f.globalAlpha = 1;
  const g2 = f.createRadialGradient(v.x, v.y - 0.6, 0, v.x, v.y - 0.6, 2.4); g2.addColorStop(0, 'rgba(0,0,0,0.9)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
  f.fillStyle = g2; f.beginPath(); f.arc(v.x, v.y - 0.6, 2.4, 0, TAU); f.fill();
  const light = (x, y, r, a) => { const lg = f.createRadialGradient(x, y, 0, x, y, r); lg.addColorStop(0, 'rgba(0,0,0,' + a + ')'); lg.addColorStop(1, 'rgba(0,0,0,0)'); f.fillStyle = lg; f.beginPath(); f.arc(x, y, r, 0, TAU); f.fill(); };
  S.map.gens.forEach((gg, i) => { if (snap.g[i][1]) light(gg.x + gg.w / 2, gg.y + gg.h / 2, 5.5, 0.75); });
  if (snap.pw) S.map.gates.forEach((gg, i) => { light(gg.sw.x + 0.35, gg.sw.y, 3, 0.6); if (snap.gt[i][1]) light(gg.esc.x + gg.esc.w / 2, gg.esc.y + gg.esc.h / 2, 5, 0.8); });
  if (snap.ht === 1 && dist(v.x, v.y, S.map.hatch.x, S.map.hatch.y) < 16) light(S.map.hatch.x, S.map.hatch.y, 2.5, 0.6);
  // flashlight beams light up the fog in front of them
  for (const a of snap.a) {
    if (!a.id || !a.fo || a.st !== 'free') continue;
    const p = a.id === S.me ? { x: S.px, y: S.py } : interpActor(a.id), ang = a.id === S.me ? S.faim : a.fa;
    if (a.id !== v.id && dist(v.x, v.y, p.x, p.y) > far + C.FL_RANGE) continue;
    const bg = f.createRadialGradient(p.x, p.y, 0, p.x, p.y, C.FL_RANGE); bg.addColorStop(0, 'rgba(0,0,0,0.9)'); bg.addColorStop(1, 'rgba(0,0,0,0)');
    f.fillStyle = bg; f.beginPath(); f.moveTo(p.x, p.y); f.arc(p.x, p.y, C.FL_RANGE, ang - C.FL_CONE, ang + C.FL_CONE); f.closePath(); f.fill();
  }
  f.globalCompositeOperation = 'source-over'; f.setTransform(1, 0, 0, 1, 0, 0);
}

function heartbeat(v, A, now) {
  if (v.role !== 's' || !v.a || v.a.st === 'dead' || v.a.st === 'escaped') return;
  const k = A[0]; if (!k || k.vl === 2) return;
  const kp = interpActor(0);
  const d = dist(v.x, v.y, kp.x, kp.y);
  if (d > C.TR) return;
  const I = 1 - d / C.TR;
  if (now > S.beatNext) { if (!v.spectating) Snd.heartbeat(0.25 + 0.7 * I); S.beatNext = now + (1150 - 720 * I); S.beatPulse = now; }
  const pulse = Math.max(0, 1 - (now - S.beatPulse) / 350);
  const a = (0.12 + 0.3 * pulse) * I;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
  g.addColorStop(0, 'rgba(120,0,0,0)'); g.addColorStop(1, 'rgba(150,0,10,' + a + ')');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
function drawNoiseArrows(v, now) {
  for (const n of S.noises) {
    const sx = wx(n.x) * PX, sy = wy(n.y) * PX;
    if (sx > 20 && sx < W - 20 && sy > 20 && sy < H - 20) continue;
    const a = Math.atan2(sy - H / 2, sx - W / 2);
    const ex = clamp(sx, 30, W - 30), ey = clamp(sy, 30, H - 30);
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(a); ctx.fillStyle = 'rgba(255,214,90,' + (1 - (now - n.t) / 2400) + ')';
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.restore();
  }
}

// ---------------- HUD ----------------
function txt(s, x, y, size, col, align, weight) {
  ctx.font = (weight || 600) + ' ' + size + 'px system-ui,-apple-system,Segoe UI,sans-serif';
  ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillText(s, x + 1, y + 1.5);
  ctx.fillStyle = col || '#eee'; ctx.fillText(s, x, y);
}
function panel(x, y, w, h) { ctx.fillStyle = 'rgba(8,10,16,0.72)'; ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 8) : ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke(); }
function hbar(x, y, w, h, f, col) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x, y, w, h); ctx.fillStyle = col; ctx.fillRect(x, y, w * clamp(f, 0, 1), h); ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }
function drawHUD(v, snap, now) {
  const A = snap.a, sc = Math.min(1.15, Math.max(0.8, H / 900));
  // generators
  panel(14, 14, 230 * sc, 62 * sc);
  const left = Math.max(0, S.R.GENS_NEED - snap.gd);
  txt(snap.pw ? 'EXIT GATES POWERED' : 'GENERATORS', 26, 30 * sc, 12 * sc, snap.pw ? '#ffd25a' : '#a9a5ad', 'left', 700);
  for (let i = 0; i < S.R.GENS_NEED; i++) {
    const done = i < snap.gd, x = 26 + i * 34 * sc, y = 44 * sc;
    ctx.fillStyle = done ? '#ffd76a' : 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, 26 * sc, 18 * sc);
    ctx.fillStyle = done ? '#7a5a10' : 'rgba(0,0,0,0.4)'; ctx.fillRect(x + 4 * sc, y + 4 * sc, 18 * sc, 4 * sc);
  }
  txt(snap.pw ? 'Open a gate!' : left + ' left', 26 + 5 * 34 * sc + 4, 53 * sc, 13 * sc, '#ddd');
  // endgame collapse
  if (snap.eg >= 0) {
    const w = Math.min(420, W * 0.4), x = W / 2 - w / 2;
    panel(x - 10, 12, w + 20, 44);
    txt('THE FOG CLOSES IN  ' + Math.floor(snap.eg / 60) + ':' + String(Math.floor(snap.eg % 60)).padStart(2, '0'), W / 2, 26, 13, '#ff9a8a', 'center', 800);
    hbar(x, 38, w, 8, snap.eg / S.R.EGC_T, '#b0202a');
  }
  if (snap.ht === 1 && v.role === 's') txt('The hatch is open. Find it.', W / 2, snap.eg >= 0 ? 72 : 30, 14, '#b9cbff', 'center', 700);
  // survivor list
  const rows = A.filter(a => a.id > 0);
  const rh = 40 * sc, px = 14, py = H - 14 - rows.length * rh - 8;
  panel(px, py, 250 * sc, rows.length * rh + 8);
  rows.forEach((a, i) => {
    const y = py + 4 + i * rh + rh / 2, r = S.roster[a.id];
    ctx.fillStyle = r.color; ctx.beginPath(); ctx.arc(px + 18, y, 8 * sc, 0, TAU); ctx.fill();
    if (a.id === S.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    txt(r.name + (r.bot ? ' ·bot' : ''), px + 34, y - 7 * sc, 13 * sc, a.st === 'dead' ? '#777' : '#eee');
    let st = '', col = '#9fd9b0';
    if (a.st === 'free') { st = a.hp === 2 ? 'Healthy' : 'Injured'; col = a.hp === 2 ? '#9fd9b0' : '#f0a860'; }
    else if (a.st === 'dying') { st = 'Down · bleeds out ' + a.bl + 's'; col = '#ff7070'; }
    else if (a.st === 'carried') { st = 'Carried'; col = '#ff7070'; }
    else if (a.st === 'hooked') { st = a.hpg >= 0.5 ? 'Hooked · struggling' : 'Hooked'; col = '#ff4d4d'; }
    else if (a.st === 'dead') { st = 'Dead'; col = '#888'; }
    else if (a.st === 'escaped') { st = 'Escaped'; col = '#7fe0ff'; }
    txt(st, px + 34, y + 9 * sc, 11 * sc, col, 'left', 500);
    for (let k = 0; k < 2; k++) { ctx.fillStyle = a.hk > k ? '#d23b3b' : 'rgba(255,255,255,0.15)'; ctx.fillRect(px + 200 * sc + k * 14 * sc, y - 6 * sc, 10 * sc, 12 * sc); }
    if (a.st === 'hooked') { hbar(px + 34, y + 16 * sc, 150 * sc, 3, 1 - a.hpg, '#ff4d4d'); if (a.cp > 0) hbar(px + 34, y + 20 * sc, 150 * sc, 2, a.cp, '#ffffff'); }
    const ic = { kit: '+', fl: '☀', tb: '⚒', fc: '✸' }[a.it];
    if (ic && a.ic > 0 && a.st !== 'dead' && a.st !== 'escaped') txt(ic, px + 186 * sc, y, 13 * sc, '#e7c36a', 'center', 800);
    if (a.en) txt('E', px + 172 * sc, y, 11 * sc, '#7fe0ff', 'center', 800);
  });
  // feed
  const fd = S.feed.filter(f => now - f.t < 7000);
  fd.forEach((f, i) => { const a = clamp((7000 - (now - f.t)) / 800, 0, 1); ctx.globalAlpha = a; txt(f.text, W - 18, 26 + i * 22, 14, '#e6dccb', 'right', 600); ctx.globalAlpha = 1; });
  // spectate
  if (v.spectating || S.me < 0) txt('Watching ' + S.roster[v.id].name + '  ·  Tab to switch', W / 2, H - 30, 15, '#cfc8ff', 'center', 700);
  if (S.me >= 0 && !v.spectating) drawPrompts(v, snap, now);
  drawSkill(now);
  if (S.over) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, H); txt('THE TRIAL IS OVER', W / 2, H / 2, 38, '#efe6d4', 'center', 800); }
}
function nearOf(list, x, y, fn) { let b = null, bd = 1e9; for (const o of list) { const d = fn(o); if (d < bd) { bd = d; b = o; } } return [b, bd]; }
function drawPrompts(v, snap, now) {
  const me = snap.a[S.me], map = S.map;
  let label = '', prog = -1, col = '#f0d070', hint = '';
  const cx = W / 2, by = H - 120;
  if (S.role === 's') {
    if (me.st === 'carried') { label = 'WIGGLE!  Press A and D, one after the other'; prog = me.wg; col = '#ffd36a'; if (me.cs) hint = '[Space] BREAK FREE! (you were just rescued)'; }
    else if (me.st === 'hooked') { label = me.hpg >= 0.5 ? 'Struggling on the hook — hold on' : 'On the hook — wait for a rescue'; prog = 1 - me.hpg; col = '#ff4d4d'; if (me.cp >= 1) hint = '[Space] ESCAPE THE HOOK — the killer is camping'; else if (me.hk === 1 && me.hpg < 0.5 && me.tr < 3) hint = '[Space] Try to escape (' + (3 - me.tr) + ' left, 4% chance)'; if (me.cp > 0 && me.cp < 1) hint += '   Anti-camp ' + Math.round(me.cp * 100) + '%'; }
    else if (me.st === 'dying') { label = 'You are down. Crawl to safety. Bleeds out in ' + me.bl + 's'; prog = me.hl; col = '#7fe0a0'; }
    else if (me.ac) {
      const names = { repair: 'Repairing', heal: 'Healing', gate: 'Opening gate', unhook: 'Rescuing', vault: 'Vaulting', pdrop: 'Dropping pallet', hatch: 'Jumping in', chest: 'Searching the chest', selfheal: 'Healing yourself', sabotage: 'Sabotaging the hook' };
      label = names[me.ac] || '';
      if (me.ac === 'repair') prog = snap.g[me.at][0] / S.R.GEN_CH; else if (me.ac === 'selfheal') prog = me.hl; else if (me.ac === 'chest') prog = Math.abs(snap.ch[me.at] || 0); else if (me.ac === 'heal') prog = snap.a[me.at].hl; else if (me.ac === 'gate') prog = snap.gt[me.at][0]; else prog = me.ap;
    } else {
      const P = [];
      const x = S.px, y = S.py;
      for (const a of snap.a) {
        if (a.id === 0 || a.id === S.me) continue; const d = dist(x, y, a.x, a.y);
        if (a.st === 'hooked' && d < 1.7) P.push('[E] Rescue ' + S.roster[a.id].name);
        else if (a.st === 'dying' && d < 1.5) P.push('[E] Heal ' + S.roster[a.id].name);
        else if (a.st === 'free' && a.hp === 1 && d < 1.5) P.push('[E] Heal ' + S.roster[a.id].name);
      }
      if (snap.pw) map.gates.forEach((g, i) => { if (!snap.gt[i][1] && G.distRect(x, y, g.sw) < 1.1) P.push('[E] Open the exit gate'); });
      if (snap.ht === 1 && dist(x, y, map.hatch.x, map.hatch.y) < 1.3) P.push('[E] Jump into the hatch');
      if (snap.eg < 0) map.gens.forEach((g, i) => { if (!snap.g[i][1] && G.distRect(x, y, g) < C.R + 0.65) P.push('[E] Repair generator'); });
      for (const w of map.windows) if (G.vaultTarget(S.view, { x, y, r: C.R }, w)) { P.push('[Space] Vault'); break; }
      map.pallets.forEach((p, i) => { if (snap.p[i] === 0 && G.distRect(x, y, p) <= C.R + 0.55) P.push('[Space] Drop pallet'); else if (snap.p[i] === 1 && G.vaultTarget(S.view, { x, y, r: C.R }, p)) P.push('[Space] Vault pallet'); });
      (map.chests || []).forEach((c, i) => { if (snap.ch[i] !== 1 && G.distRect(x, y, c) <= C.R + 0.6) P.push('[E] Open chest'); });
      if (me.it === 'tb' && me.ic > 0) map.hooks.forEach((h, i) => { if (!snap.hb[i] && dist(x, y, h.x, h.y) <= 1.7 && !snap.a.some(a => a.st === 'hooked' && dist(a.x, a.y, h.x, h.y) < 0.3)) P.push('[F] Sabotage hook'); });
      if (me.it === 'kit' && me.ic > 0 && me.hp === 1) P.push('[F] Heal yourself');
      label = P.slice(0, 2).join('    ');
      col = '#ffffff';
    }
    // item slot
    if (S.R.ITEMS) {
      const iw = 230, ix = W - iw - 16, iy = H - 98;
      panel(ix, iy, iw, 40);
      const names = { kit: 'Med-kit', fl: 'Flashlight', tb: 'Toolbox', fc: 'Firecracker' };
      const use = { kit: 'hold to heal', fl: 'hold, aim with mouse', tb: 'faster repair', fc: 'press to throw' };
      if (me.it && me.ic > 0) {
        const glow = S.itemFx && now - S.itemFx < 1500;
        txt('[F] ' + names[me.it], ix + 10, iy + 13, 13, glow ? '#fff6b0' : '#e7c36a', 'left', 800);
        txt(use[me.it], ix + iw - 10, iy + 13, 10, '#999', 'right', 500);
        hbar(ix + 10, iy + 25, iw - 20, 6, me.ic, me.fo ? '#fff6b0' : '#e7c36a');
      } else txt('No item · open a chest', ix + iw / 2, iy + 20, 12, '#888', 'center', 600);
    }
    // dash
    const exw = 230, exx = W - exw - 16, exy = H - 52;
    panel(exx, exy, exw, 38);
    if (me.bu) txt('DASH!', exx + exw / 2, exy + 19, 14, '#7fe0ff', 'center', 800);
    else if (me.ex > 0) txt('[Q] Dash · tired ' + me.ex + 's', exx + exw / 2, exy + 19, 13, '#999', 'center', 600);
    else txt('[Q] Dash ready', exx + exw / 2, exy + 19, 13, '#7fe0ff', 'center', 700);
  } else {
    const x = S.px, y = S.py, P = [];
    if (me.ac && me.ac !== 'lunge') {
      const names = { pickup: 'Picking up', hook: 'Hooking', drop: 'Dropping', break: 'Breaking pallet', kick: 'Damaging generator', vault: 'Vaulting', stun: 'STUNNED', closehatch: 'Closing the hatch' };
      label = names[me.ac] || ''; prog = me.ap; col = me.ac === 'stun' ? '#ffe9a0' : '#d33b3b';
    } else {
      if (me.ca >= 0) {
        const nh = nearOf(map.hooks.filter(h => !snap.a.some(a => a.st === 'hooked' && dist(a.x, a.y, h.x, h.y) < 0.3)), x, y, h => dist(x, y, h.x, h.y));
        P.push(nh[1] < 1.9 ? '[Space] Hook' : '[Space] Drop');
      } else {
        for (const a of snap.a) if (a.id && a.st === 'dying' && dist(x, y, a.x, a.y) < 1.7) { P.push('[Space] Pick up ' + S.roster[a.id].name); break; }
        map.pallets.forEach((p, i) => { if (snap.p[i] === 1 && G.distRect(x, y, p) <= C.KR + 0.55) P.push('[Space] Break pallet'); });
        for (const w of map.windows) if (G.vaultTarget(S.view, { x, y, r: C.KR }, w)) { P.push('[Space] Vault'); break; }
        map.gens.forEach((g, i) => { const gs = snap.g[i]; if (!gs[1] && gs[0] > 0 && !gs[2] && !gs[3] && G.distRect(x, y, g) <= C.KR + 0.6) P.push('[Space] Damage generator'); });
        if (snap.ht === 1 && dist(x, y, map.hatch.x, map.hatch.y) < 1.6) P.push('[Space] Close the hatch');
      }
      label = P.slice(0, 2).join('    '); col = '#fff';
    }
    const exw = 210, exx = W - exw - 16, exy = H - 52;
    panel(exx, exy, exw, 38);
    const vtxt = me.vl === 2 ? 'VEILED · click to strike out' : me.vl === 1 ? 'Veiling…' : me.vl === 3 ? 'Leaving the veil…' : (me.ca >= 0 ? 'Veil (not while carrying)' : '[Right mouse] Veil');
    txt(vtxt, exx + exw / 2, exy + 19, 13, me.vl ? '#b9a8ff' : '#ccc', 'center', 700);
    if (me.cd > 0) txt(me.cd > 1.6 ? 'Wiping the blade…' : 'Recovering…', W / 2, H - 70, 13, '#aaa', 'center', 600);
    if (me.bt > 0) { panel(exx, exy - 46, exw, 38); txt('BLOODLUST ' + ['', 'I', 'II', 'III'][me.bt] + '  +' + (me.bt * 0.2).toFixed(1) + ' m/s', exx + exw / 2, exy - 27, 13, '#ff5a5a', 'center', 800); }
  }
  if (label) txt(label, cx, by, 18, col, 'center', 700);
  if (prog >= 0) hbar(cx - 160, by + 16, 320, 10, prog, col);
  if (hint) txt(hint, cx, by + 44, 14, '#ffd36a', 'center', 600);
  if (now - S.t0 < 14000) {
    const tips = S.role === 'k' ? 'Mouse: aim · Left click: attack · Space/E: actions · Right click: Veil · Esc: menu' : 'WASD: move · Shift: ' + (settings.autorun ? 'walk' : 'run') + ' · E/hold mouse: repair, heal, rescue · Space: vault/pallet/skill check · Q: dash · Esc: menu';
    ctx.globalAlpha = clamp((14000 - (now - S.t0)) / 1500, 0, 1); txt(tips, W / 2, H - 22, 13, '#bbb', 'center', 500); ctx.globalAlpha = 1;
  }
}
function drawSkill(now) {
  const sc = S.sc, cx = W / 2, cy = H / 2 + Math.min(140, H * 0.16), R = 46;
  if (sc && !sc.done) {
    if (now < sc.start) { txt('!', cx, cy, 34, '#fff', 'center', 800); }
    else {
      const f = clamp((now - sc.start) / sc.dur, 0, 1), a0 = -PI / 2;
      ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.beginPath(); ctx.arc(cx, cy, R, a0 + sc.z * TAU, a0 + (sc.z + sc.w) * TAU); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(cx, cy, R, a0 + sc.z * TAU, a0 + (sc.z + sc.gw) * TAU); ctx.stroke();
      const na = a0 + f * TAU; ctx.strokeStyle = '#e0303a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx + Math.cos(na) * (R - 14), cy + Math.sin(na) * (R - 14)); ctx.lineTo(cx + Math.cos(na) * (R + 10), cy + Math.sin(na) * (R + 10)); ctx.stroke();
      txt('SPACE', cx, cy, 13, '#fff', 'center', 800);
    }
  }
  if (S.scFx && now - S.scFx.t < 900) {
    const r = S.scFx.r; ctx.globalAlpha = 1 - (now - S.scFx.t) / 900;
    txt(r === 2 ? 'GREAT' : r === 1 ? 'GOOD' : 'MISSED — YOU ARE REVEALED', cx, cy - R - 22, 20, r === 2 ? '#fff6b0' : r === 1 ? '#ddd' : '#ff5a5a', 'center', 800); ctx.globalAlpha = 1;
  }
}

// ---------------- pause / end ----------------
function togglePause() {
  if (!S) return;
  if (!$('end').classList.contains('hidden')) return;
  if ($('pause').classList.contains('hidden') && $('help').classList.contains('hidden')) { show('pause'); $('pauseNote').textContent = S.mode === 'offline' ? 'The match keeps running in the background.' : 'The match keeps running. Your friends are still playing.'; }
  else hideAll();
}
$('resume').onclick = () => hideAll();
$('mute').onclick = () => { Snd.mute(!settings.muted); $('mute').textContent = 'Sound: ' + (settings.muted ? 'off' : 'on'); };
$('quit').onclick = () => {
  const online = S && S.mode === 'online';
  endMatch();
  if (online) { Net.send({ t: 'leave' }); Net.lobby = null; try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } }
  show('menu');
};
function showEnd() {
  if (!S || !S.result) return;
  const r = S.result, me = S.me;
  const rows = $('endRows'); rows.innerHTML = '';
  const label = { escaped: 'Escaped', sacrificed: 'Sacrificed', 'bled out': 'Bled out' };
  for (const s of r.surv) {
    const tr = document.createElement('tr');
    const cls = s.res === 'escaped' ? 'res-escaped' : 'res-dead';
    const cells = [s.name + (s.id === me ? ' (you)' : '') + (s.bot ? ' · bot' : ''), label[s.res] || s.res, Math.round(s.st.gens / (r.gch || S.R.GEN_CH) * 100) + '%', s.st.heals, s.st.unhooks];
    cells.forEach((c, i) => { const td = document.createElement('td'); td.textContent = c; if (i === 1) td.className = cls; tr.appendChild(td); });
    rows.appendChild(tr);
  }
  const k = r.killer.st;
  $('endKiller').textContent = r.killer.name + (me === 0 ? ' (you)' : '') + (r.killer.bot ? ' · bot' : '') + ': ' + k.hits + ' hits, ' + k.downs + ' downs, ' + k.hooks + ' hooks, ' + k.breaks + ' pallets broken. Match time ' + Math.floor(r.time / 60) + ':' + String(r.time % 60).padStart(2, '0') + '.';
  let title, sub;
  if (me === 0) { title = r.kills + ' / 4 KILLS'; sub = r.kills === 4 ? 'A perfect hunt.' : r.kills === 3 ? 'One got away.' : r.kills === 2 ? 'A split night.' : r.kills === 1 ? 'They mostly escaped.' : 'Everyone escaped.'; }
  else if (me > 0) { const mine = r.surv.find(s => s.id === me); title = mine.res === 'escaped' ? 'YOU ESCAPED' : 'YOU DIED'; sub = (4 - r.kills) + ' of 4 survivors escaped.'; }
  else { title = 'MATCH OVER'; sub = (4 - r.kills) + ' of 4 survivors escaped.'; }
  $('endTitle').textContent = title; $('endTitle').style.color = /ESCAPED/.test(title) || (me === 0 && r.kills >= 3) ? '#7fe0a0' : '#ff6a6a';
  $('endSub').textContent = sub;
  $('endAgain').textContent = S.mode === 'online' ? 'Back to lobby' : 'Play again';
  show('end');
}
$('endAgain').onclick = () => {
  if (!S) { show('menu'); return; }
  if (S.mode === 'online') { endMatch(); if (Net.lobby) { renderLobby(); show('lobby'); } Net.send({ t: 'back' }); }
  else { const role = S.role; endMatch(); startOffline(role === 'k' ? 'k' : 's'); }
};
$('endMenu').onclick = () => {
  const online = S && S.mode === 'online'; endMatch();
  if (online) { Net.send({ t: 'leave' }); Net.lobby = null; try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } }
  show('menu');
};

window.__fog = { get S() { return S; }, get OFF() { return OFF; }, Net, startOffline };
})();
