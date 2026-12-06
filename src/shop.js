'use strict';
// ── Shop UI ───────────────────────────────────────────────────
// Purchase rules live in economy.js; this file only renders and routes clicks.

let shopTab = 'upgrades';
let lastShopHtml = '';

function costHtml(c) {
  let s = `${fmt(c.food)}🍎`;
  if (c.clay) s += ` <span class="${S.clay >= c.clay ? '' : 'short'}">${c.clay}🔶</span>`;
  if (c.crystal) s += ` <span class="${S.crystal >= c.crystal ? '' : 'short'}">${c.crystal}🔷</span>`;
  return s;
}

function tabUpgrades() {
  let h = '<div class="grid2">';
  for (const u of UPGRADES) {
    const lv = S.upg[u.id], c = upgradeCost(u);
    const cls = !c ? 'card maxed' : canAfford(c) ? 'card' : 'card locked';
    h += `<button class="${cls}" data-act="upg" data-id="${u.id}">
      <span class="ic">${u.icon}</span><span class="nm">${u.name}</span>
      <span class="ds">${u.desc}</span><span class="lv">Lv ${lv}/${u.food.length}</span>
      <span class="ct">${c ? costHtml(c) : 'MAXED'}</span></button>`;
  }
  return h + '</div><div class="note">Levels 4–5 need 🔶 clay, level 6 needs 🔷 crystal — dig deep to find them.</div>';
}

function tabColony() {
  const layer = S.research.crystalEx ? 'crystal' : S.research.deepMine ? 'clay' : 'soil';
  const dc = digCost();
  let digNote = `Next: ${S.dig.done % 4 === 3 ? '<b>room</b> (chamber slot)' : 'tunnel'} · depth: ${layer}`;
  if (S.dig.blocked) digNote = `<span class="short">No space at this depth — research deeper mining</span>`;
  const digger = S.roles.builder ? `${S.roles.builder} builder${S.roles.builder > 1 ? 's' : ''}` : '1 worker (slow — train builders)';
  const j = workerJobs();
  const jobs = [['🍎', j.foraging, 'foraging'], ['⛏️', j.digging, 'digging'], ['🥚', j.grooming, 'grooming eggs'],
    ['🍄', j.gardening, 'gardening'], ['🍯', j.resting, 'resting'], ['🧭', j.away, 'away']]
    .filter(x => x[1]).map(x => `${x[0]} ${x[1]} ${x[2]}`).join(' · ');
  let h = `<div class="row-info">🐜 ${workerCount()} workers · ${specialistCount()} specialists · cap ${antCap()}</div>`;
  h += `<div class="note">${jobs}</div>`;
  h += `<button class="row ${S.food >= dc ? '' : 'locked'}" data-act="dig"><span class="ic">⛏️</span>
    <span class="lbl"><span class="nm">DIG TUNNEL ${S.dig.queue || S.dig.job ? `(${(S.dig.job ? 1 : 0) + S.dig.queue} queued)` : ''}</span>
    <span class="ds">${digNote} · dug by ${digger}</span></span><span class="ct">${fmt(dc)}🍎</span></button>`;
  for (const r of ROLE_ORDER) {
    const R = ROLES[r], cap = roleCap(r), cost = trainCost(r);
    const ok = S.roles[r] < cap && workerCount() >= 2 && S.food >= cost;
    h += `<button class="row ${ok ? '' : 'locked'}" data-act="role" data-id="${r}"><span class="ic">${R.icon}</span>
      <span class="lbl"><span class="nm">${R.name} ${S.roles[r]}/${cap}</span><span class="ds">${R.desc}</span></span>
      <span class="ct">${S.roles[r] >= cap ? 'FULL' : fmt(cost) + '🍎'}</span></button>`;
  }
  return h + '<div class="note">Specialists are trained from your workers.</div>';
}

function tabChambers() {
  const free = freeRooms(false).length, freeDeep = freeRooms(true).length;
  let h = `<div class="row-info">🏠 Free rooms: ${free}${S.research.crystalEx ? ` (${freeDeep} in crystal)` : ''} — dig more from the COLONY tab</div>`;
  for (const t of CHAMBER_ORDER) {
    const ch = CHAMBERS[t], c = chamberCost(t), owned = chamberCount(t);
    const roomOk = ch.crystalOnly ? S.research.crystalEx && freeDeep > 0 : free > 0;
    const ok = roomOk && canAfford(c);
    h += `<button class="row ${ok ? '' : 'locked'}" data-act="chamber" data-id="${t}"><span class="ic">${ch.icon}</span>
      <span class="lbl"><span class="nm">${ch.name}${owned ? ' ×' + owned : ''}</span><span class="ds">${ch.desc}</span></span>
      <span class="ct">${costHtml(c)}</span></button>`;
  }
  return h;
}

