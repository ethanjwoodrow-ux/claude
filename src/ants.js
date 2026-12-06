'use strict';
// ── Ants ──────────────────────────────────────────────────────
// Ants move only along tunnels (node → node, always toward a BFS-closer node)
// or along the surface line. There are no teleports: if an ant somehow stops
// making progress it simply re-plans and keeps whatever it is carrying.

let ants = [];
let nextAntId = 1;
const STUCK_REPLAN = 10;   // seconds without movement before re-planning

function nodeAt(i) { return S.graph.nodes[i]; }

class Ant {
  constructor(role) {
    this.id = nextAntId++;
    this.role = role;
    const q = nodeAt(QUEEN_NODE);
    this.x = q.x + (Math.random() * 10 - 5); this.y = q.y + (Math.random() * 4 - 2);
    this.node = QUEEN_NODE; this.next = -1; this.surf = false;
    this.task = null; this.tgt = null; this.carry = 0;
    this.maxHp = role === 'soldier' ? soldierMaxHp() : 1; this.hp = this.maxHp;
    this.frozen = 0; this.pinned = 0; this.stuckT = 0; this.waitT = 0;
    this.facing = 1; this.leg = Math.random() * 6;
    this.atPost = false; this.postKind = null; this.postNode = -1; this.postX = 0;
    this.waiting = false; this.progT = 0;
  }

  becomeRole(r) {
    this.release();
    this.role = r; this.task = null;
    this.maxHp = r === 'soldier' ? soldierMaxHp() : 1; this.hp = this.maxHp;
  }

  release() {
    if (this.tgt && this.tgt.claim === this.id) this.tgt.claim = 0;
    this.tgt = null;
  }

  replan() { this.release(); this.task = null; this.foe = null; this.stuckT = 0; }

  // ── Movement primitives ───────────────────────────────────
  spd() { return BASE_SPEED * speedMult(this.role === 'worker' ? 'worker' : this.role) * (this.role === 'soldier' ? 0.9 : 1); }

  moveTo(px, py, dt) {
    const dx = px - this.x, dy = py - this.y, d = Math.hypot(dx, dy);
    const step = this.spd() * dt;
    if (d <= step || d < 0.4) { this.x = px; this.y = py; this.progT = 0; return true; }
    this.x += dx / d * step; this.y += dy / d * step;
    if (Math.abs(dx) > 0.2) this.facing = dx > 0 ? 1 : -1;
    return false;
  }

  // Walk the tunnels to node `idx`. Returns true once standing on it.
  goNode(idx, dt) {
    if (this.surf) {
      const ex = graphNearestExit(this.x);
      if (this.walkSurface(nodeAt(ex).x, dt)) { this.surf = false; this.node = ex; this.next = -1; }
      return false;
    }
    if (this.next >= 0) {
      const n = nodeAt(this.next);
      if (this.moveTo(n.x, n.y, dt)) { this.node = this.next; this.next = -1; }
      return false;
    }
    const cur = nodeAt(this.node);
    if (Math.hypot(cur.x - this.x, cur.y - this.y) > 1.2) { this.moveTo(cur.x, cur.y, dt); return false; }
    if (this.node === idx) return true;
    const nx = graphStep(this.node, idx);
    if (nx >= 0) this.next = nx;
    return false;
  }

  // Get onto the surface and walk to x. Returns true on arrival.
  goSurface(x, dt) {
    if (!this.surf) {
      const ex = graphNearestExit(x);
      if (this.goNode(ex, dt)) { this.surf = true; }
      return false;
    }
    return this.walkSurface(x, dt);
  }

  walkSurface(x, dt) {
    x = Math.max(3, Math.min(VW - 3, x));
    if (Math.abs(this.y - WALK_Y) > 0.3) { this.moveTo(this.x, WALK_Y, dt); return false; }
    return this.moveTo(x, WALK_Y, dt);
  }

  // Idle spot inside the queen chamber (spread out by id).
  idleAtQueen(dt) {
    if (!this.goNodeLoose(QUEEN_NODE, dt)) return;
    const q = nodeAt(QUEEN_NODE);
    const ox = ((this.id * 37) % 34) - 17, oy = ((this.id * 13) % 7) - 2;
    if (this.moveTo(q.x + ox, q.y + oy, dt)) this.waiting = true;
  }
  // Stand beside a node (used for posts). Returns true when in place.
  standAt(idx, dt) {
    if (!this.goNodeLoose(idx, dt)) return false;
    const n = nodeAt(idx);
    const ox = ((this.id * 5) % 7) - 3, oy = ((this.id * 3) % 3) - 1;
    if (this.moveTo(n.x + ox, n.y + oy, dt)) { this.waiting = true; return true; }
    return false;
  }
  // Like goNode, but counts as arrived while standing near the node.
  goNodeLoose(idx, dt) {
    if (!this.surf && this.next < 0 && this.node === idx) return true;
    return this.goNode(idx, dt);
  }

