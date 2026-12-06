'use strict';
// ── Derived values ────────────────────────────────────────────
// Every gameplay number is computed here so the HUD, shop and ants agree.

function dayLight() {
  const c = S.clock, P = DAY_PHASES;
  if (c < P.dayEnd) return 1;
  if (c < P.duskEnd) return 1 - (c - P.dayEnd) / (P.duskEnd - P.dayEnd);
  if (c < P.nightEnd) return 0;
  return (c - P.nightEnd) / (DAY_LEN - P.nightEnd);
}
function isNight() { return dayLight() < 0.5; }

function chamberNodes(type) {
  const out = [];
  for (const k of Object.keys(S.chambers)) if (S.chambers[k] === type) out.push(+k);
  return out;
}
function chamberCount(type) { return chamberNodes(type).length; }
function freeRooms(crystalOnly) {
  const out = [];
  S.graph.nodes.forEach((n, i) => {
    if (n.kind !== 'room' || S.chambers[i]) return;
    if (crystalOnly && n.y < CLAY_END) return;
    out.push(i);
  });
  return out;
}

function antCap() {
  return BASE_ANT_CAP + S.upg.brood * 4 + chamberCount('nursery') * 4 + S.doctrines.brood * 6;
}
function roleCap(r) {
  let c = ROLES[r].baseCap;
  if (r === 'soldier') c += chamberCount('barracks') * 2;
  if (r === 'nurse') c += chamberCount('nursery') * 2;
  if (r === 'farmer') c += chamberCount('fungus') * 2;
  return c;
}
function specialistCount() { let n = 0; for (const r of ROLE_ORDER) n += S.roles[r]; return n; }
function workerCount() { return S.ants - specialistCount(); }
function trainCost(r) { return Math.round(ROLES[r].cost * Math.pow(1.5, S.roles[r])); }

function speedMult(role) {
  let m = 1 + S.upg.speed * 0.15;
  if (S.mode === 'forage') m *= 1.15;
  if (S.t.rain > 0) m *= 0.5;
  if (S.t.poison > 0) m *= 0.4;
  if (S.t.frenzy > 0) m *= 2;
  if (role === 'scout') m *= 1.3;
  if (role === 'worker') m *= 1 + 0.2 * S.doctrines.forager;
  return m;
}
function carryMult() { return 1 + S.upg.carry * 0.5; }
function soldierMaxHp() { return 3 + S.upg.mandibles + S.doctrines.war; }
function soldierDps() {
  return (1 + 0.25 * S.upg.mandibles) * (S.mode === 'defend' ? 1.5 : 1) * (1 + 0.5 * S.doctrines.war);
}

function nurseBonus() {
  let b = 0;
  for (const a of ants) if (a.role === 'nurse' && a.atPost) b += a.postKind === 'nursery' ? 0.5 : 0.2;
  return b;
}
function layInterval() {
  const rate = (1 + 0.2 * S.upg.queen) * (S.research.queenII ? 2 : 1) * (1 + 0.3 * S.doctrines.brood)
    * (S.mode === 'breed' ? 2 : 1) * (1 + nurseBonus());
  return 12 / rate;
}
function eggCost() { return Math.round((5 + 2 * S.ants) * (S.mode === 'breed' ? 2 : 1)); }
const EGG_HATCH = 8;

// Food supply grows with the workforce so extra ants always have something to fetch.
function foodCap() { return FOOD_BASE_CAP + S.upg.sniffer + 2 * S.doctrines.forager + Math.floor(workerCount() / 3); }
function foodRate() {
  const day = 0.75 + 0.5 * dayLight();   // +25% by day, −25% at night
  return FOOD_BASE_RATE * (1 + 0.04 * workerCount()) * (1 + 0.15 * S.upg.sniffer) * (1 + 0.25 * S.doctrines.forager) * day
    * (S.t.drought > 0 ? 0.4 : 1);
}

function depthLimit() {
  return S.research.crystalEx ? DEPTH_LIMIT.crystal : S.research.deepMine ? DEPTH_LIMIT.clay : DEPTH_LIMIT.soil;
}
// Free digs started by builders don't raise the price of paid ones.
function digCost() { return Math.round(40 * Math.pow(1.12, S.dig.done - S.dig.auto + S.dig.queue)); }
function digRateFor(role) {
  const job = S.dig.job;
  const layerF = job ? { soil: 1, clay: 0.7, crystal: 0.5 }[layerOf(job.y)] : 1;
  return (role === 'builder' ? 1.2 : 0.6) * (S.mode === 'expand' ? 2 : 1) * (1 + 0.5 * S.doctrines.deep) * layerF;
}

