'use strict';
// ── Tunnel graph ──────────────────────────────────────────────
// The graph is plain data ({nodes, edges, blocked}) so it can be saved.
// Runtime structures (adjacency, BFS distance maps) live in GR and are
// rebuilt whenever the graph changes. Ants always step to a neighbour that is
// strictly closer (BFS distance) to their goal, so they can never loop.

const QUEEN_NODE = 0;
const GR = { g: null, adj: [], cache: new Map(), ver: 0, exits: [] };

function edgeKey(a, b) { return a < b ? a + '-' + b : b + '-' + a; }

function graphBase() {
  const nodes = [
    { x: 67,  y: 80, kind: 'queen' },
    { x: 14,  y: 37, kind: 'exit' }, { x: 48, y: 37, kind: 'exit' },
    { x: 88,  y: 37, kind: 'exit' }, { x: 121, y: 37, kind: 'exit' },
    { x: 20,  y: 52, kind: 'junction' }, { x: 50, y: 54, kind: 'junction' },
    { x: 86,  y: 53, kind: 'junction' }, { x: 116, y: 52, kind: 'junction' },
    { x: 34,  y: 66, kind: 'junction' }, { x: 67, y: 62, kind: 'junction' },
    { x: 102, y: 66, kind: 'junction' },
    { x: 30,  y: 84, kind: 'room' }, { x: 106, y: 84, kind: 'room' },
  ];
  const edges = [[1,5],[2,6],[3,7],[4,8],[5,6],[7,8],[5,9],[6,9],[6,10],[7,10],
                 [7,11],[8,11],[9,12],[10,0],[11,13],[12,0],[13,0]];
  return { nodes, edges, blocked: {} };
}

function graphRebuild(g) {
  GR.g = g;
  GR.adj = g.nodes.map(() => []);
  for (const [a, b] of g.edges) {
    if (g.blocked[edgeKey(a, b)] > 0) continue;
    GR.adj[a].push(b); GR.adj[b].push(a);
  }
  GR.exits = [];
  g.nodes.forEach((n, i) => { if (n.kind === 'exit') GR.exits.push(i); });
  GR.cache.clear();
  GR.ver++;
}

// BFS distance (in hops) from every node to `target`. Cached per graph version.
function graphDistFrom(target) {
  let d = GR.cache.get(target);
  if (d) return d;
  const n = GR.adj.length;
  d = new Array(n).fill(Infinity);
  d[target] = 0;
  const q = [target];
  for (let h = 0; h < q.length; h++) {
    const u = q[h];
    for (const v of GR.adj[u]) if (d[v] === Infinity) { d[v] = d[u] + 1; q.push(v); }
  }
  GR.cache.set(target, d);
  return d;
}

// Next node on a shortest path from `from` to `to`, or -1 if already there / unreachable.
function graphStep(from, to) {
  if (from === to) return -1;
  const d = graphDistFrom(to);
  if (d[from] === Infinity) return -1;
  let best = -1, bestLen = Infinity;
  for (const v of GR.adj[from]) {
    if (d[v] >= d[from]) continue;
    // Among equally short options prefer the physically shorter edge.
    const a = GR.g.nodes[from], b = GR.g.nodes[v];
    const len = Math.hypot(a.x - b.x, a.y - b.y);
    if (len < bestLen) { bestLen = len; best = v; }
  }
  return best;
}

function graphReachable(from, to) { return graphDistFrom(to)[from] !== Infinity; }