  onSurface() { return this.surf; }

  // ── Per-frame update ──────────────────────────────────────
  update(dt) {
    this.waiting = false;
    const ox = this.x, oy = this.y;
    if (this.frozen > 0) { this.frozen -= dt; this.waiting = true; return; }
    if (this.pinned > 0) { this.pinned -= dt; this.waiting = true; return; }

    if (this.role === 'soldier') this.thinkSoldier(dt);
    else if (this.role === 'scout') this.thinkScout(dt);
    else if (this.role === 'nurse') this.thinkNurse(dt);
    else if (this.role === 'farmer') this.thinkFarmer(dt);
    else if (this.role === 'builder') this.thinkBuilder(dt);
    else this.thinkWorker(dt);

    if (this.waiting) this.progT = 0; else this.progT += dt;
    const moved = Math.hypot(this.x - ox, this.y - oy);
    if (moved > 0.01) this.leg += dt * 14;
    if (moved > 0.02 || this.waiting) this.stuckT = 0;
    else if ((this.stuckT += dt) > STUCK_REPLAN) this.replan();
  }

  // ── Workers ───────────────────────────────────────────────
  thinkWorker(dt) {
    if (this.carry > 0) {                       // heading home with food
      if (this.goNode(QUEEN_NODE, dt)) { addFood(this.carry); this.carry = 0; this.task = null; stats.delivered++; }
      return;
    }
    if (this.task === 'flee') {
      if (this.goNode(QUEEN_NODE, dt)) { this.waitT -= dt; this.waiting = true; if (this.waitT <= 0) this.task = null; }
      return;
    }
    if (this.surf && (enemyNear(this.x, 16) || inStompZone(this.x))) { this.flee(); return; }
    if (S.mode === 'defend' && threatActive()) { this.release(); this.idleAtQueen(dt); return; }
    if (wantsToDig(this)) { this.release(); this.dig(dt); return; }
    this.forage(dt);
  }

  flee() { this.release(); this.task = 'flee'; this.waitT = 2.5; }

  forage(dt) {
    if (this.tgt && (!foods.includes(this.tgt) || this.tgt.flagged || inStompZone(this.tgt.x))) this.release();
    if (!this.tgt) {
      const f = pickFood(this);
      if (!f) { this.idleAtQueen(dt); return; }
      this.tgt = f; f.claim = this.id;
    }
    if (this.goSurface(this.tgt.x, dt)) {
      const f = this.tgt;
      this.tgt = null;
      const i = foods.indexOf(f);
      if (i >= 0) foods.splice(i, 1);
      if (f.type.bad) { applyBadFood(f, this); return; }
      this.carry = f.trophy ? f.val : f.type.val * carryMult();
      this.carryType = f.trophy ? 'trophy' : f.type.id;
    }
  }

  // ── Digging (builders, or workers when asked) ─────────────
  dig(dt) {
    const job = S.dig.job;
    if (!job) { this.task = null; return; }
    const p = nodeAt(job.parent);
    if (this.task !== 'digFace') {
      if (this.goNode(job.parent, dt)) this.task = 'digFace';
      return;
    }
    // Stand at the dig face, which advances along the new tunnel.
    const t = Math.max(0, job.prog - 0.06);
    const fx = p.x + (job.x - p.x) * t, fy = p.y + (job.y - p.y) * t;
    if (this.moveTo(fx, fy, dt)) {
      this.waiting = true;
      this.facing = job.x >= p.x ? 1 : -1;
      const len = Math.max(6, Math.hypot(job.x - p.x, job.y - p.y));
      job.prog += digRateFor(this.role) * dt / len * 1.2;
      if (Math.random() < dt * 6) spawnDust(fx + this.facing * 2, fy);
      if (job.prog >= 1) completeDig();
    }
  }

  thinkBuilder(dt) {
    if (S.dig.job) { this.dig(dt); return; }
    this.task = this.task === 'digFace' ? null : this.task;
    if (S.mode === 'forage') this.thinkWorker(dt); else this.idleAtQueen(dt);
  }

