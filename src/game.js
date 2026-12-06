'use strict';
// ── Food spots, particles ─────────────────────────────────────
let foods = [];
let particles = [];
const stats = { delivered: 0, trophies: 0, kills: 0, maxProgT: 0, wraps: 0, digs: 0 };

function pickFoodType(goodOnly) {
  const scouts = S.roles.scout;
  let total = 0;
  const w = FOOD_TYPES.map(t => {
    if (goodOnly && t.bad) return 0;
    const v = t.w * (t.rare ? 1 + 0.25 * scouts : 1);
    total += v; return v;
  });
  let r = Math.random() * total;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return FOOD_TYPES[i]; }
  return FOOD_TYPES[0];
}

function spawnFood(goodOnly) {
  let x = 0;
  for (let tries = 0; tries < 12; tries++) {
    x = 6 + Math.random() * (VW - 12);
    if (!foods.some(f => Math.abs(f.x - x) < 5)) break;
  }
  const type = pickFoodType(goodOnly);
  foods.push({ x, y: WALK_Y, type, age: 0, claim: 0, flagged: false, portions: type.pile || 1, reserved: 0 });
}
function regularFoodCount() { let n = 0; for (const f of foods) if (!f.trophy) n++; return n; }

function applyBadFood(f, ant) {
  switch (f.type.id) {
    case 'poison': S.t.poison = 10; showToast('🍄 Poison! Ants crawl for 10s'); break;
    case 'rot': { const l = loseFood(0.08); showToast(`🤢 Rotten food! −${fmt(l)} stored food`); break; }
    case 'trap': ant.frozen = 6; showToast('🕸️ An ant is stuck in a trap!'); break;
    case 'wasp': spawnEnemy('wasp', ant.x < VW / 2 ? -1 : 1); showToast('🐝 A wasp nest! Wasp incoming'); break;
  }
}

function spawnDust(x, y) {
  particles.push({ x, y, vx: (Math.random() - 0.5) * 8, vy: -Math.random() * 6, t: 0.5, col: '160,110,60' });
}
function spawnPuff(x, y) {
  for (let i = 0; i < 6; i++) particles.push({ x, y, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, t: 0.4, col: '230,220,200' });
}

