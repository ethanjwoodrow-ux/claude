'use strict';
// ── Persistent state ──────────────────────────────────────────
const SAVE_KEY = 'antColony_v7';

function defState() {
  return {
    v: 7,
    food: 25, runFood: 0, lifetimeFood: 0,
    ants: BASE_ANTS,
    roles: { scout: 0, soldier: 0, nurse: 0, builder: 0, farmer: 0 },
    upg: { speed: 0, carry: 0, brood: 0, queen: 0, sniffer: 0, mandibles: 0 },
    research: { pheromone: false, deepMine: false, crystalEx: false, memory: false, queenII: false },
    rj: 0, rjNext: 300,
    clay: 0, crystal: 0,
    prestige: 0, permMult: 1,
    doctrines: { forager: 0, war: 0, deep: 0, brood: 0 },
    mode: 'forage',
    chambers: {},                     // node index → chamber type
    graph: graphBase(),
    dig: { queue: 0, job: null, done: 0, auto: 0 },   // auto: free digs started by builders
    queen: { layT: 0, eggs: [] },     // eggs: remaining hatch seconds each
    clock: 20,                        // seconds into the day/night cycle
    t: { mult: 0, rain: 0, drought: 0, aphid: 0, frenzy: 0, poison: 0,
         event: 70, enemy: 45, royal: 0, food: 0, autoDig: 40 },
    rateEst: 0,                       // food/s estimate, used for offline progress
    lastSave: Date.now(),
  };
}

let S = defState();

function saveState() {
  S.lastSave = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ }
}

// Merge a saved object onto fresh defaults so new fields always exist.
function mergeDefaults(def, saved) {
  for (const k of Object.keys(def)) {
    if (!(k in saved)) continue;
    const dv = def[k], sv = saved[k];
    if (dv && typeof dv === 'object' && !Array.isArray(dv) && sv && typeof sv === 'object' && !Array.isArray(sv)
        && k !== 'graph' && k !== 'chambers') {
      mergeDefaults(dv, sv);
    } else if (sv !== undefined && sv !== null) {
      def[k] = sv;
    }
  }
  return def;
}

function validGraph(g) {
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges) || g.nodes.length < 5) return false;
  if (g.nodes[QUEEN_NODE].kind !== 'queen') return false;
  for (const e of g.edges) if (!(e[0] < g.nodes.length && e[1] < g.nodes.length)) return false;
  if (!g.blocked) g.blocked = {};
  return graphConnected(g);
}

// Returns seconds the player was away (0 on a fresh start).
function loadState() {
  let raw = null;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { /* storage unavailable */ }
  if (!raw) { S = defState(); graphRebuild(S.graph); return 0; }
  try {
    S = mergeDefaults(defState(), JSON.parse(raw));
  } catch (e) {
    S = defState();
  }
  if (!validGraph(S.graph)) { S.graph = graphBase(); S.chambers = {}; S.dig.job = null; }
  // Drop chambers that point at nodes that are no longer rooms.
  for (const k of Object.keys(S.chambers)) {
    const n = S.graph.nodes[+k];
    if (!n || n.kind !== 'room' || !CHAMBERS[S.chambers[k]]) delete S.chambers[k];
  }
  if (S.dig.job && !(S.dig.job.parent < S.graph.nodes.length)) S.dig.job = null;
  graphRebuild(S.graph);
  return Math.max(0, (Date.now() - (S.lastSave || Date.now())) / 1000);
}

function hardReset() {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  window.__noSave = true;
  location.reload();
}
