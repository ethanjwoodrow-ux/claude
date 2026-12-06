'use strict';
// ── HUD ───────────────────────────────────────────────────────
// Drawn natively on the window canvas for crisp text. Every clickable control
// is one entry in HUD_BUTTONS, used for both drawing and hit-testing, so the
// two can never drift apart. Sizes scale with `hs` in fullscreen.

let gameOX = 0, gameOY = 0, gameDS = 2, resetArmedUntil = 0;
const FONT = '"Courier New",monospace';

function hudLayout() {
  const hs = Math.max(1, gameDS / 2);
  return { ox: gameOX, oy: gameOY, gw: VW * gameDS, gh: VH * gameDS, hs };
}

function blitAndHud() {
  dctx.clearRect(0, 0, canvas.width, canvas.height);
  const ds = SCALE >= 1 ? Math.floor(SCALE) : SCALE;
  gameDS = ds;
  gameOX = Math.floor((canvas.width - VW * ds) / 2);
  gameOY = Math.floor((canvas.height - VH * ds) / 2);
  if (fullscreen || !IS_ELECTRON) { dctx.fillStyle = '#05030A'; dctx.fillRect(0, 0, canvas.width, canvas.height); }
  dctx.imageSmoothingEnabled = false;
  dctx.drawImage(vc, 0, 0, VW, VH, gameOX, gameOY, VW * ds, VH * ds);
  renderHUD();
}

function font(px, bold) { return `${bold ? 'bold ' : ''}${Math.round(px)}px ${FONT}`; }

function drawBtn(d, r, bg, border, label, col, px) {
  const [x, y, w, h] = r;
  d.fillStyle = bg; d.fillRect(x, y, w, h);
  d.strokeStyle = border; d.lineWidth = 1; d.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  d.fillStyle = col; d.font = font(px, true); d.textAlign = 'center'; d.textBaseline = 'middle';
  d.fillText(label, x + w / 2, y + h / 2 + 0.5);
  d.textAlign = 'left'; d.textBaseline = 'alphabetic';
}

const RJ_POWERS = [
  { id: 'frenzy', label: '⚡FRENZY', cost: 3, col: '#B09000', tip: '⚡ Frenzy! Ants ×2 speed for 30s',
    use() { S.t.frenzy = 30; } },
  { id: 'remedy', label: '💊REMEDY', cost: 2, col: '#7A3AB0', tip: '💊 Royal remedy: soldiers healed, poison & traps cured',
    use() { for (const a of ants) { a.hp = a.maxHp; a.frozen = 0; } S.t.poison = 0; } },
  { id: 'feast', label: '🍎FEAST', cost: 1, col: '#208040', tip: '🍎 Feast: 6 fresh food items appear',
    use() { for (let i = 0; i < 6; i++) spawnFood(true); } },
];