// ── Events ────────────────────────────────────────────────────
// Bad events are telegraphed 5s ahead; each one has a counter-play.
const EVENTS = [
  { id: 'windfall', good: true, icon: '🍃', name: 'FOOD WINDFALL', desc: 'A gust drops fresh food on the surface!', w: 3,
    fn() { for (let i = 0; i < 5; i++) spawnFood(true); } },
  { id: 'royal', good: true, icon: '💜', name: 'ROYAL GIFT', desc: '+2 Royal Jelly!', w: 1.5,
    fn() { S.rj += 2; } },
  { id: 'butterfly', good: true, icon: '🦋', name: 'BUTTERFLY SWARM', desc: 'All food ×2 for 30s!', w: 2,
    fn() { S.t.mult += 30; } },
  { id: 'eggs', good: true, icon: '🥚', name: 'EGG CACHE', desc: 'Found eggs! Up to 3 free hatchlings.', w: 1.5,
    fn() { for (let i = 0; i < 3 && S.ants + S.queen.eggs.length < antCap(); i++) S.queen.eggs.push(EGG_HATCH); } },
  { id: 'aphid', good: true, icon: '🌱', name: 'APHID HERD', desc: 'Aphids graze nearby: +1.5 food/s for 60s.', w: 2,
    fn() { S.t.aphid = 60; } },

  { id: 'raid', icon: '⚔️', name: 'ANT RAID', desc: 'Enemy ants attack! Soldiers fight back.', w: 2, threat: true,
    fn() { const side = Math.random() < 0.5 ? -1 : 1; for (let i = 0; i < 3 + S.prestige + Math.floor(S.ants / 8); i++) { const e = spawnEnemy('ant', side); e.x -= e.dir * i * 9; } } },
  { id: 'beetle', icon: '🪲', name: 'BEETLE', desc: 'A tough beetle wanders in.', w: 1.5, threat: true,
    fn() { spawnEnemy('beetle'); } },
  { id: 'stomp', icon: '👢', name: 'BOOT STOMP', desc: 'A boot crushes ants on the surface!', w: 1.5, threat: true, aimed: true,
    fn(ev) { let n = 0; for (const a of ants.slice()) if (a.surf && Math.abs(a.x - ev.x) < 12) { killAnt(a); n++; }
             stompFx = { x: ev.x, t: 0.5 }; return n ? `${n} ant${n > 1 ? 's' : ''} crushed` : 'Everyone dodged!'; } },
  { id: 'rain', icon: '🌧️', name: 'RAINSTORM', desc: 'Ants slowed 20s and half the surface food washes away.', w: 1.5,
    fn() { S.t.rain = 20; const reg = foods.filter(f => !f.trophy); for (let i = 0; i < reg.length; i += 2) foods.splice(foods.indexOf(reg[i]), 1); } },
  { id: 'collapse', icon: '🪨', name: 'TUNNEL COLLAPSE', desc: 'A tunnel is blocked for 40s. Ants re-route; builders clear it faster.', w: 1.2,
    fn() { const k = graphPickCollapse(S.graph); if (!k) return 'The tunnels held!'; S.graph.blocked[k] = 40; graphRebuild(S.graph); } },
  { id: 'drought', icon: '☀️', name: 'DROUGHT', desc: 'Food spawns −60% for 60s.', w: 1,
    fn() { S.t.drought = 60; } },
  { id: 'thief', icon: '🦝', name: 'THIEVES', desc: 'Thieves steal food. Soldiers can catch them.', w: 1.2,
    fn() { for (let i = 0; i < 2 + Math.floor(S.ants / 20); i++) spawnEnemy('thief', i % 2 ? 1 : -1); } },
  { id: 'rot', icon: '🦠', name: 'MOULD', desc: 'Mould spoils 10% of stored food. Granaries protect it.', w: 1,
    fn() { const l = loseFood(0.10); return `−${fmt(l)} food spoiled`; } },
];

let pendingEvent = null, stompFx = null;

// Workers and scouts avoid the spot a telegraphed boot is about to land on.
function inStompZone(x) { return !!(pendingEvent && pendingEvent.def.aimed && Math.abs(x - pendingEvent.x) < 14); }

function triggerEvent() {
  const night = isNight();
  const pool = EVENTS.filter(e => e.good ? true : S.runFood > 150);   // grace period for new colonies
  let total = 0;
  const ws = pool.map(e => { const w = e.w * (e.good ? (night ? 0.8 : 1.2) : (night ? 1.25 : 0.85)); total += w; return w; });
  let r = Math.random() * total, def = pool[0];
  for (let i = 0; i < pool.length; i++) { r -= ws[i]; if (r <= 0) { def = pool[i]; break; } }
  if (def.good) { fireEvent({ def }); return; }
  pendingEvent = { def, t: 5, x: 15 + Math.random() * (VW - 30) };
}

function fireEvent(ev) {
  const note = ev.def.fn(ev);
  showEventCard(ev.def, note);
}

// ── Expeditions ───────────────────────────────────────────────
// Every 45s, if several workers have been resting a while, a group heads
// off-screen and comes back 30-60s later carrying food. Night returns are risky.
let expedition = null, expeditionT = 45;

