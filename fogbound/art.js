/* FOGBOUND - pixel art: all sprites are drawn in code (original designs). */
(function () {
'use strict';
const Art = {};
function pix(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const r = (x, y, ww, hh, col) => { g.fillStyle = col; g.fillRect(x, y, ww, hh); };
  draw(r, g);
  outline(c, '#0b090e');
  return c;
}
function outline(c, col) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  const d = g.getImageData(0, 0, w, h), a = d.data;
  const solid = i => a[i * 4 + 3] > 40, out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (solid(i)) continue;
    if ((x > 0 && solid(i - 1)) || (x < w - 1 && solid(i + 1)) || (y > 0 && solid(i - w)) || (y < h - 1 && solid(i + w))) out.push(i);
  }
  const rgb = [parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)];
  for (const i of out) { a[i * 4] = rgb[0]; a[i * 4 + 1] = rgb[1]; a[i * 4 + 2] = rgb[2]; a[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0);
}
Art.mirror = function (c) {
  const m = document.createElement('canvas'); m.width = c.width; m.height = c.height;
  const g = m.getContext('2d'); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(c, 0, 0); return m;
};

// four original survivors
Art.SURV = [
  { skin: '#f1c7a0', skinS: '#d9a47d', hair: '#7a4226', hairS: '#5a2e1a', style: 'pony', top: '#e0a458', topS: '#b97a35', pants: '#34405c', pantsS: '#262f45', shoe: '#2a2224', zip: true },
  { skin: '#b47b55', skinS: '#93603f', hair: '#26232b', hairS: '#121016', style: 'spiky', top: '#6cc4a1', topS: '#4a9a7c', pants: '#4a3f36', pantsS: '#382f28', shoe: '#1e1a1a', hood: true },
  { skin: '#f5d6b8', skinS: '#ddb592', hair: '#2f2b3c', hairS: '#1b1924', style: 'bob', top: '#8fa8ff', topS: '#6a80d6', pants: '#2e2e3a', pantsS: '#22222b', shoe: '#3a2a2a', acc: '#e04a5a' },
  { skin: '#e9ba94', skinS: '#cc9a72', hair: '#d4ac52', hairS: '#a8843a', style: 'cap', cap: '#3a5a8a', capS: '#2a4268', top: '#e07aa8', topS: '#b85a86', pants: '#3a3a40', pantsS: '#2a2a30', shoe: '#262020' },
];
const EYE = '#1c1418', MOUTH = '#9c4c46', BLUSH = '#e8908a';

