'use strict';
// ── HUD ───────────────────────────────────────────────────────
// Drawn on the window canvas in CSS pixels with a plain sans-serif font.
// Every clickable control is one entry in HUD_BUTTONS, used for both drawing
// and hit-testing. All sizes multiply by `hs`, which grows in fullscreen.

let gameOX = 0, gameOY = 0, gameDS = 2, resetArmedUntil = 0;
const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

function hudLayout() {
  const hs = Math.max(1, gameDS / BASE_SCALE);
  return { ox: gameOX, oy: gameOY, gw: VW * gameDS, gh: VH * gameDS, hs };
}

function blitAndHud() {
  dctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  renderHUD();
}

function font(px, weight) { return `${weight || 600} ${Math.round(px * 10) / 10}px ${FONT}`; }

function drawBtn(d, r, bg, label, col, px, border) {
  const [x, y, w, h] = r;
  d.beginPath(); d.roundRect(x, y, w, h, Math.min(8, h / 2.4)); d.fillStyle = bg; d.fill();
  if (border) { d.lineWidth = 1; d.strokeStyle = border; d.stroke(); }
  d.fillStyle = col; d.font = font(px, 650); d.textAlign = 'center'; d.textBaseline = 'middle';
  d.fillText(label, x + w / 2, y + h / 2 + 0.5);
  d.textAlign = 'left'; d.textBaseline = 'alphabetic';
}

const RJ_POWERS = [
  { id: 'frenzy', label: '⚡ Frenzy', cost: 3, col: 'rgba(176,138,0,0.92)', tip: '⚡ Frenzy! Ants move twice as fast for 30s',
    use() { S.t.frenzy = 30; } },
  { id: 'remedy', label: '💊 Remedy', cost: 2, col: 'rgba(118,58,176,0.92)', tip: '💊 Soldiers healed, poison and traps cured',
    use() { for (const a of ants) { a.hp = a.maxHp; a.frozen = 0; } S.t.poison = 0; } },
  { id: 'feast', label: '🍎 Feast', cost: 1, col: 'rgba(32,128,64,0.92)', tip: '🍎 Feast: 6 fresh food items appear',
    use() { for (let i = 0; i < 6; i++) spawnFood(true); } },
];

const HUD_BUTTONS = [
  { id: 'fullscreen', rect: L => [L.ox + L.gw - 30 * L.hs, L.oy + 6 * L.hs, 24 * L.hs, 22 * L.hs],
    draw(d, r, L) { drawBtn(d, r, 'rgba(60,84,130,0.9)', (fullscreen || document.fullscreenElement) ? '⤡' : '⤢', '#E4EEFF', 14 * L.hs); },
    click() { toggleFullscreen(); } },
  { id: 'reset', rect: L => [L.ox + L.gw - 58 * L.hs, L.oy + 6 * L.hs, 24 * L.hs, 22 * L.hs],
    draw(d, r, L) {
      const armed = Date.now() < resetArmedUntil;
      drawBtn(d, r, armed ? 'rgba(210,40,40,0.95)' : 'rgba(96,30,30,0.85)', armed ? '!' : '↺', '#FFD6D6', 14 * L.hs);
    },
    click() {   // tap twice within 3s (confirm() is unavailable in sandboxed pages)
      if (Date.now() < resetArmedUntil) { hardReset(); return; }
      resetArmedUntil = Date.now() + 3000; showToast('Tap ↺ again within 3s to wipe ALL progress');
    } },
  { id: 'mode', rect: L => [L.ox + 6 * L.hs, L.oy + L.gh - 30 * L.hs, 84 * L.hs, 24 * L.hs],
    draw(d, r, L) { const m = MODES[S.mode]; drawBtn(d, r, m.col + 'EE', `${m.icon} ${modeName(S.mode)}`, '#FFFFFF', 12 * L.hs, 'rgba(255,255,255,0.35)'); },
    click() { S.mode = MODE_ORDER[(MODE_ORDER.indexOf(S.mode) + 1) % MODE_ORDER.length]; showToast(MODES[S.mode].tip); } },
  { id: 'migrate', visible: () => canMigrate(),
    rect: L => [L.ox + L.gw / 2 - 60 * L.hs, L.oy + L.gh - 64 * L.hs, 120 * L.hs, 26 * L.hs],
    draw(d, r, L) {
      const glow = 0.82 + 0.18 * Math.sin(Date.now() / 250);
      drawBtn(d, r, `rgba(248,204,24,${glow})`, '✨ Migrate colony', '#2A1400', 12.5 * L.hs, '#FFF4B0');
    },
    click() { openMigrate(); } },
  ...RJ_POWERS.map((p, k) => ({
    id: p.id,
    rect: L => [L.ox + L.gw - 86 * L.hs, L.oy + L.gh - (30 + k * 27) * L.hs, 80 * L.hs, 24 * L.hs],
    draw(d, r, L) {
      const ok = S.rj >= p.cost;
      drawBtn(d, r, ok ? p.col : 'rgba(28,20,16,0.78)', `${p.label} · ${p.cost}`, ok ? '#FFFFFF' : '#9A8676', 11.5 * L.hs,
        ok ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.12)');
    },
    click() {
      if (S.rj < p.cost) { showToast(`Needs ${p.cost} Royal Jelly 💜`); return; }
      S.rj -= p.cost; p.use(); showToast(p.tip);
    },
  })),
];

function modeName(m) { const n = MODES[m].name; return n[0] + n.slice(1).toLowerCase(); }