function stepExpedition(dt) {
  if (expedition) {
    const ex = expedition;
    const members = ants.filter(a => a.exped === ex);
    if (!members.length) { expedition = null; return; }
    if (members.every(a => a.expPhase === 'away')) ex.t -= dt;
    if (ex.t > 0) return;
    let lost = 0;
    const night = isNight();
    for (const a of members) {
      if (night && Math.random() < 0.1) { killAnt(a); lost++; continue; }
      a.task = null; a.exped = null; a.expPhase = null; a.surf = true;
      a.x = ex.side < 0 ? -6 : VW + 6; a.y = WALK_Y;
      a.carry = 6 * carryMult(); a.carryType = 'berry';
    }
    const back = members.length - lost;
    showToast(`🧭 Expedition back: ${back} ant${back === 1 ? '' : 's'}${lost ? `, ${lost} lost in the dark` : ''}`);
    expedition = null; expeditionT = 45;
    return;
  }
  if ((expeditionT -= dt) > 0) return;
  expeditionT = 45;
  if (S.mode === 'defend' || threatActive()) return;
  const idle = ants.filter(a => a.role === 'worker' && a.resting && a.restT > 5);
  if (idle.length < 4) return;
  const n = Math.min(10, Math.floor(idle.length * 0.4));
  if (n < 2) return;
  const side = Math.random() < 0.5 ? -1 : 1;
  expedition = { side, t: 30 + Math.random() * 30, n };
  for (const a of idle.slice(0, n)) { a.leaveChore(); a.release(); a.task = 'expedition'; a.exped = expedition; a.expPhase = 'out'; }
  showToast(`🧭 ${n} idle ants set off on an expedition`);
}
function expeditionAway() { return expedition ? ants.filter(a => a.exped === expedition).length : 0; }

// ── Prestige ──────────────────────────────────────────────────
function canMigrate() { return S.runFood >= prestigeThreshold(); }

function openMigrate() {
  if (!canMigrate()) return;
  const next = PRESTIGE_BASE * Math.pow(PRESTIGE_GROWTH, S.prestige + 1);
  document.getElementById('prestige-text').innerHTML =
    `Start a new colony site. Food, upgrades, tunnels and chambers reset.<br><br>` +
    `<b>You keep:</b> research, Royal Jelly, doctrines, specialists (up to their caps)` +
    `${S.research.memory ? ', 25% of food' : ''}.<br>` +
    `<b>Bonus:</b> food ×${(S.permMult * PRESTIGE_MULT).toFixed(2)} (was ×${S.permMult.toFixed(2)})<br>` +
    `<b>Next migration at:</b> ${fmt(next)} food gathered`;
  document.getElementById('prestige-overlay').classList.add('show');
}

function chooseDoctrine() {
  document.getElementById('prestige-overlay').classList.remove('show');
  document.getElementById('doctrine-choices').innerHTML = DOCTRINES.map(d =>
    `<button class="doc-btn" data-doc="${d.id}"><b>${d.icon} ${d.name}${S.doctrines[d.id] ? ' ×' + (S.doctrines[d.id] + 1) : ''}</b>${d.desc}</button>`
  ).join('');
  document.getElementById('doctrine-overlay').classList.add('show');
}

function applyMigration(docId) {
  const old = S;
  S = defState();
  S.research = old.research; S.rj = old.rj; S.doctrines = old.doctrines;
  S.doctrines[docId] = (S.doctrines[docId] || 0) + 1;
  S.prestige = old.prestige + 1; S.permMult = old.permMult * PRESTIGE_MULT;
  S.lifetimeFood = old.lifetimeFood;
  S.food = old.research.memory ? Math.floor(old.food * 0.25) + 25 : 25;
  S.roles = old.roles;
  graphRebuild(S.graph);
  // Keep specialists up to their caps, always leaving at least 2 workers.
  let room = antCap() - 2;
  for (const r of ROLE_ORDER) { S.roles[r] = Math.max(0, Math.min(S.roles[r], roleCap(r), room)); room -= S.roles[r]; }
  S.ants = Math.min(antCap(), BASE_ANTS + specialistCount());
  ants = []; enemies = []; foods = []; particles = []; pendingEvent = null; expedition = null;
  syncAnts();
  document.getElementById('doctrine-overlay').classList.remove('show');
  saveState();
  showToast(`🌟 New colony! ${DOCTRINES.find(d => d.id === docId).name} — food ×${S.permMult.toFixed(2)}`);
}