const HUD_BUTTONS = [
  { id: 'fullscreen', rect: L => [L.ox + L.gw - 24 * L.hs, L.oy + 4 * L.hs, 20 * L.hs, 16 * L.hs],
    draw(d, r, L) { drawBtn(d, r, 'rgba(50,70,110,0.9)', '#6090CC', (fullscreen || document.fullscreenElement) ? '⊠' : '⊞', '#A0C8FF', 11 * L.hs); },
    click() { toggleFullscreen(); } },
  { id: 'reset', rect: L => [L.ox + L.gw - 46 * L.hs, L.oy + 4 * L.hs, 20 * L.hs, 16 * L.hs],
    draw(d, r, L) { const armed = Date.now() < resetArmedUntil; drawBtn(d, r, armed ? 'rgba(200,30,30,0.95)' : 'rgba(80,20,20,0.85)', 'rgba(200,60,60,0.7)', armed ? '!' : '↺', '#FFB0B0', 11 * L.hs); },
    click() {   // tap twice within 3s to reset (confirm() is unavailable in sandboxed pages)
      if (Date.now() < resetArmedUntil) { hardReset(); return; }
      resetArmedUntil = Date.now() + 3000; showToast('↺ Tap reset again within 3s to wipe ALL progress');
    } },
  { id: 'mode', rect: L => [L.ox + 4 * L.hs, L.oy + L.gh - 20 * L.hs, 62 * L.hs, 15 * L.hs],
    draw(d, r, L) { const m = MODES[S.mode]; drawBtn(d, r, m.col + 'DD', '#FFFFFF55', `${m.icon} ${m.name}`, '#FFF', 7.5 * L.hs); },
    click() { S.mode = MODE_ORDER[(MODE_ORDER.indexOf(S.mode) + 1) % MODE_ORDER.length]; showToast(MODES[S.mode].tip); } },
  { id: 'migrate', visible: () => canMigrate(),
    rect: L => [L.ox + L.gw / 2 - 45 * L.hs, L.oy + L.gh - 44 * L.hs, 90 * L.hs, 16 * L.hs],
    draw(d, r, L) {
      const glow = 0.75 + 0.25 * Math.sin(Date.now() / 250);
      drawBtn(d, r, `rgba(248,204,24,${glow})`, '#FFF4B0', '✨ MIGRATE', '#1A0800', 9 * L.hs);
    },
    click() { openMigrate(); } },
  ...RJ_POWERS.map((p, k) => ({
    id: p.id,
    rect: L => [L.ox + L.gw - 50 * L.hs, L.oy + L.gh - (20 + k * 17) * L.hs, 46 * L.hs, 14 * L.hs],
    draw(d, r, L) {
      const ok = S.rj >= p.cost;
      drawBtn(d, r, ok ? p.col + 'CC' : 'rgba(30,16,8,0.7)', ok ? '#FFFFFF44' : '#40281888', `${p.label} ${p.cost}`, ok ? '#FFF' : '#7A5A40', 6.5 * L.hs);
    },
    click() {
      if (S.rj < p.cost) { showToast(`Need ${p.cost} Royal Jelly`); return; }
      S.rj -= p.cost; p.use(); showToast(p.tip);
    },
  })),
];

