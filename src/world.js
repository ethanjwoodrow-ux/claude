'use strict';
// ── Canvas setup ──────────────────────────────────────────────
// Game logic works in a 135×170 world. We draw that world straight onto the
// window canvas with a scale transform (no low-res bitmap), at device pixel
// ratio, so shapes and text stay smooth at any size.
const canvas = document.getElementById('c');
const dctx = canvas.getContext('2d');
let SCALE = 2, DPR = 1, fullscreen = false;
const BASE_SCALE = 2.35;   // world scale of the default 320×400 widget
const IS_ELECTRON = /Electron/i.test(navigator.userAgent);

function resizeCanvas() {
  DPR = window.devicePixelRatio || 1;
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  SCALE = Math.min(W / VW, H / VH);
  gameDS = SCALE;
  gameOX = (W - VW * SCALE) / 2;
  gameOY = (H - VH * SCALE) / 2;
  // HTML UI scales with the root font size and is anchored to the game area.
  const root = document.documentElement.style, gw = VW * SCALE, gh = VH * SCALE;
  root.fontSize = (16 * Math.max(1, SCALE / BASE_SCALE)) + 'px';
  root.setProperty('--gx', gameOX + 'px'); root.setProperty('--gy', gameOY + 'px');
  root.setProperty('--gw', gw + 'px'); root.setProperty('--gh', gh + 'px');
  root.setProperty('--gb', Math.max(0, H - gameOY - gh) + 'px');
  staticKey = '';
}
window.addEventListener('resize', resizeCanvas);