// ── Simulation step ───────────────────────────────────────────
let rateWindow = { t: 0, food: 0 };

function step(dt) {
  // Clock and timers
  const before = S.clock;
  S.clock = (S.clock + dt) % DAY_LEN;
  if (S.clock < before) stats.wraps++;
  for (const k of ['mult', 'rain', 'drought', 'aphid', 'frenzy', 'poison']) if (S.t[k] > 0) S.t[k] = Math.max(0, S.t[k] - dt);
  if (stompFx && (stompFx.t -= dt) <= 0) stompFx = null;

  // Collapsed tunnels reopen; builders speed that up.
  let reopened = false;
  for (const k of Object.keys(S.graph.blocked)) {
    S.graph.blocked[k] -= dt * (1 + 0.5 * S.roles.builder);
    if (S.graph.blocked[k] <= 0) { delete S.graph.blocked[k]; reopened = true; }
  }
  if (reopened) graphRebuild(S.graph);

  ensureDigJob();
  stepAutoDig(dt);
  assignPosts();
  stepQueen(dt);
  stepFood(dt);

  // Passive income
  for (const a of ants) {
    if (a.role === 'farmer' && a.atPost) addFood(1.2 * dt);
    else if (a.gardening) addFood(0.6 * dt);
    else if (a.resting) addFood(HONEYPOT_RATE * dt);
  }
  if (S.t.aphid > 0) addFood(1.5 * dt);
  const cells = chamberCount('royal');
  if (cells) { S.t.royal += dt * cells; if (S.t.royal >= 90) { S.t.royal -= 90; S.rj++; showToast('💜 Royal Cell: +1 Royal Jelly'); } }

  // Events
  if (pendingEvent) {
    pendingEvent.t -= dt;
    if (pendingEvent.t <= 0) { const ev = pendingEvent; pendingEvent = null; fireEvent(ev); }
  } else if ((S.t.event -= dt) <= 0) {
    S.t.event = 50 + Math.random() * 50;
    triggerEvent();
  }
  // Ambient enemies, more at night
  // Ambient enemies: more at night, and more (and tougher) as the colony grows.
  S.t.enemy -= dt * (1 + 0.6 * (1 - dayLight())) * (1 + S.ants / 30);
  if (S.t.enemy <= 0) {
    S.t.enemy = 35 + Math.random() * 35;
    if (enemies.length < 3 + Math.floor(S.ants / 15) && S.runFood > 100) {
      const r = Math.random(), beetle = Math.min(0.45, 0.25 + S.ants * 0.005);
      spawnEnemy(r < beetle ? 'beetle' : r < beetle + 0.2 ? 'wasp' : 'ant');
    }
  }
  stepExpedition(dt);

  for (const a of ants.slice()) a.update(dt);
  updateEnemies(dt);

  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.t -= dt; }
  particles = particles.filter(p => p.t > 0);

  // Food/s estimate (for the HUD and offline progress)
  rateWindow.t += dt;
  if (rateWindow.t >= 10) {
    const r = (S.lifetimeFood - rateWindow.food) / rateWindow.t;
    S.rateEst = S.rateEst ? S.rateEst * 0.7 + r * 0.3 : r;
    rateWindow = { t: 0, food: S.lifetimeFood };
  }
  for (const a of ants) if (!a.waiting && a.progT > stats.maxProgT) stats.maxProgT = a.progT;
}