function granaryShield() { return Math.min(0.75, 0.25 * chamberCount('granary')); }
function prestigeThreshold() { return PRESTIGE_BASE * Math.pow(PRESTIGE_GROWTH, S.prestige); }
function foodMult() { return S.permMult * (S.t.mult > 0 ? 2 : 1); }

// Food gain from any source. Returns the amount actually added.
function addFood(v) {
  const gain = v * foodMult();
  S.food += gain; S.runFood += gain; S.lifetimeFood += gain;
  while (S.runFood >= S.rjNext) {
    S.rj++;
    S.rjNext = Math.round(S.rjNext * 3.2);
    showToast('💜 Milestone! +1 Royal Jelly');
  }
  return gain;
}
// Food loss that granaries can shield.
function loseFood(frac) {
  const lost = Math.floor(S.food * frac * (1 - granaryShield()));
  S.food = Math.max(0, S.food - lost);
  return lost;
}

function fmt(n) {
  n = Math.floor(n);
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

// ── Purchases ─────────────────────────────────────────────────
// Each returns an error string, or null on success.

function upgradeCost(u) {
  const lv = S.upg[u.id];
  if (lv >= u.food.length) return null;
  return { food: u.food[lv], clay: UPG_CLAY[lv], crystal: UPG_CRYSTAL[lv] };
}
function canAfford(c) {
  return c && S.food >= c.food && S.clay >= (c.clay || 0) && S.crystal >= (c.crystal || 0);
}
function pay(c) { S.food -= c.food; S.clay -= c.clay || 0; S.crystal -= c.crystal || 0; }

function buyUpgrade(id) {
  const u = UPGRADES.find(x => x.id === id);
  const c = upgradeCost(u);
  if (!c) return 'Maxed';
  if (!canAfford(c)) return 'Not enough resources';
  pay(c); S.upg[id]++;
  return null;
}

function buyResearch(id) {
  const r = RESEARCH.find(x => x.id === id);
  if (S.research[id]) return 'Already researched';
  if (r.needs && !S.research[r.needs]) return 'Requires ' + RESEARCH.find(x => x.id === r.needs).name;
  if (r.needsPrestige && S.prestige < r.needsPrestige) return 'Requires a migration first';
  if (S.rj < r.cost) return 'Not enough Royal Jelly';
  S.rj -= r.cost; S.research[id] = true;
  if (S.dig.queue > 0 && !S.dig.job) S.dig.blocked = false;
  return null;
}

function trainRole(r) {
  if (S.roles[r] >= roleCap(r)) return r === 'farmer' && roleCap(r) === 0 ? 'Build a Fungus Garden first' : 'Role cap reached';
  if (workerCount() < 2) return 'Need a spare worker to train';
  const c = trainCost(r);
  if (S.food < c) return 'Not enough food';
  S.food -= c; S.roles[r]++;
  const w = ants.find(a => a.role === 'worker' && a.carry === 0) || ants.find(a => a.role === 'worker');
  if (w) w.becomeRole(r);
  return null;
}

function buyDig() {
  const c = digCost();
  if (S.food < c) return 'Not enough food';
  S.food -= c; S.dig.queue++; S.dig.blocked = false;
  return null;
}

function chamberCost(type) {
  const ch = CHAMBERS[type], owned = chamberCount(type);
  return {
    food: Math.round(ch.food * Math.pow(1.8, owned)),
    clay: ch.clay + Math.max(0, owned - 1) * 2,
    crystal: ch.crystal + (ch.crystal ? owned * 2 : 0),
  };
}
function buildChamber(type) {
  const ch = CHAMBERS[type];
  if (ch.crystalOnly && !S.research.crystalEx) return 'Needs Crystal Excavation';
  const rooms = freeRooms(ch.crystalOnly);
  if (!rooms.length) return ch.crystalOnly ? 'Dig a room in the crystal layer' : 'No free room — dig more tunnels';
  const c = chamberCost(type);
  if (!canAfford(c)) return 'Not enough resources';
  pay(c);
  // Prefer the deepest free room for royal cells, the shallowest otherwise.
  rooms.sort((a, b) => S.graph.nodes[a].y - S.graph.nodes[b].y);
  const node = ch.crystalOnly ? rooms[rooms.length - 1] : rooms[0];
  S.chambers[node] = type;
  return null;
}