// ── Helpers ───────────────────────────────────────────────────
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function rgb(c, a) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a === undefined ? 1 : a})`; }
function shade(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
function hash(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function ell(c, x, y, rx, ry, fill, rot) { c.beginPath(); c.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); }
function circ(c, x, y, r, fill) { ell(c, x, y, r, r, fill); }
function line(c, x1, y1, x2, y2, w, col) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineWidth = w; c.strokeStyle = col; c.stroke(); }
function rrect(c, x, y, w, h, r, fill) { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); }

const SKY = {
  dayTop: [86, 150, 222], dayBot: [178, 216, 244],
  nightTop: [8, 12, 34], nightBot: [30, 36, 76], glow: [246, 136, 70],
};
const GRASS = { day: [[52, 136, 36], [86, 176, 52]], night: [[18, 52, 22], [30, 74, 34]] };
const LAYER_COL = {
  soil: { bg: [86, 54, 26], dot: [62, 38, 16], tunnel: [140, 96, 52], floor: [166, 120, 70] },
  clay: { bg: [124, 66, 30], dot: [92, 46, 18], tunnel: [168, 102, 54], floor: [194, 128, 76] },
  crystal: { bg: [44, 28, 76], dot: [30, 18, 56], tunnel: [96, 72, 150], floor: [130, 104, 190] },
};

// ── Static layer: soil and tunnels, cached at device resolution ─
const staticLayer = document.createElement('canvas');
let staticKey = '';

function renderStatic() {
  const px = SCALE * DPR;
  const key = GR.ver + '|' + depthLimit() + '|' + px.toFixed(3);
  if (key === staticKey) return;
  staticKey = key;
  staticLayer.width = Math.ceil(VW * px); staticLayer.height = Math.ceil(VH * px);
  const c = staticLayer.getContext('2d');
  c.setTransform(px, 0, 0, px, 0, 0);
  const g = S.graph;

  const bands = [['soil', SURFACE_Y, SOIL_END], ['clay', SOIL_END, CLAY_END], ['crystal', CLAY_END, VH]];
  for (const [name, y0, y1] of bands) {
    const L = LAYER_COL[name];
    const gr = c.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, rgb(shade(L.bg, 1.08))); gr.addColorStop(1, rgb(shade(L.bg, 0.86)));
    c.fillStyle = gr; c.fillRect(0, y0, VW, y1 - y0);
    for (let i = 0; i < (y1 - y0) * 1.2; i++) {
      circ(c, hash(i + y0 * 7) * VW, y0 + hash(i * 3 + y0) * (y1 - y0), 0.35 + hash(i * 5) * 0.45, rgb(L.dot, 0.7));
    }
  }
  // Soft wavy boundaries between layers
  for (const [y, col] of [[SOIL_END, 'rgba(40,20,6,0.35)'], [CLAY_END, 'rgba(20,8,30,0.4)']]) {
    c.beginPath(); c.moveTo(0, y);
    for (let x = 0; x <= VW; x += 5) c.lineTo(x, y + Math.sin(x * 0.18) * 0.8);
    c.lineWidth = 0.8; c.strokeStyle = col; c.stroke();
  }
  // Clay pebbles and crystal clusters
  for (let i = 0; i < 16; i++) ell(c, hash(i * 9 + 1) * VW, SOIL_END + 4 + hash(i * 5 + 2) * 28, 1.2, 0.7, 'rgba(214,140,80,0.45)', hash(i) * 3);
  for (let i = 0; i < 9; i++) {
    const x = 6 + hash(i * 13 + 4) * (VW - 12), y = CLAY_END + 9 + hash(i * 7 + 5) * 26;
    for (const [dx, h, w] of [[-1.6, 4, 1.4], [0, 6, 1.8], [1.8, 3.5, 1.3]]) {
      c.beginPath();
      c.moveTo(x + dx - w, y); c.lineTo(x + dx - w * 0.6, y - h); c.lineTo(x + dx, y - h - 1.2);
      c.lineTo(x + dx + w * 0.6, y - h); c.lineTo(x + dx + w, y); c.closePath();
      c.fillStyle = 'rgba(150,110,240,0.6)'; c.fill();
      line(c, x + dx - w * 0.2, y - 0.5, x + dx - w * 0.2, y - h + 0.3, 0.35, 'rgba(230,215,255,0.6)');
    }
  }
  // Depth not yet unlocked: darkened, with a dashed line
  const lim = depthLimit() + 5;
  if (!S.research.crystalEx) {
    c.fillStyle = 'rgba(0,0,0,0.38)'; c.fillRect(0, lim, VW, VH - lim);
    c.setLineDash([2, 2]); line(c, 0, lim, VW, lim, 0.5, 'rgba(255,225,160,0.4)'); c.setLineDash([]);
  }

  // Tunnels: shadow, body, then a lighter floor stripe
  c.lineCap = 'round'; c.lineJoin = 'round';
  const pass = (w, colFn, off) => {
    for (const [a, b] of g.edges) {
      const na = g.nodes[a], nb = g.nodes[b];
      line(c, na.x + off, na.y + off, nb.x + off, nb.y + off, w, colFn(layerOf((na.y + nb.y) / 2)));
    }
  };
  pass(6.6, () => 'rgba(0,0,0,0.32)', 0.6);
  pass(5.6, L => rgb(LAYER_COL[L].tunnel), 0);
  pass(1.6, L => rgb(LAYER_COL[L].floor, 0.55), 0.9);
  g.nodes.forEach((n, i) => {
    if (i === QUEEN_NODE) return;
    const L = LAYER_COL[layerOf(n.y)];
    if (n.kind === 'room') {
      ell(c, n.x + 0.6, n.y + 0.8, 8.2, 5.6, 'rgba(0,0,0,0.3)');
      ell(c, n.x, n.y, 8, 5.4, rgb(L.tunnel));
      ell(c, n.x, n.y + 2, 6.4, 2.6, rgb(L.floor, 0.5));
    } else {
      circ(c, n.x, n.y, 3, rgb(L.tunnel));
    }
  });
}

// ── Sprites (all drawn in world units, facing right) ──────────
function drawAntBody(c, col, opts) {
  const { leg = 0, big = false, scale = 1 } = opts || {};
  const base = rgb(col), dk = rgb(shade(col, 0.5)), hi = rgb(mix(col, [255, 255, 255], 0.45), 0.8);
  c.save(); c.scale(scale, scale);
  // Legs: three pairs swinging in a tripod gait
  c.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const bx = -0.6 + k * 1.2, sw = Math.sin(leg + k * 2.1) * 0.9;
    for (const s of [-1, 1]) {
      c.beginPath(); c.moveTo(bx, 0);
      c.quadraticCurveTo(bx, s * 2.2, bx - 1.2 + sw * s, s * 3.3);
      c.lineWidth = 0.42; c.strokeStyle = dk; c.stroke();
    }
  }
  ell(c, -4.6, 0, 3.1, 2.2, base);                       // abdomen
  ell(c, -5.2, -0.8, 1.3, 0.6, hi);
  circ(c, -1.5, 0, 0.75, dk);                             // waist
  ell(c, 0.4, 0, big ? 2 : 1.7, big ? 1.6 : 1.3, base);   // thorax
  circ(c, 3.3, 0, big ? 1.8 : 1.5, base);                 // head
  circ(c, 3.8, -0.5, 0.35, 'rgba(255,255,255,0.7)');
  // Antennae
  for (const s of [-1, 1]) {
    c.beginPath(); c.moveTo(4.2, s * 0.7); c.quadraticCurveTo(5.6, s * 0.6, 6.6, s * 2.4);
    c.lineWidth = 0.35; c.strokeStyle = dk; c.stroke();
  }
  c.restore();
}

function drawFoodShape(c, id, x, y, k) {
  k = k || 1;
  c.save(); c.translate(x, y); c.scale(k, k);
  const t = id === 'trophy' ? TROPHY : FOOD_TYPES.find(f => f.id === id) || FOOD_TYPES[0];
  switch (id) {
    case 'leaf':
      ell(c, 0, -1.6, 2.8, 1.5, t.col, -0.35);
      line(c, -2.2, -0.8, 2.2, -2.4, 0.3, t.hl); break;
    case 'berry':
      circ(c, -0.8, -1.4, 1.5, t.col); circ(c, 0.9, -1.2, 1.3, '#A01414');
      circ(c, -1.2, -2, 0.45, 'rgba(255,255,255,0.7)'); line(c, 0, -2.6, 0.3, -3.6, 0.35, '#2A5A18'); break;
    case 'sugar':
      rrect(c, -1.6, -3.2, 3.2, 3.2, 0.6, t.col); rrect(c, -1.2, -3, 1.2, 1, 0.3, '#FFFFFF'); break;
    case 'diamond':
      c.beginPath(); c.moveTo(0, -4.2); c.lineTo(2, -2); c.lineTo(0, 0.2); c.lineTo(-2, -2); c.closePath();
      c.fillStyle = t.col; c.fill(); line(c, -0.6, -3.2, -1.2, -2, 0.4, t.hl); break;
    case 'poison':
      c.fillStyle = '#E8D8F0'; c.fillRect(-0.6, -1.6, 1.2, 1.8);
      c.beginPath(); c.ellipse(0, -1.6, 2.6, 2, 0, Math.PI, 0); c.fillStyle = t.col; c.fill();
      circ(c, -1, -2.4, 0.4, '#F0D0FF'); circ(c, 0.9, -2.8, 0.35, '#F0D0FF'); break;
    case 'rot':
      ell(c, 0, -1.4, 2.6, 1.6, t.col); circ(c, -0.8, -2, 0.6, t.hl); circ(c, 1, -1.2, 0.5, '#3A2604');
      circ(c, 1.8, -4, 0.3, '#222'); circ(c, -1.4, -4.4, 0.3, '#222'); break;
    case 'trap':
      ell(c, 0, -1.4, 1.8, 1.8, 'rgba(214,140,20,0.9)'); circ(c, -0.6, -2, 0.5, '#FFE0A0');
      for (const a of [0, 1.1, 2.1, 3.1]) line(c, Math.cos(a) * 2, -1.4 + Math.sin(a) * 2, Math.cos(a) * 3.2, -1.4 + Math.sin(a) * 3.2, 0.25, 'rgba(230,180,60,0.7)');
      break;
    case 'wasp':
      ell(c, 0, -1.6, 2.4, 2, '#E8C800');
      for (const dx of [-1, 0.3]) { c.fillStyle = '#222'; c.fillRect(dx, -3.4, 0.6, 3.6); }
      circ(c, 0, -1, 0.45, '#222'); break;
    case 'apple':
      circ(c, 0, -3, 3.4, t.col); circ(c, -1.2, -4.2, 1, 'rgba(255,200,180,0.7)');
      line(c, 0, -6.2, 0.5, -7.6, 0.5, '#4A2A10'); ell(c, 1.6, -7, 1.3, 0.6, '#4CA030', -0.4); break;
    case 'grasshopper':
      ell(c, 0, -1.6, 4.4, 1.5, t.col); circ(c, 4.2, -1.9, 1.3, t.col); circ(c, 4.6, -2.3, 0.35, '#111');
      line(c, -1, -2.6, -3.6, -5.2, 0.55, t.col); line(c, -3.6, -5.2, -5.6, -1, 0.5, t.col);
      ell(c, -1, -2.6, 3.4, 0.9, t.hl, -0.15); break;
    case 'trophy':
      ell(c, 0, -1.8, 3, 2.2, t.col); ell(c, -0.8, -2.6, 1.2, 0.6, t.hl);
      line(c, 2.4, -1.4, 4.2, -1.4, 0.8, '#F4ECD8'); circ(c, 4.4, -1.8, 0.55, '#F4ECD8'); circ(c, 4.4, -1, 0.55, '#F4ECD8');
      break;
  }
  c.restore();
}

function drawAnt(c, a) {
  const col = a.role === 'worker' ? WORKER_COL : ROLES[a.role].col;
  const body = a.role === 'worker' ? col : mix(col, [60, 34, 14], 0.45);
  c.save(); c.translate(a.x, a.y); if (a.facing < 0) c.scale(-1, 1);
  const big = a.role === 'soldier' || a.role === 'builder';
  drawAntBody(c, body, { leg: a.leg, big });
  if (a.role !== 'worker') ell(c, -4.4, 0, 1, 2.05, rgb(col));     // role band
  if (a.resting) { ell(c, -4.8, 0, 3.5, 2.6, 'rgba(236,170,40,0.75)'); ell(c, -5.6, -1, 1.2, 0.6, 'rgba(255,236,170,0.8)'); }
  if (a.role === 'soldier') { line(c, 4.6, -0.8, 5.8, -0.2, 0.5, rgb(shade(body, 0.5))); line(c, 4.6, 0.8, 5.8, 0.2, 0.5, rgb(shade(body, 0.5))); }
  if (a.role === 'builder') ell(c, 0.6, -2, 1.3, 0.8, '#B88A50');
  if (a.role === 'nurse') ell(c, -1, -2.2, 0.9, 0.7, '#FFF4DC');
  if (a.role === 'farmer') ell(c, 0.6, -2.1, 1.1, 0.6, '#5CD04A', -0.4);
  if (a.carry > 0) {
    const piece = a.carryType === 'apple' || a.carryType === 'grasshopper';
    drawFoodShape(c, a.carryType || 'leaf', 6.4, 1.2, piece ? 0.45 : 0.75);
  }
  c.restore();
  if (a.role === 'soldier') {
    const f = Math.max(0, a.hp / a.maxHp);
    rrect(c, a.x - 3.5, a.y - 5.2, 7, 1, 0.5, 'rgba(0,0,0,0.55)');
    rrect(c, a.x - 3.5, a.y - 5.2, Math.max(0.8, 7 * f), 1, 0.5, f > 0.5 ? '#5CE05C' : f > 0.25 ? '#E8C838' : '#E84838');
  }
  if (a.frozen > 0) ell(c, a.x, a.y, 5, 3.2, 'rgba(255,196,70,0.45)');
}

function drawQueen(c, qx, qy, t) {
  c.save(); c.translate(qx, qy);
  drawAntBody(c, [214, 150, 30], { leg: t * 0.4, big: true, scale: 1.5 });
  // Striped royal abdomen and a crown
  for (const dx of [-8, -6.2]) ell(c, dx, 0, 0.55, 3, 'rgba(255,214,90,0.75)');
  c.beginPath(); c.moveTo(3.3, -2.2); c.lineTo(3.8, -4.4); c.lineTo(4.8, -3); c.lineTo(5.6, -4.8); c.lineTo(6.2, -3); c.lineTo(7, -4.4); c.lineTo(7.2, -2.2); c.closePath();
  c.fillStyle = '#FFE14A'; c.fill();
  circ(c, 5.6, -4.6, 0.45, '#FF5050');
  ell(c, 1, 0, 9, 4, `rgba(255,220,80,${(Math.sin(t * 2) * 0.3 + 0.7) * 0.08})`);
  c.restore();
}

function drawEnemy(c, e) {
  c.save(); c.translate(e.x, e.y); if (e.facing < 0) c.scale(-1, 1);
  if (e.type === 'beetle') {
    c.lineCap = 'round';
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) line(c, -2 + k * 2, 0, -2.6 + k * 2 + Math.sin(e.leg + k) * 0.8, s * 3.8, 0.5, '#123A0A');
    ell(c, -0.5, 0, 5.2, 3.4, '#1E7A10');
    line(c, -5.4, 0, 4.4, 0, 0.35, '#0E4008');
    ell(c, -1.5, -1.5, 2, 0.9, 'rgba(160,240,110,0.45)');
    circ(c, 5, 0, 1.8, '#145A0A'); circ(c, 5.6, -0.6, 0.45, '#FFE840');
  } else if (e.type === 'wasp') {
    const flap = Math.sin(e.leg * 3) * 0.6;
    ell(c, -0.5, -3 - flap, 3.2, 1.4, 'rgba(210,235,255,0.7)', -0.3);
    ell(c, -3, 0, 3, 1.8, '#F0C800');
    for (const dx of [-4.3, -2.7]) ell(c, dx, 0, 0.45, 1.75, '#1A1A1A');
    ell(c, 0.6, 0, 1.4, 1.2, '#2A2A2A'); circ(c, 2.6, 0, 1.3, '#F0C800'); circ(c, 3.1, -0.4, 0.35, '#000');
    line(c, -6, 0, -7.2, 0.6, 0.5, '#806000');
  } else if (e.type === 'thief') {
    c.lineCap = 'round';
    for (let k = 0; k < 3; k++) line(c, -2 + k * 2, 1.5, -2.4 + k * 2 + Math.sin(e.leg + k) * 0.8, 3.2, 0.5, '#3A3A44');
    ell(c, -1, 0, 4.4, 2.6, '#74747E'); ell(c, -1.6, -1.2, 2.4, 0.8, 'rgba(210,210,225,0.5)');
    circ(c, 3.8, 0, 1.7, '#3A3A44'); ell(c, 4, -0.4, 1.2, 0.45, '#111'); circ(c, 4.4, -0.4, 0.25, '#FFF');
    if (e.carrying) drawFoodShape(c, e.carrying.type.id, -2, -2.4, 0.8);
  } else {
    drawAntBody(c, [176, 30, 24], { leg: e.leg });
  }
  if (e.hitT > 0) ell(c, 0, 0, 5.5, 3.5, 'rgba(255,255,255,0.45)');
  c.restore();
  if (e.hp < e.maxHp) {
    const f = Math.max(0, e.hp / e.maxHp);
    rrect(c, e.x - 4, e.y - 6.4, 8, 1, 0.5, 'rgba(0,0,0,0.55)');
    rrect(c, e.x - 4, e.y - 6.4, Math.max(0.8, 8 * f), 1, 0.5, '#FF4040');
  }
}

function drawFood(c, f) {
  const stale = !f.trophy && f.age > FOOD_STALE;
  if (stale) c.globalAlpha = 0.55;
  const k = f.type.pile ? 0.55 + 0.45 * f.portions / f.type.pile : 1;   // piles shrink as they're eaten
  drawFoodShape(c, f.trophy ? 'trophy' : f.type.id, f.x, f.y + 1, k);
  if (f.type.pile) {
    c.font = `700 4.2px ${FONT}`; c.textAlign = 'center';
    c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.strokeText('×' + f.portions, f.x, f.y - 8);
    c.fillStyle = '#FFFFFF'; c.fillText('×' + f.portions, f.x, f.y - 8); c.textAlign = 'left';
  }
  if (stale) c.globalAlpha = 1;
  if (f.trophy) circ(c, f.x, f.y - 5 - Math.sin(Date.now() / 250) * 0.6, 0.6, 'rgba(255,224,90,0.9)');
  if (f.flagged) {   // skull warning placed by scouts
    circ(c, f.x, f.y - 6.5, 1.7, '#FFFFFF'); rrect(c, f.x - 1, f.y - 5.4, 2, 1.2, 0.3, '#FFFFFF');
    circ(c, f.x - 0.6, f.y - 6.6, 0.45, '#111'); circ(c, f.x + 0.6, f.y - 6.6, 0.45, '#111');
  }
}

function drawChamber(c, n, type, ts, i) {
  const ch = CHAMBERS[type];
  const pulse = Math.sin(ts / 600 + i) * 0.15 + 0.6;
  ell(c, n.x, n.y, 8, 5.4, rgb(ch.col, 0.3));
  c.beginPath(); c.ellipse(n.x, n.y, 8.3, 5.7, 0, 0, Math.PI * 2);
  c.lineWidth = 0.6; c.strokeStyle = rgb(ch.col, pulse); c.stroke();
  c.font = `5.5px ${'system-ui,"Segoe UI Emoji","Apple Color Emoji",sans-serif'}`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(ch.icon, n.x, n.y + 0.3);
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  if (type === 'fungus' && Math.random() < 0.05 && ants.some(a => a.role === 'farmer' && a.atPost && a.postNode === i)) {
    particles.push({ x: n.x + (Math.random() * 10 - 5), y: n.y - 2, vx: 0, vy: -4, t: 0.6, col: '120,230,90' });
  }
}

// ── Main world render ─────────────────────────────────────────
let grassSeeds = null;

function renderWorld(ts) {
  const c = dctx, L = dayLight();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  if (fullscreen || !IS_ELECTRON) { c.fillStyle = '#0B0812'; c.fillRect(0, 0, canvas.width, canvas.height); }
  const px = SCALE * DPR;
  c.setTransform(px, 0, 0, px, gameOX * DPR, gameOY * DPR);
  c.save();
  c.beginPath(); c.roundRect(0, 0, VW, VH, IS_ELECTRON && !fullscreen ? 4 : 2); c.clip();

  // Sky
  const top = mix(SKY.nightTop, SKY.dayTop, L), bot = mix(SKY.nightBot, SKY.dayBot, L);
  const glow = 1 - Math.abs(2 * L - 1);
  const sky = c.createLinearGradient(0, 0, 0, SURFACE_Y);
  sky.addColorStop(0, rgb(top)); sky.addColorStop(0.6, rgb(mix(top, bot, 0.6)));
  sky.addColorStop(1, rgb(glow > 0 ? mix(bot, SKY.glow, glow * 0.7) : bot));
  c.fillStyle = sky; c.fillRect(0, 0, VW, SURFACE_Y);
  if (L < 1) {
    for (let i = 0; i < 40; i++) {
      const tw = 0.6 + 0.4 * Math.sin(ts / 700 + i * 3);
      circ(c, hash(i) * VW, hash(i + 50) * (SURFACE_Y - 8), 0.25 + hash(i + 3) * 0.3, `rgba(255,255,240,${(1 - L) * tw * 0.9})`);
    }
  }
  const P = DAY_PHASES;
  const glowDisc = (x, y, r, col, a) => {
    const gg = c.createRadialGradient(x, y, r * 0.5, x, y, r * 3);
    gg.addColorStop(0, `rgba(${col},${0.35 * a})`); gg.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = gg; c.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
  };
  if (S.clock < P.duskEnd) {
    const p = S.clock / P.duskEnd, sx = 8 + p * (VW - 16), sy = 30 - Math.sin(Math.PI * p) * 23;
    glowDisc(sx, sy, 3.2, '255,220,120', 1);
    circ(c, sx, sy, 3.2, '#FFE27A'); circ(c, sx - 0.8, sy - 0.8, 1.4, 'rgba(255,250,215,0.8)');
  }
  if (S.clock > P.dayEnd) {
    const p = (S.clock - P.dayEnd) / (DAY_LEN - P.dayEnd), mx = 8 + p * (VW - 16), my = 30 - Math.sin(Math.PI * p) * 23;
    const a = Math.min(1, (1 - L) * 1.2);
    glowDisc(mx, my, 2.8, '230,235,255', a);
    circ(c, mx, my, 2.8, `rgba(244,240,214,${a})`);
    circ(c, mx - 0.9, my - 0.6, 0.7, `rgba(206,200,176,${a})`); circ(c, mx + 1, my + 0.8, 0.5, `rgba(206,200,176,${a})`);
  }
  if (L > 0) {
    for (let i = 0; i < 3; i++) {
      const cx = ((ts / 1000 * (1.5 + i * 0.6) + hash(i + 9) * 200) % (VW + 40)) - 20, cy = 7 + i * 7;
      const a = 0.6 * L;
      ell(c, cx, cy, 6, 1.8, `rgba(255,255,255,${a})`); ell(c, cx + 2, cy - 1.4, 3.6, 1.8, `rgba(255,255,255,${a})`); ell(c, cx - 2.6, cy - 0.6, 2.6, 1.4, `rgba(255,255,255,${a})`);
    }
  }
  if (S.t.rain > 0) {
    for (let i = 0; i < 30; i++) {
      const rx = (hash(i) * VW + ts / 20) % VW, ry = (hash(i + 7) * SURFACE_Y + ts / 8) % SURFACE_Y;
      line(c, rx, ry, rx - 0.5, ry + 2.2, 0.3, 'rgba(180,205,255,0.6)');
    }
  }

  // Underground (cached at device resolution)
  renderStatic();
  c.drawImage(staticLayer, 0, 0, staticLayer.width / px, staticLayer.height / px);
  const g = S.graph;

  for (const k of Object.keys(g.blocked)) {
    const [a, b] = k.split('-').map(Number), na = g.nodes[a], nb = g.nodes[b];
    const mx = (na.x + nb.x) / 2, my = (na.y + nb.y) / 2;
    circ(c, mx - 1.2, my + 0.6, 2.2, '#5E4632'); circ(c, mx + 1.4, my - 0.2, 2, '#76604A'); circ(c, mx, my - 1.4, 1.5, '#8E7860');
  }
  if (S.dig.job) {
    const j = S.dig.job, p = g.nodes[j.parent];
    const end = { x: p.x + (j.x - p.x) * j.prog, y: p.y + (j.y - p.y) * j.prog };
    c.lineCap = 'round';
    line(c, p.x, p.y, end.x, end.y, 5.6, rgb(LAYER_COL[layerOf(j.y)].tunnel));
    c.setLineDash([1, 1.2]); line(c, end.x, end.y, j.x, j.y, 0.5, 'rgba(255,230,170,0.5)'); c.setLineDash([]);
  }
  for (const k of Object.keys(S.chambers)) drawChamber(c, g.nodes[+k], S.chambers[k], ts, +k);

  // Queen chamber
  const q = g.nodes[QUEEN_NODE], qw = QUEEN_ROOM.w, qh = QUEEN_ROOM.h;
  rrect(c, q.x - qw / 2 - 1.5, q.y - qh / 2 - 1.5, qw + 3, qh + 3, 8, 'rgba(20,10,4,0.9)');
  const qg = c.createLinearGradient(0, q.y - qh / 2, 0, q.y + qh / 2);
  qg.addColorStop(0, '#3A2210'); qg.addColorStop(1, '#5A3818');
  rrect(c, q.x - qw / 2, q.y - qh / 2, qw, qh, 7, qg);
  const eggs = S.queen.eggs;
  for (let i = 0; i < eggs.length && i < 12; i++) {
    ell(c, q.x - 19 + (i % 6) * 3, q.y + 4 + Math.floor(i / 6) * 2.4, 1, 1.3, eggs[i] < 2 ? '#FFFFFF' : 'rgba(255,240,205,0.9)');
  }
  drawQueen(c, q.x + 6, q.y - 0.5, ts / 800);

  // Surface strip, exits and grass
  const gg = c.createLinearGradient(0, SURFACE_Y - 1, 0, SURFACE_Y + 4);
  gg.addColorStop(0, rgb(mix([46, 30, 12], [110, 74, 34], L))); gg.addColorStop(1, rgb(LAYER_COL.soil.bg));
  c.fillStyle = gg; c.fillRect(0, SURFACE_Y - 1, VW, 5);
  for (const e of GR.exits) {
    const n = g.nodes[e];
    ell(c, n.x, SURFACE_Y - 0.6, 5.5, 1.8, rgb(mix([66, 42, 16], [132, 92, 44], L)));
    ell(c, n.x, SURFACE_Y + 0.2, 2.8, 1.5, '#140A04');
  }
  if (!grassSeeds) { grassSeeds = []; for (let x = 0.5; x < VW; x += 1.3) grassSeeds.push({ x, h: 2 + hash(x * 3) * 3, s: hash(x + 99) }); }
  const gc = [mix(GRASS.night[0], GRASS.day[0], L), mix(GRASS.night[1], GRASS.day[1], L)];
  c.lineCap = 'round';
  for (const s of grassSeeds) {
    if (GR.exits.some(e => Math.abs(g.nodes[e].x - s.x) < 5)) continue;
    const wave = Math.sin(ts / 1100 + s.x * 0.22) * 0.8;
    c.beginPath(); c.moveTo(s.x, SURFACE_Y);
    c.quadraticCurveTo(s.x + wave * 0.3, SURFACE_Y - s.h * 0.6, s.x + wave, SURFACE_Y - s.h);
    c.lineWidth = 0.55; c.strokeStyle = rgb(s.s > 0.5 ? gc[1] : gc[0]); c.stroke();
  }

  if (S.t.aphid > 0) {
    for (let i = 0; i < 4; i++) {
      const ax = 20 + i * 28 + Math.sin(ts / 900 + i) * 3;
      ell(c, ax, WALK_Y - 2.5, 1.8, 1.2, '#9AE66A'); circ(c, ax + 1.4, WALK_Y - 2.8, 0.7, '#C8FF9C');
    }
  }

  // Boot stomp warning and impact
  if (pendingEvent && pendingEvent.def.aimed) {
    const k = 1 - pendingEvent.t / 5, w = 6 + k * 8;
    ell(c, pendingEvent.x, WALK_Y + 0.5, w, 1.8, `rgba(0,0,0,${0.15 + k * 0.35})`);
    c.setLineDash([1.5, 1]);
    c.beginPath(); c.ellipse(pendingEvent.x, WALK_Y + 0.5, 12, 2.4, 0, 0, Math.PI * 2);
    c.lineWidth = 0.5; c.strokeStyle = `rgba(255,70,50,${0.5 + 0.4 * Math.sin(ts / 90)})`; c.stroke(); c.setLineDash([]);
  }
  if (stompFx) {
    rrect(c, stompFx.x - 12, WALK_Y - 16, 22, 15, 3, '#3E2E1E');
    rrect(c, stompFx.x - 12, WALK_Y - 4, 25, 4, 2, '#2A1E12');
  }

  for (const f of foods) drawFood(c, f);
  for (const e of enemies) drawEnemy(c, e);
  for (const a of ants) if (a.expPhase !== 'away' || a.task !== 'expedition') drawAnt(c, a);
  for (const p of particles) circ(c, p.x, p.y, 0.5, `rgba(${p.col},${Math.min(1, p.t * 2)})`);

  if (L < 1) { c.fillStyle = `rgba(10,16,48,${(1 - L) * 0.25})`; c.fillRect(0, SURFACE_Y - 9, VW, 13); }
  if (S.t.poison > 0) { c.fillStyle = 'rgba(120,30,160,0.10)'; c.fillRect(0, 0, VW, VH); }
  c.restore();
}
