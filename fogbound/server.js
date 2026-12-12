// FOGBOUND game server: serves the static files and runs online rooms over WebSocket.
// Usage: node server.js   (PORT env, default 8080). Works at / or behind a path prefix such as /fogbound.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');
const G = require('./sim.js');

const PORT = +process.env.PORT || 8080;
const ROOT = __dirname;
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/game.js': ['game.js', 'text/javascript; charset=utf-8'], '/sim.js': ['sim.js', 'text/javascript; charset=utf-8'], '/client.js': ['client.js', 'text/javascript; charset=utf-8'], '/art.js': ['art.js', 'text/javascript; charset=utf-8'] };
const cache = {};
function loadFile(f) {
  if (!cache[f]) { const raw = fs.readFileSync(path.join(ROOT, f)); cache[f] = { raw, gz: zlib.gzipSync(raw, { level: 9 }) }; }
  return cache[f];
}
const stripPrefix = u => u.replace(/^\/fogbound(?=\/|$)/, '') || '/';

const server = http.createServer((req, res) => {
  const url = stripPrefix(decodeURIComponent(req.url.split('?')[0]));
  if (url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: clients.size })); return; }
  const f = FILES[url];
  if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
  const file = loadFile(f[0]);
  const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const headers = { 'content-type': f[1], 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
  if (gz) headers['content-encoding'] = 'gzip';
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : gz ? file.gz : file.raw);
});

