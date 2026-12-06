'use strict';
// ── Enemies ───────────────────────────────────────────────────
// Enemies walk across the surface and leave by the far side. They attack ants
// on the surface (ants underground are safe). Both sides deal damage now, and
// every kill drops a trophy food worth 10× a leaf (20× for a beetle).

let enemies = [];

class Enemy {
  constructor(type, side) {
    const def = ENEMY_TYPES[type];
    this.type = type; this.def = def;
    // Tougher with each migration and as the colony grows.
    this.sizeF = 1 + 0.02 * S.ants;
    this.maxHp = def.hp * (1 + 0.3 * S.prestige) * this.sizeF; this.hp = this.maxHp;
    side = side || (Math.random() < 0.5 ? -1 : 1);
    this.x = side < 0 ? -6 : VW + 6;
    this.dir = side < 0 ? 1 : -1;
    this.y = def.flies ? WALK_Y - 10 : WALK_Y;
    this.target = null; this.carrying = null; this.leaving = false;
    this.facing = this.dir; this.leg = 0; this.hitT = 0;
  }

  update(dt) {
    this.leg += dt * 10;
    if (this.hitT > 0) this.hitT -= dt;
    if (this.type === 'thief') { this.updateThief(dt); return; }

    const t = this.target;
    if (t && (!ants.includes(t) || !t.surf || Math.abs(t.x - this.x) > 30)) this.target = null;
    if (!this.target && !this.leaving) this.target = this.findTarget();

    if (this.target) {
      const a = this.target;
      const dx = a.x - this.x;
      this.facing = dx >= 0 ? 1 : -1;
      if (this.def.flies) this.y += Math.sign(WALK_Y - this.y) * Math.min(Math.abs(WALK_Y - this.y), 20 * dt);
      if (Math.abs(dx) > 2.5) {
        this.x += Math.sign(dx) * this.def.speed * dt;
      } else if (Math.abs(a.y - this.y) < 4) {
        a.hp -= this.def.dps * dt;
        if (a.role !== 'soldier') { a.pinned = 0.2; this.hp -= 0.25 * dt; }   // workers bite back weakly
        if (a.hp <= 0) killAnt(a, a.role === 'soldier' ? '⚔️ A soldier fell in battle!' : null);
      }
      return;
    }
    // No target: keep walking across, then leave.
    if (this.def.flies) this.y += Math.sign(WALK_Y - 10 - this.y) * Math.min(Math.abs(WALK_Y - 10 - this.y), 12 * dt);
    this.facing = this.dir;
    this.x += this.dir * this.def.speed * dt;
  }

  findTarget() {
    const range = this.def.flies ? 20 : 14;
    let best = null, bd = range;
    for (const a of ants) {
      if (!a.surf || a.expPhase === 'away') continue;
      let d = Math.abs(a.x - this.x);
      if (a.role === 'soldier') d -= 6;        // soldiers draw aggro
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  updateThief(dt) {
    if (!this.carrying) {
      let best = null, bd = Infinity;
      for (const f of foods) { const d = Math.abs(f.x - this.x); if (d < bd) { bd = d; best = f; } }
      if (!best) { this.leaving = true; this.x += this.dir * this.def.speed * dt; return; }
      const dx = best.x - this.x;
      this.facing = dx >= 0 ? 1 : -1;
      if (Math.abs(dx) < 2) {
        foods.splice(foods.indexOf(best), 1);
        if (best.claim) for (const a of ants) if (a.tgt === best) a.tgt = null;
        this.carrying = best;
        this.dir = this.x < VW / 2 ? -1 : 1;
      } else this.x += Math.sign(dx) * this.def.speed * dt;
      return;
    }
    this.facing = this.dir;
    this.x += this.dir * this.def.speed * 1.1 * dt;
  }

  offscreen() { return this.x < -12 || this.x > VW + 12; }
}

function spawnEnemy(type, side) {
  const e = new Enemy(type, side);
  enemies.push(e);
  return e;
}

function updateEnemies(dt) {
  for (const e of enemies.slice()) {
    e.update(dt);
    if (e.hp <= 0) {
      enemies.splice(enemies.indexOf(e), 1);
      for (const a of ants) if (a.foe === e) a.foe = null;
      spawnPuff(e.x, e.y);
      if (e.carrying) { e.carrying.claim = 0; e.carrying.reserved = 0; e.carrying.x = clampX(e.x); foods.push(e.carrying); }
      dropTrophy(e);
    } else if (e.offscreen()) {
      enemies.splice(enemies.indexOf(e), 1);
      if (e.type === 'thief' && e.carrying) {
        const lost = loseFood(0.03);
        showToast(lost > 0 ? `🦝 Thief escaped! −${fmt(lost)} stored food` : '🦝 Thief escaped with food!');
      }
    }
  }
}

function dropTrophy(e) {
  const val = Math.round(TROPHY.val * e.def.trophy * e.sizeF * (1 + 0.5 * S.doctrines.war));
  stats.kills++; stats.trophies++;
  foods.push({ x: clampX(e.x), y: WALK_Y, type: TROPHY, trophy: true, val, age: 0, claim: 0 });
  showToast(`🏆 ${e.type === 'beetle' ? 'Beetle' : e.type === 'wasp' ? 'Wasp' : e.type === 'thief' ? 'Thief' : 'Raider'} slain! Trophy worth ${val}`);
}

function clampX(x) { return Math.max(5, Math.min(VW - 5, x)); }

function enemyNear(x, r) {
  for (const e of enemies) if (e.hp > 0 && e.type !== 'thief' && Math.abs(e.x - x) < r) return true;
  return false;
}

// Enemies on screen, or a telegraphed attack about to land.
function threatActive() {
  for (const e of enemies) if (e.type !== 'thief' && e.x > -4 && e.x < VW + 4) return true;
  return !!(pendingEvent && pendingEvent.def.threat);
}