function tabResearch() {
  let h = '';
  for (const r of RESEARCH) {
    const done = S.research[r.id];
    const locked = (r.needs && !S.research[r.needs]) || (r.needsPrestige && S.prestige < r.needsPrestige);
    const cls = done ? 'row done' : locked || S.rj < r.cost ? 'row locked' : 'row';
    h += `<button class="${cls}" data-act="res" data-id="${r.id}"><span class="ic">${r.icon}</span>
      <span class="lbl"><span class="nm">${r.name}</span><span class="ds">${r.desc}</span></span>
      <span class="ct rj">${done ? '✓' : r.cost + '💜'}</span></button>`;
  }
  return h + '<div class="note">Royal Jelly comes from food milestones, Royal Cells and lucky events.</div>';
}

function refreshShop(force) {
  const shop = document.getElementById('shop');
  if (!force && !shop.classList.contains('open')) return;
  document.getElementById('shop-title').textContent = COLONY_TITLES[Math.min(COLONY_TITLES.length - 1, S.prestige)] + (S.prestige ? ' ' + '★'.repeat(Math.min(5, S.prestige)) : '');
  document.getElementById('shop-food').textContent = `🍎 ${fmt(S.food)}`;
  document.getElementById('shop-rj').textContent = `💜 ${S.rj}`;
  document.getElementById('shop-shards').textContent = `🔶 ${S.clay}  🔷 ${S.crystal}`;
  const html = shopTab === 'upgrades' ? tabUpgrades() : shopTab === 'colony' ? tabColony()
    : shopTab === 'chambers' ? tabChambers() : tabResearch();
  if (html !== lastShopHtml) { document.getElementById('tab-content').innerHTML = html; lastShopHtml = html; }
}

function shopAction(act, id) {
  let err = null, ok = '';
  if (act === 'upg') { err = buyUpgrade(id); ok = `${UPGRADES.find(u => u.id === id).name} upgraded!`; }
  else if (act === 'dig') { err = buyDig(); ok = '⛏️ Dig queued'; }
  else if (act === 'role') { err = trainRole(id); ok = `${ROLES[id].icon} ${ROLES[id].name} trained`; }
  else if (act === 'chamber') { err = buildChamber(id); ok = `${CHAMBERS[id].icon} ${CHAMBERS[id].name} built`; }
  else if (act === 'res') { if (S.research[id]) return; err = buyResearch(id); ok = '🔬 Research complete!'; }
  showToast(err ? '✋ ' + err : ok);
  refreshShop(true);
}

// Testing helpers in the shop's Dev tools section.
const DEV_GRANTS = {
  clay:     ['+200 clay', () => { S.clay += 200; }],
  crystal:  ['+200 crystal', () => { S.crystal += 200; }],
  food:     ['+10k food', () => { S.food += 10000; }],
  rj:       ['+10 Royal Jelly', () => { S.rj += 10; }],
  research: ['All research unlocked', () => { for (const r of RESEARCH) S.research[r.id] = true; S.dig.blocked = false; }],
};
function devGrant(id) {
  const g = DEV_GRANTS[id];
  if (!g) return;
  g[1](); saveState();
  showToast('🧪 ' + g[0]);
  refreshShop(true);
}

function initInput() {
  canvas.addEventListener('click', e => { hudClick(e.clientX, e.clientY); });
  document.getElementById('shop-btn').addEventListener('click', () => {
    document.getElementById('shop').classList.toggle('open'); refreshShop(true);
  });
  document.getElementById('shop-close').addEventListener('click', () => document.getElementById('shop').classList.remove('open'));
  document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => {
    shopTab = b.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(x => x.classList.toggle('active', x === b));
    refreshShop(true);
  }));
  document.getElementById('tab-content').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b) shopAction(b.dataset.act, b.dataset.id);
  });
  document.getElementById('migrate-yes').addEventListener('click', chooseDoctrine);
  document.getElementById('migrate-no').addEventListener('click', () => document.getElementById('prestige-overlay').classList.remove('show'));
  document.getElementById('doctrine-choices').addEventListener('click', e => {
    const b = e.target.closest('[data-doc]');
    if (b) applyMigration(b.dataset.doc);
  });
  document.getElementById('dev-tools').addEventListener('click', e => {
    const b = e.target.closest('[data-dev]');
    if (b) devGrant(b.dataset.dev);
  });
  document.getElementById('evt-box').addEventListener('click', () => { document.getElementById('evt-overlay').className = ''; });
}