function stepQueen(dt) {
  const Q = S.queen;
  let groomers = 0;
  for (const a of ants) if (a.grooming) groomers++;
  const hatchSpeed = 1 + Math.min(1, 0.15 * groomers);   // grooming workers speed hatching
  for (let i = Q.eggs.length - 1; i >= 0; i--) {
    Q.eggs[i] -= dt * hatchSpeed;
    if (Q.eggs[i] <= 0) { Q.eggs.splice(i, 1); S.ants++; ants.push(new Ant('worker')); }
  }
  Q.waitingFood = false;
  if (S.ants + Q.eggs.length >= antCap()) { Q.layT = 0; return; }
  Q.layT = Math.min(1, Q.layT + dt / layInterval());
  if (Q.layT >= 1) {
    const c = eggCost();
    if (S.food >= c) { S.food -= c; Q.eggs.push(EGG_HATCH); Q.layT = 0; }
    else Q.waitingFood = true;
  }
}

function stepFood(dt) {
  S.t.food = Math.min(1.5, S.t.food + foodRate() * dt);
  while (S.t.food >= 1 && regularFoodCount() < foodCap()) { S.t.food -= 1; spawnFood(false); }
  for (let i = foods.length - 1; i >= 0; i--) {
    const f = foods[i];
    f.age += dt;
    const life = f.trophy ? TROPHY_ROT : f.type.pile ? PILE_ROT : FOOD_ROT;
    if (f.age >= life && !f.claim && !f.reserved) foods.splice(i, 1);
  }
}

// ── UI glue ───────────────────────────────────────────────────
let toastT = null;
function showToast(msg) {
  if (typeof document === 'undefined') return;
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

let eventCardT = null;
function showEventCard(def, note) {
  const ov = document.getElementById('evt-overlay');
  ov.className = 'show ' + (def.good ? 'good' : 'bad');
  document.getElementById('evt-icon').textContent = def.icon;
  document.getElementById('evt-name').textContent = def.name;
  document.getElementById('evt-desc').textContent = note ? def.desc + ' ' + note + '.' : def.desc;
  clearTimeout(eventCardT);
  eventCardT = setTimeout(() => { ov.className = ''; }, 3200);
}

function updateWarning() {
  const w = document.getElementById('warn-overlay');
  if (pendingEvent) {
    w.textContent = `⚠️ ${pendingEvent.def.icon} ${pendingEvent.def.name} in ${Math.ceil(pendingEvent.t)}s`;
    w.classList.add('show');
  } else w.classList.remove('show');
}

// ── Main loop ─────────────────────────────────────────────────
let lastTs = 0, shopRefreshT = 0;

function frame(ts) {
  const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0.016;
  lastTs = ts;
  step(dt);
  renderAll(ts);
  updateWarning();
  if ((shopRefreshT -= dt) <= 0) { shopRefreshT = 0.4; refreshShop(); }
  requestAnimationFrame(frame);
}

function renderAll(ts) {
  renderWorld(ts);
  blitAndHud();
}

function boot() {
  const away = loadState();
  syncAnts();
  for (let i = 0; i < 4; i++) spawnFood(true);
  rateWindow.food = S.lifetimeFood;
  if (away > 60 && S.rateEst > 0) {
    const secs = Math.min(away, 8 * 3600);
    const gain = Math.floor(S.rateEst * 0.5 * secs);
    if (gain > 0) {
      S.food += gain; S.runFood += gain; S.lifetimeFood += gain;
      setTimeout(() => showToast(`💤 While you were away: +${fmt(gain)} food`), 400);
    }
  }
  initInput();
  resizeCanvas();
  setInterval(() => { if (!window.__noSave) saveState(); }, 10000);
  window.addEventListener('beforeunload', () => { if (!window.__noSave) saveState(); });

  // Test hook: ?sim=SECONDS fast-forwards the simulation with a fixed step.
  const sim = +new URLSearchParams(location.search).get('sim');
  window.__game = { get S() { return S; }, get ants() { return ants; }, get enemies() { return enemies; },
    get foods() { return foods; }, stats, step, spawnEnemy, saveState, buyDig, buildChamber, trainRole, setMode: m => { S.mode = m; } };
  if (sim > 0) { for (let t = 0; t < sim; t += 0.05) step(0.05); }
  requestAnimationFrame(frame);
}