function survFrame(sp, dir, f, pose) {
  return pix(18, 27, r => {
    const s = pose === 'walk' ? [0, 1, 0, -1][f] : 0;
    const hang = pose === 'hang';
    if (dir !== 2) {
      const lY = s > 0 ? -1 : 0, rY = s < 0 ? -1 : 0;
      r(6, 19 + lY, 3, 4, sp.pants); r(9, 19 + rY, 3, 4, sp.pantsS);
      r(6, 23 + lY, 3, 2, sp.shoe); r(9, 23 + rY, 3, 2, sp.shoe);
      r(5, 13, 8, 7, sp.top); r(11, 13, 2, 7, sp.topS); r(5, 19, 8, 1, sp.topS);
      if (dir === 0 && sp.zip) r(9, 14, 1, 5, sp.topS);
      if (dir === 0 && sp.hood) { r(6, 13, 6, 1, sp.topS); r(7, 16, 4, 2, sp.topS); }
      if (hang) { r(3, 6, 2, 8, sp.top); r(13, 6, 2, 8, sp.topS); r(3, 5, 2, 1, sp.skin); r(13, 5, 2, 1, sp.skin); }
      else { r(3, 14 - s, 2, 5, sp.top); r(3, 19 - s, 2, 1, sp.skin); r(13, 14 + s, 2, 5, sp.topS); r(13, 19 + s, 2, 1, sp.skin); }
      r(4, 3, 10, 9, sp.skin);
      if (dir === 0) {
        r(12, 5, 2, 6, sp.skinS);
        r(4, 2, 10, 3, sp.hair); r(3, 3, 1, 6, sp.hair); r(14, 3, 1, 6, sp.hair); r(4, 5, 3, 1, sp.hair); r(12, 5, 2, 1, sp.hairS);
        if (sp.style === 'pony') { r(14, 4, 2, 6, sp.hair); r(15, 9, 1, 2, sp.hairS); }
        if (sp.style === 'spiky') { r(4, 1, 2, 1, sp.hair); r(8, 0, 2, 2, sp.hair); r(12, 1, 2, 1, sp.hair); r(7, 5, 2, 1, sp.hair); }
        if (sp.style === 'bob') { r(3, 3, 1, 9, sp.hair); r(14, 3, 1, 9, sp.hairS); r(4, 4, 10, 2, sp.hair); r(12, 4, 2, 1, sp.acc); }
        if (sp.style === 'cap') { r(3, 1, 12, 3, sp.cap); r(4, 4, 10, 1, sp.capS); r(7, 1, 4, 1, sp.capS); }
        if (hang) { r(6, 8, 2, 1, EYE); r(10, 8, 2, 1, EYE); r(8, 10, 2, 1, MOUTH); }
        else { r(6, 7, 2, 2, EYE); r(10, 7, 2, 2, EYE); r(7, 7, 1, 1, '#fff'); r(11, 7, 1, 1, '#fff'); r(8, 10, 2, 1, MOUTH); r(5, 9, 1, 1, BLUSH); r(12, 9, 1, 1, BLUSH); }
      } else {
        r(4, 2, 10, 10, sp.hair); r(12, 3, 2, 8, sp.hairS); r(3, 4, 1, 6, sp.hair); r(14, 4, 1, 6, sp.hairS);
        if (sp.style === 'pony') { r(7, 10, 4, 4, sp.hair); r(8, 13, 2, 2, sp.hairS); }
        if (sp.style === 'spiky') { r(4, 1, 2, 1, sp.hair); r(8, 0, 2, 2, sp.hair); r(12, 1, 2, 1, sp.hair); }
        if (sp.style === 'bob') { r(3, 3, 12, 10, sp.hair); r(12, 4, 3, 8, sp.hairS); r(11, 4, 2, 1, sp.acc); }
        if (sp.style === 'cap') { r(3, 1, 12, 4, sp.cap); r(3, 5, 12, 1, sp.capS); r(8, 2, 2, 2, sp.capS); }
        if (sp.hood) r(6, 12, 6, 2, sp.topS);
      }
    } else {
      // facing left
      r(7 - s, 19, 3, 4, sp.pants); r(8 + s, 19, 3, 4, sp.pantsS);
      r(6 - s, 23, 4, 2, sp.shoe); r(8 + s, 23, 3, 2, sp.shoe);
      r(6, 13, 6, 7, sp.top); r(10, 13, 2, 7, sp.topS); r(6, 19, 6, 1, sp.topS);
      if (sp.hood) r(10, 12, 3, 3, sp.topS);
      r(8 + s, 14, 2, 5, sp.topS); r(8 + s, 19, 2, 1, sp.skin);
      r(4, 3, 10, 9, sp.skin);
      r(8, 2, 7, 4, sp.hair); r(10, 6, 5, 5, sp.hair); r(4, 2, 6, 2, sp.hair); r(4, 4, 2, 1, sp.hair); r(12, 4, 2, 6, sp.hairS);
      r(5, 7, 1, 2, EYE); r(5, 10, 1, 1, MOUTH); r(6, 9, 1, 1, BLUSH);
      if (sp.style === 'pony') { r(14, 4, 3, 5, sp.hair); r(15, 8, 2, 2, sp.hairS); }
      if (sp.style === 'spiky') { r(5, 1, 2, 1, sp.hair); r(9, 0, 2, 2, sp.hair); r(13, 1, 2, 2, sp.hair); }
      if (sp.style === 'bob') { r(9, 4, 6, 8, sp.hair); r(4, 4, 3, 1, sp.hair); r(9, 3, 2, 1, sp.acc); }
      if (sp.style === 'cap') { r(4, 1, 11, 3, sp.cap); r(1, 4, 6, 1, sp.capS); r(10, 4, 4, 3, sp.hair); }
    }
  });
}
function survLie(sp) {
  return pix(27, 14, r => {
    r(18, 5, 7, 5, sp.pants); r(18, 8, 7, 2, sp.pantsS); r(24, 5, 2, 5, sp.shoe);
    r(9, 4, 9, 7, sp.top); r(9, 9, 9, 2, sp.topS);
    r(1, 3, 9, 8, sp.skin); r(1, 2, 9, 3, sp.hair); r(6, 2, 4, 8, sp.hair); r(7, 9, 3, 2, sp.hairS);
    r(2, 6, 1, 1, EYE); r(2, 9, 1, 1, MOUTH);
    r(0, 11, 6, 2, sp.top); r(0, 11, 1, 2, sp.skin);
    if (sp.style === 'cap') { r(1, 2, 6, 3, sp.cap); }
    if (sp.style === 'bob') { r(4, 2, 6, 9, sp.hair); }
  });
}