  // ── Scouts ────────────────────────────────────────────────
  thinkScout(dt) {
    if (this.task === 'flee') {
      if (this.goNode(QUEEN_NODE, dt)) { this.waitT -= dt; this.waiting = true; if (this.waitT <= 0) this.task = null; }
      return;
    }
    if (S.mode === 'defend' && threatActive()) { this.idleAtQueen(dt); return; }
    if (this.surf && (enemyNear(this.x, 14) || inStompZone(this.x))) { this.task = 'flee'; this.waitT = 4; return; }
    if (this.surf) for (const f of foods) if (f.type.bad && !f.flagged && Math.abs(f.x - this.x) < 9) f.flagged = true;
    // Clear the nearest bad food, otherwise patrol.
    let bad = null, bd = Infinity;
    for (const f of foods) if (f.type.bad) { const d = Math.abs(f.x - this.x); if (d < bd) { bd = d; bad = f; } }
    if (bad) {
      if (this.goSurface(bad.x, dt)) {
        bad.flagged = true; this.waiting = true;
        bad.clearT = (bad.clearT || 0) + dt;
        if (bad.clearT >= 3) { foods.splice(foods.indexOf(bad), 1); spawnDust(bad.x, WALK_Y); }
      }
      return;
    }
    if (this.task !== 'patrol') { this.task = 'patrol'; this.postX = 8 + Math.random() * (VW - 16); this.waitT = 0; }
    if (this.goSurface(this.postX, dt)) {
      this.waiting = true;
      if ((this.waitT += dt) > 1.2) this.task = null;
    }
  }

  // ── Soldiers ──────────────────────────────────────────────
  thinkSoldier(dt) {
    this.maxHp = soldierMaxHp();
    if (this.task === 'heal') {
      const at = this.postNode >= 0 ? this.postNode : QUEEN_NODE;
      if (this.standAt(at, dt)) {
        const inBarracks = S.chambers[at] === 'barracks';
        const nurseHelp = S.roles.nurse > 0 ? 2 : 1;
        this.hp = Math.min(this.maxHp, this.hp + 0.3 * (inBarracks ? 3 : 1) * nurseHelp * dt);
        if (this.hp >= this.maxHp) this.task = null;
      }
      return;
    }
    if (this.hp <= 1 && this.maxHp > 1) {
      const b = chamberNodes('barracks');
      this.postNode = b.length ? b[this.id % b.length] : QUEEN_NODE;
      this.task = 'heal'; this.foe = null;
      return;
    }
    // Pick a fight: an enemy attacking us, otherwise the nearest one near our post.
    let foe = this.foe && this.foe.hp > 0 && enemies.includes(this.foe) ? this.foe : null;
    if (!foe) {
      let bd = 42;
      for (const e of enemies) {
        if (e.hp <= 0 || e.leaving) continue;
        const d = Math.min(Math.abs(e.x - this.postX), Math.abs(e.x - this.x));
        if (e.target === this) { foe = e; break; }
        if (d < bd) { bd = d; foe = e; }
      }
    }
    this.foe = foe;
    if (foe) {
      if (this.goSurface(foe.x, dt) || (this.surf && Math.abs(foe.x - this.x) < 4)) {
        if (Math.abs(foe.y - this.y) < 7) {
          this.waiting = true; this.facing = foe.x >= this.x ? 1 : -1;
          foe.hp -= soldierDps() * dt; foe.hitT = 0.15;
          this.fighting = true;
        } else this.waiting = true;   // wasp overhead: wait for it to dive
      }
      return;
    }
    this.fighting = false;
    if (this.goSurface(this.postX, dt)) { this.waiting = true; this.facing = this.postX < VW / 2 ? 1 : -1; }
  }

  // ── Nurses ────────────────────────────────────────────────
  thinkNurse(dt) {
    this.atPost = this.standAt(this.postNode >= 0 ? this.postNode : QUEEN_NODE, dt);
  }

  // ── Farmers ───────────────────────────────────────────────
  thinkFarmer(dt) {
    if (this.postNode >= 0) { this.atPost = this.standAt(this.postNode, dt); return; }
    this.atPost = false;
    if (S.mode === 'forage') this.thinkWorker(dt); else this.idleAtQueen(dt);
  }
}

// ── Colony-level helpers ──────────────────────────────────────