function clockLabel() {
  const h = (6 + S.clock / DAY_LEN * 24) % 24;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60 / 10) * 10;
  return `${dayLight() >= 0.5 ? '☀' : '🌙'} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function renderHUD() {
  const d = dctx, L = hudLayout(), { ox, oy, gw, gh, hs } = L;

  // Top bar
  d.fillStyle = 'rgba(0,0,0,0.62)'; d.fillRect(ox, oy, gw, 29 * hs);
  const title = COLONY_TITLES[Math.min(COLONY_TITLES.length - 1, S.prestige)] + (S.prestige ? ' ' + '★'.repeat(Math.min(5, S.prestige)) : '');
  d.font = font(10 * hs, true); d.fillStyle = '#F8CC18'; d.fillText(title, ox + 5 * hs, oy + 12 * hs);
  d.font = font(8 * hs, true); d.fillStyle = '#D8E0FF'; d.textAlign = 'right';
  d.fillText(clockLabel(), ox + gw - 50 * hs, oy + 12 * hs); d.textAlign = 'left';

  const rate = S.rateEst > 0.05 ? ` +${S.rateEst.toFixed(1)}/s` : '';
  let line = `🍎${fmt(S.food)}${rate}  💜${S.rj}  🐜${S.ants}/${antCap()}`;
  if (S.clay || S.crystal || S.research.deepMine) line += `  🔶${S.clay} 🔷${S.crystal}`;
  d.font = font(8 * hs, true); d.fillStyle = '#E8C890'; d.fillText(line, ox + 5 * hs, oy + 24 * hs);

  // Progress bars: next egg (gold) and next migration (violet)
  const Q = S.queen;
  d.fillStyle = 'rgba(248,204,24,0.18)'; d.fillRect(ox, oy + 29 * hs, gw, 2 * hs);
  d.fillStyle = Q.waitingFood ? '#E06030' : '#F8CC18'; d.fillRect(ox, oy + 29 * hs, gw * Q.layT, 2 * hs);
  const mig = Math.min(1, S.runFood / prestigeThreshold());
  d.fillStyle = 'rgba(180,120,255,0.18)'; d.fillRect(ox, oy + 31 * hs, gw, 2 * hs);
  d.fillStyle = mig >= 1 ? '#FFE060' : '#B080FF'; d.fillRect(ox, oy + 31 * hs, gw * mig, 2 * hs);

  // Status pills
  let px = ox + 4 * hs;
  const py = oy + 36 * hs;
  const pill = (text, bg) => {
    d.font = font(6.5 * hs, true);
    const w = d.measureText(text).width + 6 * hs;
    if (px + w > ox + gw - 4 * hs) return;
    d.fillStyle = bg; d.fillRect(px, py, w, 10 * hs);
    d.fillStyle = '#FFF'; d.fillText(text, px + 3 * hs, py + 7.5 * hs);
    px += w + 3 * hs;
  };
  const cap = S.ants + Q.eggs.length >= antCap();
  if (Q.waitingFood) pill(`👑 needs ${eggCost()}🍎`, 'rgba(160,60,20,0.85)');
  else if (cap) pill('👑 colony full', 'rgba(90,70,20,0.8)');
  else pill(`🥚 ${Math.ceil((1 - Q.layT) * layInterval())}s`, 'rgba(90,70,20,0.75)');
  pill(`🎯 ${Math.floor(mig * 100)}%`, 'rgba(90,50,150,0.75)');
  if (S.t.mult > 0) pill(`×2 ${Math.ceil(S.t.mult)}s`, 'rgba(200,150,20,0.9)');
  if (S.t.frenzy > 0) pill(`⚡${Math.ceil(S.t.frenzy)}s`, 'rgba(200,170,0,0.9)');
  if (S.t.rain > 0) pill(`🌧${Math.ceil(S.t.rain)}s`, 'rgba(60,100,220,0.85)');
  if (S.t.poison > 0) pill(`🍄${Math.ceil(S.t.poison)}s`, 'rgba(110,30,160,0.9)');
  if (S.t.drought > 0) pill(`☀️${Math.ceil(S.t.drought)}s`, 'rgba(170,110,20,0.9)');
  if (S.t.aphid > 0) pill(`🌱${Math.ceil(S.t.aphid)}s`, 'rgba(40,140,40,0.85)');
  if (S.dig.job || S.dig.queue) pill(`⛏${S.dig.job ? Math.floor(S.dig.job.prog * 100) + '%' : ''}${S.dig.queue ? '+' + S.dig.queue : ''}`, 'rgba(120,80,30,0.85)');

  for (const b of HUD_BUTTONS) {
    if (b.visible && !b.visible()) continue;
    b.draw(d, b.rect(L), L);
  }
}

function hudClick(cx, cy) {
  const L = hudLayout();
  for (let i = HUD_BUTTONS.length - 1; i >= 0; i--) {
    const b = HUD_BUTTONS[i];
    if (b.visible && !b.visible()) continue;
    const [x, y, w, h] = b.rect(L);
    if (cx >= x && cx <= x + w && cy >= y && cy <= y + h) { b.click(); return true; }
  }
  return false;
}

const IS_ELECTRON = /Electron/i.test(navigator.userAgent);

function toggleFullscreen() {
  if (!IS_ELECTRON) {   // browser / artifact: use the Fullscreen API
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    return;
  }
  fullscreen = !fullscreen;
  if (fullscreen) { window.moveTo(0, 0); window.resizeTo(screen.availWidth, screen.availHeight); }
  else { window.resizeTo(270, 340); window.moveTo(screen.availWidth - 280, screen.availHeight - 350); }
  setTimeout(resizeCanvas, 50);
}