// the killer: a tall cloaked figure with a cracked porcelain mask and a hooked blade
const K = { cloak: '#241d27', cloakD: '#17121a', cloakL: '#342b38', mask: '#e9e2d4', maskS: '#bdb4a3', crack: '#7d7466', eye: '#ff2a2a', hand: '#a39d92', wood: '#5a4632', steel: '#c9ced6', edge: '#f1f4f8' };
function killerFrame(dir, f, atk) {
  return pix(28, 38, r => {
    const s = [0, 1, 0, -1][f];
    if (dir !== 2) {
      for (let x = 5; x <= 22; x++) { const len = 2 + (((x * 5 + f * 3) % 4) > 1 ? 2 : 0); r(x, 31, 1, len + 1, K.cloakD); }
      for (let y = 12; y <= 32; y++) { const w = Math.round(10 + (y - 12) * 0.45), x0 = 14 - Math.floor(w / 2); r(x0, y, w, 1, K.cloak); r(x0 + w - 3, y, 3, 1, K.cloakD); }
      r(13, 18, 1, 13, K.cloakD); r(10, 22, 1, 9, K.cloakL);
      r(8, 2, 12, 11, K.cloak); r(7, 4, 1, 8, K.cloak); r(20, 4, 1, 8, K.cloakD); r(17, 3, 3, 9, K.cloakD); r(9, 1, 10, 1, K.cloak);
      if (dir === 0) {
        r(10, 4, 8, 9, '#08060a');
        r(11, 5, 6, 8, K.mask); r(16, 6, 1, 6, K.maskS); r(11, 12, 5, 1, K.maskS);
        r(12, 8, 1, 2, K.eye); r(15, 8, 1, 2, K.eye);
        r(13, 5, 1, 1, K.crack); r(13, 6, 1, 1, K.crack); r(14, 7, 1, 1, K.crack); r(13, 10, 1, 1, K.crack);
        r(13, 11, 2, 1, '#3a2626');
      }
      // arms
      r(5, 13 + (s > 0 ? 1 : 0), 3, 13, K.cloakL); r(5, 26 + (s > 0 ? 1 : 0), 3, 2, K.hand);
      if (atk) {
        r(19, 13, 3, 6, K.cloakL); r(16, 18, 5, 3, K.cloakL); r(15, 19, 2, 2, K.hand);
        r(1, 19, 14, 2, K.steel); r(1, 21, 12, 1, K.edge); r(0, 18, 2, 2, K.steel); r(14, 19, 2, 3, K.wood);
      } else {
        r(20, 13 + (s < 0 ? 1 : 0), 3, 12, K.cloakL); r(20, 25 + (s < 0 ? 1 : 0), 3, 2, K.hand);
        const by = s < 0 ? 1 : 0;
        r(21, 26 + by, 2, 3, K.wood); r(21, 29 + by, 2, 6, K.steel); r(23, 30 + by, 1, 5, K.edge); r(22, 35 + by, 2, 1, K.steel); r(23, 34 + by, 1, 1, K.steel);
      }
    } else {
      for (let x = 7; x <= 21; x++) { const len = 2 + (((x * 5 + f * 3) % 4) > 1 ? 2 : 0); r(x, 31, 1, len + 1, K.cloakD); }
      for (let y = 12; y <= 32; y++) { const w = Math.round(8 + (y - 12) * 0.35), x0 = 15 - Math.floor(w / 2); r(x0, y, w, 1, K.cloak); r(x0 + w - 3, y, 3, 1, K.cloakD); }
      r(9, 2, 11, 12, K.cloak); r(16, 3, 4, 10, K.cloakD); r(10, 1, 8, 1, K.cloak);
      r(8, 4, 5, 9, '#08060a');
      r(7, 5, 5, 8, K.mask); r(11, 6, 1, 6, K.maskS);
      r(8, 8, 1, 2, K.eye); r(9, 5, 1, 2, K.crack); r(10, 7, 1, 1, K.crack); r(8, 11, 2, 1, '#3a2626');
      if (atk) {
        r(9, 14, 8, 3, K.cloakL); r(7, 15, 2, 2, K.hand); r(0, 14, 7, 2, K.steel); r(0, 16, 6, 1, K.edge); r(6, 13, 2, 4, K.wood);
      } else {
        r(12 + s, 13, 3, 12, K.cloakL); r(12 + s, 25, 3, 2, K.hand);
        r(12 + s, 26, 2, 3, K.wood); r(11 + s, 29, 2, 6, K.steel); r(10 + s, 30, 1, 5, K.edge); r(11 + s, 35, 2, 1, K.steel);
      }
    }
  });
}