function wantsToDig(a) {
  if (!S.dig.job) return false;
  if (S.mode === 'expand' && a.id % 5 < 2) return true;
  return S.roles.builder === 0 && a.id === firstWorkerId();
}
function firstWorkerId() {
  let id = Infinity;
  for (const a of ants) if (a.role === 'worker' && a.id < id) id = a.id;
  return id;
}

function pickFood(a) {
  let best = null, bestScore = -Infinity;
  for (const f of foods) {
    if (f.flagged || (f.claim && f.claim !== a.id) || inStompZone(f.x)) continue;
    const dist = Math.abs(f.x - a.x) + 10;
    let score;
    if (f.trophy) score = 1e6 - dist;                             // trophies first
    else if (S.research.pheromone) score = (f.type.bad ? 3 : f.type.val) / dist;
    else score = -dist;
    if (score > bestScore) { bestScore = score; best = f; }
  }
  return best;
}

function killAnt(a, why) {
  const i = ants.indexOf(a);
  if (i < 0) return;
  ants.splice(i, 1);
  a.release();
  if (a.role !== 'worker') S.roles[a.role] = Math.max(0, S.roles[a.role] - 1);
  S.ants = Math.max(1, S.ants - 1);
  for (const e of enemies) if (e.target === a) e.target = null;
  spawnPuff(a.x, a.y);
  if (why) showToast(why);
  if (ants.length === 0) { ants.push(new Ant('worker')); S.ants = 1; }
}

// Make the ant entities match S.ants / S.roles (used on load and migrate).
function syncAnts() {
  const want = { worker: workerCount() };
  for (const r of ROLE_ORDER) want[r] = S.roles[r];
  const have = {};
  for (const a of ants) have[a.role] = (have[a.role] || 0) + 1;
  // Remove extras, workers last-hatched first.
  for (const r of Object.keys(have)) {
    while ((have[r] || 0) > (want[r] || 0)) {
      const i = ants.map(a => a.role).lastIndexOf(r);
      ants[i].release(); ants.splice(i, 1); have[r]--;
    }
  }
  for (const r of Object.keys(want)) {
    for (let i = have[r] || 0; i < want[r]; i++) ants.push(new Ant(r));
  }
}

// Hand out guard posts, nursery and garden slots each frame.
function assignPosts() {
  const exitXs = GR.exits.map(e => nodeAt(e).x).sort((a, b) => a - b);
  const soldiers = ants.filter(a => a.role === 'soldier').sort((a, b) => a.id - b.id);
  soldiers.forEach((a, k) => {
    const base = exitXs[k % exitXs.length];
    const ring = Math.floor(k / exitXs.length);
    a.postX = Math.max(5, Math.min(VW - 5, base + (ring % 2 ? -1 : 1) * (ring ? 6 + 3 * ring : 0)));
  });
  const slot = (role, type) => {
    const nodes = chamberNodes(type);
    const list = ants.filter(a => a.role === role).sort((a, b) => a.id - b.id);
    list.forEach((a, k) => {
      const n = nodes[Math.floor(k / 2)];
      a.postNode = n !== undefined ? n : -1;
      a.postKind = n !== undefined ? type : null;
    });
  };
  slot('nurse', 'nursery');
  slot('farmer', 'fungus');
}

// ── Dig jobs ──────────────────────────────────────────────────
function ensureDigJob() {
  if (S.dig.job || S.dig.queue <= 0) return;
  const room = S.dig.done % 4 === 3;
  const job = graphPlanDig(S.graph, depthLimit(), room) || (room ? graphPlanDig(S.graph, depthLimit(), false) : null);
  if (!job) {
    if (!S.dig.blocked) showToast(S.research.crystalEx ? 'No space left to dig!' : 'No space — research deeper mining');
    S.dig.blocked = true;
    return;
  }
  S.dig.blocked = false;
  S.dig.queue--;
  S.dig.job = job;
}

function completeDig() {
  const job = S.dig.job;
  S.dig.job = null;
  const idx = graphAddDug(S.graph, job);
  S.dig.done++; stats.digs++;
  for (const a of ants) if (a.task === 'digFace') { a.task = null; a.node = idx; a.next = -1; }
  const layer = layerOf(job.y);
  const mult = (job.room ? 2 : 1) * (1 + S.doctrines.deep);
  if (layer === 'clay') { S.clay += mult; showToast(`⛏️ Dug into clay! +${mult} 🔶`); }
  else if (layer === 'crystal') { S.crystal += mult; showToast(`⛏️ Struck crystal! +${mult} 🔷`); }
  else if (job.room) showToast('⛏️ New room dug — build a chamber!');
  ensureDigJob();
}