function clockLabel() {
  const h = (6 + S.clock / DAY_LEN * 24) % 24;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10;
  return `${dayLight() >= 0.5 ? '☀️' : '🌙'} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function renderHUD() {
  const d = dctx, L = hudLayout(), { ox, oy, gw, gh, hs } = L;

  // Top panel
  const topH = 44 * hs;
  const tg = d.createLinearGradient(0, oy, 0, oy + topH);
  tg.addColorStop(0, 'rgba(8,6,14,0.82)'); tg.addColorStop(1, 'rgba(8,6,14,0.66)');
  d.fillStyle = tg; d.fillRect(ox, oy, gw, topH);

  d.textBaseline = 'alphabetic';
  d.font = font(16 * hs, 750); d.fillStyle = '#FFE27A';
  const foodTxt = `🍎 ${fmt(S.food)}`;
  d.fillText(foodTxt, ox + 8 * hs, oy + 21 * hs);
  if (S.rateEst > 0.05) {
    const fw = d.measureText(foodTxt).width;
    d.font = font(11.5 * hs, 600); d.fillStyle = '#9EE29E';
    d.fillText(`+${S.rateEst.toFixed(1)}/s`, ox + 8 * hs + fw + 6 * hs, oy + 21 * hs);
  }
  d.font = font(11.5 * hs, 600); d.fillStyle = '#DCE4FF'; d.textAlign = 'right';
  d.fillText(clockLabel(), ox + gw - 64 * hs, oy + 21 * hs); d.textAlign = 'left';

  let line = `💜 ${S.rj}    🐜 ${S.ants}/${antCap()}`;
  if (S.clay || S.crystal || S.research.deepMine) line += `    🔶 ${S.clay}  🔷 ${S.crystal}`;
  d.font = font(12.5 * hs, 600); d.fillStyle = '#F2E6D2';
  d.fillText(line, ox + 8 * hs, oy + 38 * hs);

  // Progress bars: next egg (gold) and next migration (violet)
  const Q = S.queen, barY = oy + topH, bh = 3 * hs;
  d.fillStyle = 'rgba(248,204,24,0.2)'; d.fillRect(ox, barY, gw, bh);
  d.fillStyle = Q.waitingFood ? '#F07040' : '#F8CC18'; d.fillRect(ox, barY, gw * Q.layT, bh);
  const mig = Math.min(1, S.runFood / prestigeThreshold());
  d.fillStyle = 'rgba(180,130,255,0.2)'; d.fillRect(ox, barY + bh, gw, bh);
  d.fillStyle = mig >= 1 ? '#FFE060' : '#B890FF'; d.fillRect(ox, barY + bh, gw * mig, bh);

  // Status pills
  let px = ox + 6 * hs;
  const py = barY + bh * 2 + 5 * hs, ph = 19 * hs;
  const pill = (text, bg) => {
    d.font = font(11 * hs, 600);
    const w = d.measureText(text).width + 12 * hs;
    if (px + w > ox + gw - 6 * hs) return;
    d.beginPath(); d.roundRect(px, py, w, ph, ph / 2); d.fillStyle = bg; d.fill();
    d.fillStyle = '#FFFFFF'; d.textBaseline = 'middle'; d.fillText(text, px + 6 * hs, py + ph / 2 + 0.5); d.textBaseline = 'alphabetic';
    px += w + 4 * hs;
  };
  const full = S.ants + Q.eggs.length >= antCap();
  if (Q.waitingFood) pill(`👑 Needs ${eggCost()} food`, 'rgba(170,64,24,0.9)');
  else if (full) pill('👑 Colony full', 'rgba(96,74,24,0.88)');
  else pill(`🥚 ${Math.ceil((1 - Q.layT) * layInterval())}s`, 'rgba(96,74,24,0.85)');
  pill(`🎯 ${Math.floor(mig * 100)}%`, 'rgba(96,56,160,0.85)');
  if (S.t.mult > 0) pill(`×2 ${Math.ceil(S.t.mult)}s`, 'rgba(206,154,20,0.92)');
  if (S.t.frenzy > 0) pill(`⚡ ${Math.ceil(S.t.frenzy)}s`, 'rgba(200,170,0,0.92)');
  if (S.t.rain > 0) pill(`🌧️ ${Math.ceil(S.t.rain)}s`, 'rgba(60,100,220,0.9)');
  if (S.t.poison > 0) pill(`🍄 ${Math.ceil(S.t.poison)}s`, 'rgba(112,32,164,0.92)');
  if (S.t.drought > 0) pill(`☀️ ${Math.ceil(S.t.drought)}s`, 'rgba(176,112,20,0.92)');
  if (S.t.aphid > 0) pill(`🌱 ${Math.ceil(S.t.aphid)}s`, 'rgba(40,140,40,0.9)');
  const away = expeditionAway();
  if (away) pill(`🧭 ${away} away`, 'rgba(40,110,130,0.9)');
  let pots = 0; for (const a of ants) if (a.resting) pots++;
  if (pots) pill(`🍯 +${(pots * HONEYPOT_RATE * foodMult()).toFixed(1)}/s`, 'rgba(150,100,20,0.88)');
  if (S.dig.job || S.dig.queue) pill(`⛏️ ${S.dig.job ? Math.floor(S.dig.job.prog * 100) + '%' : ''}${S.dig.queue ? ' +' + S.dig.queue : ''}`, 'rgba(126,84,32,0.9)');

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

function toggleFullscreen() {
  if (!IS_ELECTRON) {   // browser / artifact: use the Fullscreen API
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    return;
  }
  fullscreen = !fullscreen;
  if (fullscreen) { window.moveTo(0, 0); window.resizeTo(screen.availWidth, screen.availHeight); }
  else { window.resizeTo(320, 400); window.moveTo(screen.availWidth - 330, screen.availHeight - 410); }
  setTimeout(resizeCanvas, 50);
}
