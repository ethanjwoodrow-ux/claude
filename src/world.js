'use strict';
// ── Canvas setup ──────────────────────────────────────────────
// The world is drawn at 135×170 on `vc`, then scaled onto the window canvas.
const canvas = document.getElementById('c');
const dctx = canvas.getContext('2d');
const vc = document.createElement('canvas'); vc.width = VW; vc.height = VH;
const vctx = vc.getContext('2d');
let SCALE = 2, fullscreen = false;

function resizeCanvas() {
  canvas.width = window.innerWidth; canvas.height = window.innerHeight;
  SCALE = Math.min(window.innerWidth / VW, window.innerHeight / VH);
  const ds = SCALE >= 1 ? Math.floor(SCALE) : SCALE;
  document.documentElement.style.setProperty('--ui', String(Math.max(1, ds / 2)));
}
window.addEventListener('resize', resizeCanvas);

// ── Colour helpers ────────────────────────────────────────────
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function rgb(c, a) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a === undefined ? 1 : a})`; }
function hash(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

const SKY = {
  dayTop: [72, 140, 214], dayBot: [168, 210, 240],
  nightTop: [6, 9, 26], nightBot: [24, 28, 62], glow: [240, 120, 60],
};
const GRASS = { day: [[46, 128, 28], [70, 168, 40], [120, 200, 70]], night: [[14, 44, 8], [22, 62, 12], [38, 90, 22]] };
const LAYER_COL = {
  soil: { bg: [74, 44, 18], dot: [52, 30, 10], tunnel: [122, 76, 32], node: [142, 90, 40] },
  clay: { bg: [112, 56, 20], dot: [80, 38, 12], tunnel: [146, 82, 34], node: [164, 98, 44] },
  crystal: { bg: [38, 22, 66], dot: [26, 14, 48], tunnel: [84, 58, 132], node: [104, 74, 156] },
};

// ── Static layer (soil + tunnels) is cached until the graph changes ─
const staticLayer = document.createElement('canvas'); staticLayer.width = VW; staticLayer.height = VH;
let staticKey = '';

function drawThickLine(c, a, b, w, col) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(d / 1.2));
  c.fillStyle = col;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    c.fillRect(Math.round(a.x + dx * t - w / 2), Math.round(a.y + dy * t - w / 2), w, w);
  }
}

function renderStatic() {
  const key = GR.ver + '|' + depthLimit();
  if (key === staticKey) return;
  staticKey = key;
  const c = staticLayer.getContext('2d');
  c.clearRect(0, 0, VW, VH);
  const g = S.graph;
  // Soil bands
  const bands = [['soil', SURFACE_Y, SOIL_END], ['clay', SOIL_END, CLAY_END], ['crystal', CLAY_END, VH]];
  for (const [name, y0, y1] of bands) {
    const L = LAYER_COL[name];
    c.fillStyle = rgb(L.bg); c.fillRect(0, y0, VW, y1 - y0);
    c.fillStyle = rgb(L.dot);
    for (let i = 0; i < (y1 - y0) * 1.6; i++) c.fillRect((hash(i + y0 * 7) * VW) | 0, (y0 + hash(i * 3 + y0) * (y1 - y0)) | 0, 1, 1);
  }
  // Band edges
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, SOIL_END, VW, 1); c.fillRect(0, CLAY_END, VW, 1);
  // Clay pebbles and crystal formations
  c.fillStyle = 'rgba(200,120,60,0.5)';
  for (let i = 0; i < 18; i++) c.fillRect((hash(i * 9 + 1) * VW) | 0, (SOIL_END + 3 + hash(i * 5 + 2) * 30) | 0, 2, 1);
  for (let i = 0; i < 9; i++) {
    const x = (6 + hash(i * 13 + 4) * (VW - 12)) | 0, y = (CLAY_END + 8 + hash(i * 7 + 5) * 26) | 0;
    c.fillStyle = 'rgba(130,90,230,0.55)'; c.fillRect(x, y - 4, 2, 5); c.fillRect(x + 2, y - 2, 1, 3); c.fillRect(x - 1, y - 3, 1, 4);
    c.fillStyle = 'rgba(200,180,255,0.6)'; c.fillRect(x, y - 4, 1, 1);
  }
  // Locked depth: darken and mark everything below the current dig limit.
  const lim = depthLimit() + 5;
  if (lim < VH) {
    c.fillStyle = 'rgba(0,0,0,0.38)'; c.fillRect(0, lim, VW, VH - lim);
    c.fillStyle = 'rgba(255,220,150,0.25)';
    for (let x = 0; x < VW; x += 4) c.fillRect(x, lim, 2, 1);
  }
  // Tunnels: shadow then fill
  for (const [a, b] of g.edges) drawThickLine(c, { x: g.nodes[a].x + 1, y: g.nodes[a].y + 1 }, { x: g.nodes[b].x + 1, y: g.nodes[b].y + 1 }, 5, 'rgba(0,0,0,0.3)');
  for (const [a, b] of g.edges) {
    const na = g.nodes[a], nb = g.nodes[b];
    drawThickLine(c, na, nb, 5, rgb(LAYER_COL[layerOf((na.y + nb.y) / 2)].tunnel));
  }
  // Junctions and rooms
  g.nodes.forEach((n, i) => {
    if (i === QUEEN_NODE) return;
    const L = LAYER_COL[layerOf(n.y)];
    if (n.kind === 'room') {
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(n.x - 7, n.y - 3, 15, 8);
      c.fillStyle = rgb(L.tunnel); c.fillRect(n.x - 7, n.y - 4, 14, 8); c.fillRect(n.x - 5, n.y - 5, 10, 10);
      c.fillStyle = rgb(L.node); c.fillRect(n.x - 6, n.y + 2, 12, 2);
    } else if (n.kind === 'exit') {
      c.fillStyle = rgb(L.tunnel); c.fillRect(n.x - 3, n.y - 3, 6, 6);
    } else {
      c.fillStyle = rgb(L.node); c.fillRect(n.x - 3, n.y - 3, 6, 6);
    }
  });
}

// ── Sprites ───────────────────────────────────────────────────
function drawAnt(c, a) {
  const col = a.role === 'worker' ? WORKER_COL : ROLES[a.role].col;
  const r = col[0], g = col[1], b = col[2];
  const base = a.role === 'worker' ? `rgb(${r},${g},${b})` : `rgb(${(r * 0.55 + 40) | 0},${(g * 0.45 + 22) | 0},${(b * 0.45 + 10) | 0})`;
  const dk = `rgb(${r * 0.45 | 0},${g * 0.45 | 0},${b * 0.45 | 0})`;
  const hi = `rgb(${Math.min(255, r + 60)},${Math.min(255, g + 60)},${Math.min(255, b + 60)})`;
  const accent = `rgb(${r},${g},${b})`;
  c.save(); c.translate(Math.round(a.x), Math.round(a.y)); if (a.facing < 0) c.scale(-1, 1);
  const lp = Math.sin(a.leg) * 0.8 | 0;
  const big = a.role === 'soldier' || a.role === 'builder';
  c.fillStyle = dk;
  for (const [lx, ly] of [[-4, 1 + lp], [-2, 2 - lp], [1, 1 + lp], [-4, -2 - lp], [-2, -3 + lp], [1, -2 - lp]]) c.fillRect(lx, ly, 1, 2);
  c.fillStyle = base; c.fillRect(-8, -2, 6, 4);
  c.fillStyle = dk; c.fillRect(-8, 1, 6, 1); c.fillStyle = hi; c.fillRect(-7, -2, 2, 1);
  if (a.role !== 'worker') { c.fillStyle = accent; c.fillRect(-6, -1, 2, 2); }   // role stripe
  c.fillStyle = dk; c.fillRect(-2, -1, 2, 2);
  const tw = big ? 5 : 4;
  c.fillStyle = base; c.fillRect(0, -(tw >> 1), tw, tw); c.fillStyle = hi; c.fillRect(1, -(tw >> 1), 1, 1);
  c.fillStyle = base; c.fillRect(4, -2, 3, 3);
  c.fillStyle = '#000'; c.fillRect(6, -1, 1, 1);
  if (a.role === 'soldier') { c.fillStyle = dk; c.fillRect(7, -2, 2, 1); c.fillRect(7, 1, 2, 1); }
  if (a.role === 'builder') { c.fillStyle = '#C8A060'; c.fillRect(1, -4, 3, 2); }
  if (a.role === 'nurse') { c.fillStyle = '#FFF0D0'; c.fillRect(-3, -4, 2, 2); }
  if (a.role === 'farmer') { c.fillStyle = '#50D040'; c.fillRect(1, -4, 2, 2); }
  c.fillStyle = dk;
  const far = a.role === 'scout' ? 8 : 7;
  c.fillRect(6, -3, 1, 1); c.fillRect(far, -4, 1, 1); c.fillRect(6, 2, 1, 1); c.fillRect(far, 3, 1, 1);
  if (a.carry > 0) {
    if (a.carryType === 'trophy') { c.fillStyle = '#C83040'; c.fillRect(-12, -4, 5, 4); c.fillStyle = '#FFE0E0'; c.fillRect(-11, -4, 2, 1); }
    else {
      const t = FOOD_TYPES.find(f => f.id === a.carryType) || FOOD_TYPES[0];
      c.fillStyle = t.col; c.fillRect(-10, -3, 3, 2); c.fillStyle = t.hl; c.fillRect(-9, -3, 1, 1);
    }
  }
  c.restore();
  if (a.role === 'soldier') {
    const w = 7, f = Math.max(0, a.hp / a.maxHp);
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(Math.round(a.x) - 3, Math.round(a.y) - 6, w, 1);
    c.fillStyle = f > 0.5 ? '#50E050' : f > 0.25 ? '#E0C030' : '#E04030';
    c.fillRect(Math.round(a.x) - 3, Math.round(a.y) - 6, Math.max(1, Math.round(w * f)), 1);
  }
  if (a.frozen > 0) { c.fillStyle = 'rgba(255,190,60,0.45)'; c.fillRect(Math.round(a.x) - 4, Math.round(a.y) - 3, 9, 6); }
}

function drawQueen(c, qx, qy, t) {
  c.save(); c.translate(qx, qy);
  c.fillStyle = '#C08010'; c.fillRect(-12, -3, 10, 6);
  c.fillStyle = '#F0A820'; c.fillRect(-11, -3, 2, 6); c.fillRect(-7, -3, 2, 6);
  c.fillStyle = '#A06008'; c.fillRect(-12, 2, 10, 1);
  c.fillStyle = '#D4A017'; c.fillRect(-2, -3, 5, 5);
  c.fillStyle = '#E8B820'; c.fillRect(3, -3, 4, 4);
  c.fillStyle = '#000'; c.fillRect(5, -2, 1, 1);
  c.fillStyle = '#FFE040'; c.fillRect(2, -5, 6, 2); c.fillRect(2, -6, 1, 1); c.fillRect(4, -7, 1, 1); c.fillRect(7, -6, 1, 1);
  c.fillStyle = '#FF4444'; c.fillRect(4, -7, 1, 1);
  c.fillStyle = '#8A6008';
  for (const [lx, ly] of [[-8, 3], [-4, 3], [0, 3], [-8, -4], [-4, -4], [0, -4]]) c.fillRect(lx, ly, 1, 2);
  c.fillStyle = `rgba(255,220,0,${(Math.sin(t * 2) * 0.3 + 0.7) * 0.15})`; c.fillRect(-3, -4, 10, 2);
  c.restore();
}

function drawEnemy(c, e) {
  c.save(); c.translate(Math.round(e.x), Math.round(e.y)); if (e.facing < 0) c.scale(-1, 1);
  const lp = Math.sin(e.leg) * 0.8 | 0;
  if (e.type === 'beetle') {
    c.fillStyle = '#1A6A08'; c.fillRect(-5, -3, 10, 5);
    c.fillStyle = '#2A9A10'; c.fillRect(-4, -3, 8, 1);
    c.fillStyle = 'rgba(120,220,80,0.5)'; c.fillRect(-3, -3, 3, 2);
    c.fillStyle = '#FF0'; c.fillRect(3, -2, 2, 2); c.fillStyle = '#000'; c.fillRect(4, -2, 1, 1);
    c.fillStyle = '#0A3A04';
    for (const [lx, ly] of [[-3, 2 + lp], [-1, 2 - lp], [1, 2 + lp], [-3, -4], [-1, -4], [1, -4]]) c.fillRect(lx, ly, 1, 2);
  } else if (e.type === 'wasp') {
    c.fillStyle = '#F0D000'; c.fillRect(-5, -2, 8, 3);
    c.fillStyle = '#000'; c.fillRect(-4, -2, 1, 3); c.fillRect(-2, -2, 1, 3);
    c.fillStyle = '#F0D000'; c.fillRect(3, -2, 3, 3); c.fillStyle = '#000'; c.fillRect(5, -1, 1, 1);
    const flap = Math.sin(e.leg * 3) > 0 ? -5 : -4;
    c.fillStyle = 'rgba(200,230,255,0.75)'; c.fillRect(-3, flap, 7, 2);
    c.fillStyle = '#A08000'; c.fillRect(-6, -1, 1, 1);
  } else if (e.type === 'thief') {
    c.fillStyle = '#707078'; c.fillRect(-5, -2, 9, 4);
    c.fillStyle = '#9090A0'; c.fillRect(-4, -2, 7, 1);
    c.fillStyle = '#303038'; c.fillRect(3, -2, 3, 3); c.fillStyle = '#FFF'; c.fillRect(4, -2, 1, 1);
    c.fillStyle = '#404048';
    for (const [lx, ly] of [[-3, 2 + lp], [0, 2 - lp], [2, 2 + lp]]) c.fillRect(lx, ly, 1, 2);
    if (e.carrying) { c.fillStyle = e.carrying.type.col; c.fillRect(-4, -5, 4, 3); }
  } else {
    c.fillStyle = '#8A0808'; c.fillRect(-6, -2, 5, 3);
    c.fillStyle = '#AA1010'; c.fillRect(-1, -2, 4, 3); c.fillRect(3, -2, 3, 3);
    c.fillStyle = '#CC2020'; c.fillRect(6, -2, 2, 2);
    c.fillStyle = '#500';
    for (const [lx, ly] of [[-4, 1 + lp], [-2, 2 - lp], [1, 1 + lp], [-4, -2 - lp], [-2, -3 + lp], [1, -2 - lp]]) c.fillRect(lx, ly, 1, 2);
  }
  if (e.hitT > 0) { c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(-5, -3, 10, 6); }
  c.restore();
  if (e.hp < e.maxHp) {
    const f = Math.max(0, e.hp / e.maxHp);
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(Math.round(e.x) - 4, Math.round(e.y) - 7, 8, 1);
    c.fillStyle = '#FF3030'; c.fillRect(Math.round(e.x) - 4, Math.round(e.y) - 7, Math.max(1, Math.round(8 * f)), 1);
  }
}

function drawFood(c, f) {
  const x = Math.round(f.x), y = Math.round(f.y) + 1, t = f.type;
  const stale = !f.trophy && f.age > FOOD_STALE;
  if (stale) c.globalAlpha = 0.55;
  c.fillStyle = t.col;
  switch (t.id) {
    case 'leaf': c.fillRect(x - 2, y - 2, 5, 3); c.fillRect(x - 1, y - 3, 3, 1); c.fillStyle = t.hl; c.fillRect(x - 1, y - 2, 1, 1); break;
    case 'berry': c.fillRect(x - 1, y - 2, 3, 3); c.fillStyle = t.hl; c.fillRect(x, y - 2, 1, 1); c.fillStyle = '#183A10'; c.fillRect(x, y - 3, 1, 1); break;
    case 'sugar': c.fillRect(x - 1, y - 3, 3, 4); c.fillStyle = t.hl; c.fillRect(x, y - 3, 1, 1); break;
    case 'diamond': c.fillRect(x, y - 4, 2, 2); c.fillRect(x - 1, y - 2, 4, 2); c.fillStyle = t.hl; c.fillRect(x, y - 4, 1, 1); break;
    case 'poison': c.fillRect(x - 2, y - 3, 5, 2); c.fillRect(x - 1, y - 1, 3, 2); c.fillStyle = t.hl; c.fillRect(x - 1, y - 3, 1, 1); c.fillRect(x + 1, y - 3, 1, 1); break;
    case 'rot': c.fillRect(x - 2, y - 2, 5, 3); c.fillRect(x - 1, y - 3, 3, 1); c.fillStyle = t.hl; c.fillRect(x, y - 3, 1, 1); break;
    case 'trap': c.fillRect(x - 1, y - 3, 3, 4); c.fillRect(x - 2, y - 1, 5, 2); c.fillStyle = 'rgba(220,160,0,0.6)'; c.fillRect(x - 3, y - 1, 1, 1); c.fillRect(x + 3, y - 1, 1, 1); break;
    case 'wasp': c.fillRect(x - 2, y - 2, 5, 3); c.fillStyle = '#000'; c.fillRect(x - 1, y - 2, 1, 3); c.fillRect(x + 1, y - 2, 1, 3); break;
    case 'trophy':
      c.fillRect(x - 3, y - 3, 6, 4); c.fillStyle = t.hl; c.fillRect(x - 2, y - 3, 2, 1);
      c.fillStyle = '#F0E8D0'; c.fillRect(x + 3, y - 2, 2, 1); c.fillRect(x - 5, y - 2, 2, 1);
      c.fillStyle = 'rgba(255,220,80,0.8)'; c.fillRect(x, y - 6 - ((Date.now() / 300 | 0) % 2), 1, 1);
      break;
  }
  if (stale) c.globalAlpha = 1;
  if (f.flagged) {   // skull marker from scouts
    c.fillStyle = '#FFF'; c.fillRect(x - 1, y - 8, 3, 2); c.fillRect(x - 1, y - 6, 1, 1); c.fillRect(x + 1, y - 6, 1, 1);
    c.fillStyle = '#000'; c.fillRect(x - 1, y - 7, 1, 1); c.fillRect(x + 1, y - 7, 1, 1);
  }
}

function drawChamber(c, n, type, ts, i) {
  const ch = CHAMBERS[type];
  const pulse = Math.sin(ts / 600 + i) * 0.2 + 0.55;
  c.fillStyle = rgb(ch.col, 0.35); c.fillRect(n.x - 7, n.y - 4, 14, 8); c.fillRect(n.x - 5, n.y - 5, 10, 10);
  c.fillStyle = rgb(ch.col, pulse);
  c.fillRect(n.x - 8, n.y - 5, 1, 10); c.fillRect(n.x + 7, n.y - 5, 1, 10); c.fillRect(n.x - 6, n.y - 6, 12, 1); c.fillRect(n.x - 6, n.y + 5, 12, 1);
  switch (type) {
    case 'nursery': c.fillStyle = '#FFF0D0'; for (let k = 0; k < 4; k++) c.fillRect(n.x - 5 + k * 3, n.y + 1, 2, 3); break;
    case 'barracks': c.fillStyle = '#C0C0C8'; c.fillRect(n.x - 2, n.y - 3, 5, 4); c.fillRect(n.x - 1, n.y + 1, 3, 1); c.fillStyle = '#D03020'; c.fillRect(n.x, n.y - 2, 1, 2); break;
    case 'fungus': {
      const tended = ants.some(a => a.role === 'farmer' && a.atPost && a.postNode === i);
      c.fillStyle = tended ? '#E0D0B0' : '#8A7A60';
      for (let k = 0; k < 3; k++) { c.fillRect(n.x - 5 + k * 4, n.y, 1, 3); c.fillRect(n.x - 6 + k * 4, n.y - 1, 3, 1); }
      if (tended && Math.random() < 0.05) particles.push({ x: n.x + (Math.random() * 10 - 5), y: n.y - 2, vx: 0, vy: -4, t: 0.6, col: '120,230,90' });
      break;
    }
    case 'granary': c.fillStyle = '#F0C860'; for (let k = 0; k < 7; k++) c.fillRect(n.x - 5 + (k * 5) % 11, n.y + 1 - (k % 3), 1, 1); break;
    case 'royal': c.fillStyle = `rgba(230,180,255,${pulse})`; c.fillRect(n.x - 2, n.y - 2, 4, 4); c.fillStyle = '#FFF'; c.fillRect(n.x - 1, n.y - 1, 1, 1); break;
  }
}

// ── Main world render ─────────────────────────────────────────
let grassSeeds = null;

function renderWorld(ts) {
  const c = vctx, L = dayLight();
  c.clearRect(0, 0, VW, VH);

  // Sky: per-row gradient blended between day and night, with a dusk glow.
  const top = mix(SKY.nightTop, SKY.dayTop, L), bot = mix(SKY.nightBot, SKY.dayBot, L);
  const glow = 1 - Math.abs(2 * L - 1);
  for (let y = 0; y < SURFACE_Y; y++) {
    const t = y / SURFACE_Y;
    let col = mix(top, bot, t);
    if (glow > 0) col = mix(col, SKY.glow, glow * t * t * 0.75);
    c.fillStyle = rgb(col); c.fillRect(0, y, VW, 1);
  }
  // Stars fade in at night
  if (L < 1) {
    for (let i = 0; i < 40; i++) {
      const tw = 0.6 + 0.4 * Math.sin(ts / 700 + i * 3);
      c.fillStyle = `rgba(255,255,240,${(1 - L) * tw * 0.9})`;
      c.fillRect((hash(i) * VW) | 0, (hash(i + 50) * (SURFACE_Y - 8)) | 0, 1, 1);
    }
  }
  // Sun by day, moon by night, both arcing across the sky
  const P = DAY_PHASES;
  if (S.clock < P.duskEnd) {
    const p = S.clock / P.duskEnd, sx = 6 + p * (VW - 12), sy = 30 - Math.sin(Math.PI * p) * 24;
    c.fillStyle = 'rgba(255,230,120,0.25)'; c.fillRect(sx - 5, sy - 5, 11, 11);
    c.fillStyle = '#FFE070'; c.fillRect(sx - 3, sy - 2, 7, 5); c.fillRect(sx - 2, sy - 3, 5, 7);
    c.fillStyle = '#FFF6C0'; c.fillRect(sx - 1, sy - 2, 2, 2);
  }
  if (S.clock > P.dayEnd) {
    const p = (S.clock - P.dayEnd) / (DAY_LEN - P.dayEnd), mx = 6 + p * (VW - 12), my = 30 - Math.sin(Math.PI * p) * 24;
    const a = Math.min(1, (1 - L) * 1.2);
    c.fillStyle = `rgba(255,255,220,${a * 0.18})`; c.fillRect(mx - 5, my - 5, 11, 11);
    c.fillStyle = `rgba(245,240,210,${a})`; c.fillRect(mx - 2, my - 3, 5, 7); c.fillRect(mx - 3, my - 2, 7, 5);
    c.fillStyle = `rgba(200,195,170,${a})`; c.fillRect(mx, my - 1, 1, 1); c.fillRect(mx + 1, my + 1, 1, 1);
  }
  // Drifting clouds by day
  if (L > 0) {
    for (let i = 0; i < 3; i++) {
      const cx = ((ts / 1000 * (1.5 + i * 0.6) + hash(i + 9) * 200) % (VW + 40)) - 20, cy = 6 + i * 7;
      c.fillStyle = `rgba(255,255,255,${0.55 * L})`;
      c.fillRect(cx, cy, 14, 3); c.fillRect(cx + 3, cy - 2, 8, 2);
    }
  }
  // Rain streaks
  if (S.t.rain > 0) {
    c.fillStyle = 'rgba(160,190,255,0.5)';
    for (let i = 0; i < 30; i++) {
      const rx = (hash(i) * VW + ts / 20) % VW, ry = (hash(i + 7) * SURFACE_Y + ts / 8) % SURFACE_Y;
      c.fillRect(rx | 0, ry | 0, 1, 2);
    }
  }

  // Underground + tunnels (cached)
  renderStatic();
  c.drawImage(staticLayer, 0, 0);
  const g = S.graph;

  // Collapsed tunnels
  for (const k of Object.keys(g.blocked)) {
    const [a, b] = k.split('-').map(Number), na = g.nodes[a], nb = g.nodes[b];
    const mx = (na.x + nb.x) / 2, my = (na.y + nb.y) / 2;
    c.fillStyle = '#5A4030'; c.fillRect(mx - 3, my - 3, 7, 6);
    c.fillStyle = '#8A7060'; c.fillRect(mx - 2, my - 3, 2, 2); c.fillRect(mx + 1, my, 2, 2);
  }
  // Dig in progress: tunnel grows from parent toward the target
  if (S.dig.job) {
    const j = S.dig.job, p = g.nodes[j.parent];
    const end = { x: p.x + (j.x - p.x) * j.prog, y: p.y + (j.y - p.y) * j.prog };
    drawThickLine(c, p, end, 5, rgb(LAYER_COL[layerOf(j.y)].tunnel));
    c.fillStyle = 'rgba(255,230,160,0.35)'; c.fillRect(j.x - 1, j.y - 1, 3, 3);
  }
  // Chambers
  for (const k of Object.keys(S.chambers)) drawChamber(c, g.nodes[+k], S.chambers[k], ts, +k);

  // Queen chamber
  const q = g.nodes[QUEEN_NODE], qw = QUEEN_ROOM.w, qh = QUEEN_ROOM.h;
  c.fillStyle = 'rgba(18,9,3,0.95)'; c.fillRect(q.x - qw / 2 - 2, q.y - qh / 2 - 2, qw + 4, qh + 4);
  c.fillStyle = 'rgba(46,26,10,1)'; c.fillRect(q.x - qw / 2, q.y - qh / 2, qw, qh);
  c.fillStyle = 'rgba(66,40,16,1)'; c.fillRect(q.x - qw / 2, q.y + qh / 2 - 3, qw, 3);
  c.fillStyle = 'rgba(248,204,24,0.25)'; c.fillRect(q.x - qw / 2, q.y - qh / 2, qw, 1);
  // Eggs being incubated
  const eggs = S.queen.eggs;
  for (let i = 0; i < eggs.length && i < 12; i++) {
    const ex = q.x - 20 + (i % 6) * 3, ey = q.y + 3 + Math.floor(i / 6) * 2;
    c.fillStyle = eggs[i] < 2 ? '#FFFFFF' : 'rgba(255,240,200,0.85)'; c.fillRect(ex, ey, 2, 2);
  }
  drawQueen(c, q.x + 4, q.y - 1, ts / 800);

  // Surface ground strip, exits, grass
  const gc = GRASS.day.map((d, i) => mix(GRASS.night[i], d, L));
  c.fillStyle = rgb(mix([50, 30, 10], [96, 62, 26], L)); c.fillRect(0, SURFACE_Y, VW, 3);
  for (const e of GR.exits) {
    const n = g.nodes[e];
    c.fillStyle = rgb(mix([60, 38, 14], [120, 80, 36], L)); c.fillRect(n.x - 5, SURFACE_Y - 2, 11, 2);
    c.fillStyle = '#120804'; c.fillRect(n.x - 2, SURFACE_Y - 1, 5, 4);
  }
  if (!grassSeeds) { grassSeeds = []; for (let x = 1; x < VW; x += 2) grassSeeds.push({ x, h: 1 + Math.floor(hash(x) * 3), s: hash(x + 99) }); }
  for (const s of grassSeeds) {
    if (GR.exits.some(e => Math.abs(g.nodes[e].x - s.x) < 4)) continue;
    const wave = Math.round(Math.sin(ts / 1100 + s.x * 0.22) * 0.6);
    c.fillStyle = rgb(s.s > 0.5 ? gc[1] : gc[0]); c.fillRect(s.x + wave, SURFACE_Y - s.h - 1, 1, s.h);
    c.fillStyle = rgb(gc[2], 0.8); c.fillRect(s.x + wave, SURFACE_Y - s.h - 1, 1, 1);
  }
  c.fillStyle = rgb(gc[0]); c.fillRect(0, SURFACE_Y - 1, VW, 1);

  // Aphid herd
  if (S.t.aphid > 0) {
    for (let i = 0; i < 4; i++) {
      const ax = 20 + i * 28 + Math.sin(ts / 900 + i) * 3;
      c.fillStyle = '#90E060'; c.fillRect(ax, WALK_Y - 4, 3, 2); c.fillStyle = '#C0FF90'; c.fillRect(ax, WALK_Y - 4, 1, 1);
    }
  }

  // Boot stomp telegraph (shadow grows as it falls) and impact
  if (pendingEvent && pendingEvent.def.aimed) {
    const k = 1 - pendingEvent.t / 5, w = 10 + k * 16;
    c.fillStyle = `rgba(0,0,0,${0.15 + k * 0.35})`; c.fillRect(pendingEvent.x - w / 2, WALK_Y - 1, w, 3);
    c.fillStyle = `rgba(255,60,40,${0.4 + 0.4 * Math.sin(ts / 90)})`; c.fillRect(pendingEvent.x - 12, WALK_Y + 2, 24, 1);
  }
  if (stompFx) {
    c.fillStyle = '#3A2A1A'; c.fillRect(stompFx.x - 12, WALK_Y - 14, 24, 13);
    c.fillStyle = '#5A4028'; c.fillRect(stompFx.x - 12, WALK_Y - 14, 24, 2);
  }

  for (const f of foods) drawFood(c, f);
  for (const e of enemies) drawEnemy(c, e);
  for (const a of ants) drawAnt(c, a);
  for (const p of particles) { c.fillStyle = `rgba(${p.col},${Math.min(1, p.t * 2)})`; c.fillRect(p.x | 0, p.y | 0, 1, 1); }

  // Night tint over the surface strip
  if (L < 1) { c.fillStyle = `rgba(10,16,48,${(1 - L) * 0.28})`; c.fillRect(0, SURFACE_Y - 8, VW, 12); }
  if (S.t.poison > 0) { c.fillStyle = 'rgba(120,30,160,0.10)'; c.fillRect(0, 0, VW, VH); }
}