function graphNearestExit(x) {
  let best = GR.exits[0], bd = Infinity;
  for (const e of GR.exits) {
    const d = Math.abs(GR.g.nodes[e].x - x);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

function graphDegree(g, i) {
  let d = 0;
  for (const [a, b] of g.edges) if (a === i || b === i) d++;
  return d;
}

// True when every node can reach the queen, optionally pretending `skipKey` is blocked.
function graphConnected(g, skipKey) {
  const adj = g.nodes.map(() => []);
  for (const [a, b] of g.edges) {
    const k = edgeKey(a, b);
    if (k === skipKey || g.blocked[k] > 0) continue;
    adj[a].push(b); adj[b].push(a);
  }
  const seen = new Uint8Array(g.nodes.length);
  seen[QUEEN_NODE] = 1;
  const q = [QUEEN_NODE];
  for (let h = 0; h < q.length; h++) for (const v of adj[q[h]]) if (!seen[v]) { seen[v] = 1; q.push(v); }
  return q.length === g.nodes.length;
}

// ── Geometry helpers for dig placement ────────────────────────
function segPointDist(ax, ay, bx, by, px, py) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}
function segsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function inQueenRoom(x, y, pad) {
  const q = GR.g ? GR.g.nodes[QUEEN_NODE] : { x: 67, y: 80 };
  return Math.abs(x - q.x) < QUEEN_ROOM.w / 2 + pad && Math.abs(y - q.y) < QUEEN_ROOM.h / 2 + pad;
}

// A new tunnel segment is valid if it doesn't cross existing tunnels or
// pass too close to nodes it doesn't connect to.
function segmentClear(g, ia, p, ignore) {
  const a = g.nodes[ia];
  for (const [u, v] of g.edges) {
    if (u === ia || v === ia || u === ignore || v === ignore) continue;
    if (segsCross(a, p, g.nodes[u], g.nodes[v])) return false;
  }
  for (let i = 0; i < g.nodes.length; i++) {
    if (i === ia || i === ignore) continue;
    const n = g.nodes[i];
    if (segPointDist(a.x, a.y, p.x, p.y, n.x, n.y) < 5) return false;
  }
  return true;
}

// Find a spot for a new tunnel. Returns {parent, x, y, room, link} or null.
function graphPlanDig(g, maxY, room, rng) {
  rng = rng || Math.random;
  const parents = [];
  g.nodes.forEach((n, i) => {
    if (n.kind === 'exit' || n.kind === 'queen') return;
    if (graphDegree(g, i) >= 4) return;
    parents.push(i);
  });
  if (!parents.length) return null;
  const minGap = room ? 13 : 9;
  for (let attempt = 0; attempt < 80; attempt++) {
    // Favour deeper parents a little so the colony grows downward over time.
    let pi = parents[Math.floor(rng() * parents.length)];
    if (rng() < 0.4) {
      const alt = parents[Math.floor(rng() * parents.length)];
      if (g.nodes[alt].y > g.nodes[pi].y) pi = alt;
    }
    const p = g.nodes[pi];
    // Angle measured with +y pointing down: 0 = right, π/2 = straight down.
    const ang = -0.12 * Math.PI + rng() * 1.24 * Math.PI;
    const len = 10 + rng() * 12;
    const x = Math.round(p.x + Math.cos(ang) * len);
    const y = Math.round(p.y + Math.sin(ang) * len);
    if (x < 7 || x > VW - 7 || y < SURFACE_Y + 12 || y > maxY) continue;
    if (inQueenRoom(x, y, 5)) continue;
    let ok = true;
    for (const n of g.nodes) if (Math.hypot(n.x - x, n.y - y) < minGap) { ok = false; break; }
    if (!ok || !segmentClear(g, pi, { x, y }, -1)) continue;
    // Sometimes also link to a nearby node, creating loops and shortcuts.
    let link = -1;
    if (rng() < 0.35) {
      let bd = 24;
      g.nodes.forEach((n, i) => {
        if (i === pi || n.kind === 'exit' || n.kind === 'queen') return;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < bd && segmentClear(g, i, { x, y }, pi)) { bd = d; link = i; }
      });
    }
    return { parent: pi, x, y, room: !!room, link, prog: 0 };
  }
  return null;
}

// Commit a finished dig. Never creates duplicate edges or isolated nodes.
function graphAddDug(g, job) {
  const idx = g.nodes.length;
  g.nodes.push({ x: job.x, y: job.y, kind: job.room ? 'room' : 'junction' });
  g.edges.push([job.parent, idx]);
  if (job.link >= 0 && job.link !== job.parent && job.link < idx) g.edges.push([job.link, idx]);
  graphRebuild(g);
  return idx;
}

// Pick an edge whose loss keeps the colony connected (not a bridge).
function graphPickCollapse(g, rng) {
  rng = rng || Math.random;
  const cands = [];
  for (const [a, b] of g.edges) {
    const k = edgeKey(a, b);
    if (g.blocked[k] > 0) continue;
    if (graphConnected(g, k)) cands.push(k);
  }
  return cands.length ? cands[Math.floor(rng() * cands.length)] : null;
}

function layerOf(y) { return y >= CLAY_END ? 'crystal' : y >= SOIL_END ? 'clay' : 'soil'; }