Art.build = function () {
  const surv = Art.SURV.map(sp => {
    const set = { down: [], up: [], left: [], right: [] };
    for (let f = 0; f < 4; f++) {
      set.down.push(survFrame(sp, 0, f, 'walk')); set.up.push(survFrame(sp, 1, f, 'walk'));
      const l = survFrame(sp, 2, f, 'walk'); set.left.push(l); set.right.push(Art.mirror(l));
    }
    set.lieL = survLie(sp); set.lieR = Art.mirror(set.lieL); set.hang = survFrame(sp, 0, 0, 'hang');
    return set;
  });
  const killer = { down: [], up: [], left: [], right: [], atk: {} };
  for (let f = 0; f < 4; f++) {
    killer.down.push(killerFrame(0, f, false)); killer.up.push(killerFrame(1, f, false));
    const l = killerFrame(2, f, false); killer.left.push(l); killer.right.push(Art.mirror(l));
  }
  killer.atk.down = killerFrame(0, 0, true); killer.atk.up = killerFrame(1, 0, true);
  killer.atk.left = killerFrame(2, 0, true); killer.atk.right = Art.mirror(killer.atk.left);
  return { surv, killer };
};

// value noise for textures
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
Art.hash = hash;
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
Art.ground = function (wm, hm, ppm, seed) {
  const w = Math.round(wm * ppm), h = Math.round(hm * ppm);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), a = img.data;
  const grass = ['#16211b', '#1b281f', '#203024', '#26382a', '#2d4231'].map(hex);
  const dirt = ['#2a251f', '#312b23', '#383128'].map(hex);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const mx = x / ppm, my = y / ppm;
    const n = vnoise(mx / 6, my / 6, seed) * 0.6 + vnoise(mx / 2, my / 2, seed + 1) * 0.3 + vnoise(mx * 1.3, my * 1.3, seed + 2) * 0.1;
    const dn = vnoise(mx / 9 + 40, my / 9, seed + 3);
    const th = (bayer[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    let col;
    if (dn > 0.68) { const v = (dn - 0.68) / 0.32 * 3 + th * 0.9; col = dirt[Math.min(2, Math.floor(v))]; }
    else { const v = n * 4.2 + th * 0.9 - 0.4; col = grass[Math.max(0, Math.min(4, Math.floor(v)))]; }
    const i = (y * w + x) * 4; a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2]; a[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // grass tufts, flowers, pebbles
  for (let i = 0; i < w * h / 90; i++) {
    const x = Math.floor(hash(i, 1, seed) * w), y = Math.floor(hash(i, 2, seed) * h), k = hash(i, 3, seed);
    if (k < 0.75) { g.fillStyle = k < 0.4 ? '#34503a' : '#0f1712'; g.fillRect(x, y, 1, 2); g.fillRect(x + 2, y + 1, 1, 2); }
    else if (k < 0.82) { g.fillStyle = k < 0.79 ? '#8a7fb0' : '#c9c2a8'; g.fillRect(x, y, 1, 1); g.fillStyle = '#2f4a33'; g.fillRect(x, y + 1, 1, 1); }
    else if (k < 0.9) { g.fillStyle = '#4a4a4c'; g.fillRect(x, y, 2, 1); g.fillStyle = '#5e5e60'; g.fillRect(x, y, 1, 1); }
    else { g.fillStyle = '#121a15'; g.fillRect(x, y, 3, 1); }
  }
  return c;
};
window.Art = Art;
})();