const wss = new WebSocketServer({ server, maxPayload: 8 * 1024 });
const rooms = new Map();   // code -> room
const clients = new Map(); // ws -> player
let nextPid = 1;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (let n = 0; n < 1000; n++) { let c = ''; for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; if (!rooms.has(c)) return c; }
  return null;
}
const clean = s => String(s || '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16) || 'Player';
function send(p, o) { if (p.ws.readyState === 1) p.ws.send(typeof o === 'string' ? o : JSON.stringify(o)); }
function lobbyMsg(room) {
  return { t: 'lobby', code: room.code, host: room.host, diff: room.diff, rules: room.rules, phase: room.phase, players: room.players.map(p => ({ pid: p.pid, name: p.name, slot: p.slot })) };
}
function broadcastLobby(room) { const m = JSON.stringify(lobbyMsg(room)); room.players.forEach(p => send(p, m)); }
function freeSlot(room) {
  const taken = new Set(room.players.map(p => p.slot));
  for (const s of [1, 2, 3, 4, 0]) if (!taken.has(s)) return s;
  return -1;
}
function leaveRoom(p) {
  const room = p.room; if (!room) return;
  room.players = room.players.filter(x => x !== p);
  p.room = null; p.slot = -1;
  if (room.game && p.actor != null && p.actor >= 0) {
    const a = room.game.actors[p.actor];
    if (a && !a.bot) { a.bot = true; a.ai = { mem: {}, kSeen: -99, kx: 0, ky: 0 }; a.inp.act = false; room.game.msg(a.name + ' left. A bot takes over.'); }
  }
  p.actor = null;
  if (!room.players.length) { rooms.delete(room.code); return; }
  if (room.host === p.pid) room.host = room.players[0].pid;
  broadcastLobby(room);
}
function startMatch(room) {
  const roster = room.players.filter(p => p.slot >= 0).map(p => ({ slot: p.slot, name: p.name, bot: false, pid: p.pid }));
  const seed = (Math.random() * 2 ** 31) >>> 0;
  let game;
  try { game = new G.Game({ seed, diff: room.diff, roster, rules: room.rules }); } catch (e) { console.error('game create failed', e); return; }
  room.game = game; room.phase = 'play'; room.tick = 0; room.evBuf = [];
  const mapData = G.serializeMap(game.map);
  const rosterOut = game.actors.map(a => ({ id: a.id, name: a.name, bot: a.bot, color: a.color, role: a.role }));
  for (const p of room.players) {
    p.actor = p.slot >= 0 ? p.slot : -1;
    send(p, { t: 'start', map: mapData, roster: rosterOut, you: p.actor, diff: room.diff, rules: room.rules });
  }
  broadcastLobby(room);
  console.log(new Date().toISOString(), 'match start', room.code, 'humans', roster.length, 'diff', room.diff);
}

wss.on('connection', (ws, req) => {
  const p = { pid: nextPid++, ws, name: 'Player', room: null, slot: -1, actor: null, msgs: 0, win: Date.now() };
  clients.set(ws, p);
  send(p, { t: 'hello', pid: p.pid });
  ws.on('message', data => {
    const now = Date.now();
    if (now - p.win > 1000) { p.win = now; p.msgs = 0; }
    if (++p.msgs > 120) return; // simple flood guard
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    const room = p.room;
    switch (m.t) {
      case 'create': {
        if (room) leaveRoom(p);
        if (rooms.size >= 300) { send(p, { t: 'err', msg: 'The server is full. Try again later.' }); return; }
        const code = newCode(); if (!code) return;
        const r = { code, host: p.pid, players: [], phase: 'lobby', diff: G.DIFF[m.diff] ? m.diff : 'normal', rules: G.cleanRules(m.rules), game: null };
        rooms.set(code, r);
        p.name = clean(m.name); p.room = r; p.slot = 1; r.players.push(p);
        broadcastLobby(r);
        break;
      }
      case 'join': {
        const code = String(m.code || '').toUpperCase().trim();
        const r = rooms.get(code);
        if (!r) { send(p, { t: 'err', msg: 'Room ' + code + ' was not found. Check the code.' }); return; }
        if (r.players.length >= 12) { send(p, { t: 'err', msg: 'That room is full.' }); return; }
        if (room && room !== r) leaveRoom(p);
        if (p.room === r) { broadcastLobby(r); return; }
        p.name = clean(m.name); p.room = r; p.slot = r.phase === 'lobby' ? freeSlot(r) : -1; r.players.push(p);
        broadcastLobby(r);
        if (r.phase === 'play' && r.game) {
          // join a running match as a watcher
          p.actor = -1;
          send(p, { t: 'start', map: G.serializeMap(r.game.map), roster: r.game.actors.map(a => ({ id: a.id, name: a.name, bot: a.bot, color: a.color, role: a.role })), you: -1, diff: r.diff, rules: r.rules });
        }
        break;
      }
      case 'slot': {
        if (!room || room.phase !== 'lobby') return;
        const s = m.slot | 0; if (s < 0 || s > 4) return;
        if (room.players.some(x => x !== p && x.slot === s)) return;
        p.slot = p.slot === s ? -1 : s;
        broadcastLobby(room);
        break;
      }
      case 'diff': if (room && room.host === p.pid && G.DIFF[m.diff]) { room.diff = m.diff; broadcastLobby(room); } break;
      case 'rules': if (room && room.host === p.pid && room.phase === 'lobby') { room.rules = G.cleanRules(m.rules); broadcastLobby(room); } break;
      case 'start': if (room && room.host === p.pid && room.phase === 'lobby') startMatch(room); break;
      case 'back': {
        if (!room) return;
        if (room.phase === 'end') { room.phase = 'lobby'; room.game = null; room.players.forEach(x => { x.actor = null; }); }
        if (room.phase === 'lobby') broadcastLobby(room);
        break;
      }
      case 'leave': leaveRoom(p); break;
      case 'i': if (room && room.game && p.actor >= 0) room.game.setInput(p.actor, m); break;
      case 'sc': if (room && room.game && p.actor >= 0) room.game.skillResult(p.actor, m.n | 0, m.r | 0); break;
    }
  });
  ws.on('close', () => { leaveRoom(p); clients.delete(ws); });
  ws.on('error', () => {});
});

// game loop: 30 ticks per second, state sent 15 times per second
const DT = 1 / 30;
setInterval(() => {
  for (const room of rooms.values()) {
    const g = room.game; if (!g || room.phase !== 'play') continue;
    try { g.tick(DT); } catch (e) { console.error('tick error', room.code, e); room.phase = 'end'; continue; }
    room.tick++;
    const ev = g.takeEvents(); if (ev.length) room.evBuf.push(...ev);
    if (room.tick % 2 === 0 || g.over) {
      const msg = JSON.stringify({ t: 's', s: g.snapshot(), e: room.evBuf });
      room.evBuf = [];
      room.players.forEach(p => { if (p.actor != null) send(p, msg); });
    }
    if (g.over) { room.phase = 'end'; console.log(new Date().toISOString(), 'match end', room.code, 'kills', g.result.kills, 'time', g.result.time); }
  }
}, 1000 * DT);

server.listen(PORT, () => console.log('FOGBOUND server on port ' + PORT));
