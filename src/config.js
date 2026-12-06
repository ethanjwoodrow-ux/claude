'use strict';
// ── World geometry ────────────────────────────────────────────
// Everything is drawn on a 135×170 virtual canvas and scaled up.
const VW = 135, VH = 170;
const SURFACE_Y = 36;          // top of the soil
const WALK_Y = SURFACE_Y - 1;  // y that ants/enemies walk along on the surface
const SOIL_END = 96;           // soil → clay boundary
const CLAY_END = 131;          // clay → crystal boundary
const DEPTH_LIMIT = { soil: 92, clay: 127, crystal: VH - 8 };
const QUEEN_ROOM = { w: 46, h: 16 };

// ── Day / night ───────────────────────────────────────────────
const DAY_LEN = 360;           // seconds per full cycle
const DAY_PHASES = { dayEnd: 150, duskEnd: 180, nightEnd: 330 }; // dawn runs 330→360

// ── Ants ──────────────────────────────────────────────────────
const BASE_SPEED = 26;         // px/s
const BASE_ANTS = 4;
const BASE_ANT_CAP = 8;

// Specialists are trained from existing workers. Caps can be raised by chambers.
const ROLES = {
  scout:   { name: 'SCOUT',   icon: '🔭', cost: 60,  baseCap: 3, col: [70, 150, 220],
             desc: 'Patrols the surface. Flags bad food and clears it. More rare food spawns.' },
  soldier: { name: 'SOLDIER', icon: '⚔️', cost: 80,  baseCap: 4, col: [200, 50, 40],
             desc: 'Guards the surface and fights. Kills drop a trophy worth 10× a leaf.' },
  nurse:   { name: 'NURSE',   icon: '🍼', cost: 100, baseCap: 2, col: [230, 150, 210],
             desc: 'Tends the brood: +20% egg laying, +50% inside a Nursery. Heals soldiers.' },
  builder: { name: 'BUILDER', icon: '⛏️', cost: 70,  baseCap: 3, col: [200, 150, 60],
             desc: 'Digs twice as fast as workers, clears collapses, and digs free tunnels now and then.' },
  farmer:  { name: 'FARMER',  icon: '🌿', cost: 90,  baseCap: 0, col: [60, 190, 70],
             desc: 'Tends a Fungus Garden (+1.2 food/s each). Needs a garden: +2 cap per garden.' },
};
const ROLE_ORDER = ['scout', 'soldier', 'nurse', 'builder', 'farmer'];
const WORKER_COL = [110, 62, 24];

// ── Upgrades ──────────────────────────────────────────────────
// Levels 1-3 cost food, 4-5 also cost clay shards, 6 also costs crystal shards.
const UPGRADES = [
  { id: 'speed',     icon: '🦵', name: 'SWIFT LEGS',  desc: '+15% ant speed',
    food: [25, 70, 180, 450, 1100, 2800] },
  { id: 'carry',     icon: '💪', name: 'STRONG JAWS', desc: '+50% food per trip',
    food: [40, 110, 280, 700, 1700, 4200] },
  { id: 'brood',     icon: '🏠', name: 'BROOD SPACE', desc: '+4 ant cap',
    food: [35, 95, 240, 600, 1500, 3700] },
  { id: 'queen',     icon: '👑', name: 'ROYAL DIET',  desc: '+20% egg laying',
    food: [60, 160, 400, 1000, 2500, 6200] },
  { id: 'sniffer',   icon: '👃', name: 'KEEN ANTENNAE', desc: '+15% food spawns, +1 food cap',
    food: [50, 130, 330, 820, 2000, 5000] },
  { id: 'mandibles', icon: '🦷', name: 'MANDIBLES',   desc: 'Soldiers +1 HP, +25% damage',
    food: [70, 180, 450, 1100, 2700, 6600] },
];
const UPG_CLAY = [0, 0, 0, 2, 4, 0];
const UPG_CRYSTAL = [0, 0, 0, 0, 0, 3];

// ── Research (Royal Jelly) ────────────────────────────────────
const RESEARCH = [
  { id: 'pheromone', icon: '🧪', name: 'PHEROMONE TRAILS', cost: 1,
    desc: 'Workers pick the most valuable food in reach, not just the nearest.' },
  { id: 'deepMine',  icon: '⛏️', name: 'DEEP MINE', cost: 2,
    desc: 'Dig into the clay layer. Clay tunnels drop 🔶 clay shards.' },
  { id: 'crystalEx', icon: '💎', name: 'CRYSTAL EXCAVATION', cost: 4, needs: 'deepMine',
    desc: 'Dig into the crystal layer for 🔷 crystal shards. Unlocks Royal Cells.' },
  { id: 'memory',    icon: '🧠', name: 'COLONY MEMORY', cost: 3,
    desc: 'Keep 25% of stored food when you migrate.' },
  { id: 'queenII',   icon: '👸', name: 'QUEEN II', cost: 5, needsPrestige: 1,
    desc: 'The queen lays eggs twice as fast.' },
];

// ── Chambers (built on dug rooms) ─────────────────────────────
const CHAMBERS = {
  nursery:  { name: 'NURSERY',   icon: '🥚', col: [180, 90, 255], food: 150, clay: 0, crystal: 0,
              desc: '+4 ant cap, +2 nurse cap. Nurses here give +50% laying.' },
  barracks: { name: 'BARRACKS',  icon: '🛡️', col: [220, 60, 50],  food: 200, clay: 0, crystal: 0,
              desc: '+2 soldier cap. Wounded soldiers heal 3× faster here.' },
  fungus:   { name: 'FUNGUS GARDEN', icon: '🍄', col: [70, 210, 80], food: 180, clay: 0, crystal: 0,
              desc: '+2 farmer cap. Each farmer tending it makes 1.2 food/s.' },
  granary:  { name: 'GRANARY',   icon: '🌾', col: [230, 180, 60], food: 250, clay: 2, crystal: 0,
              desc: 'Shields 25% of stored food from rot and thieves (max 75%).' },
  royal:    { name: 'ROYAL CELL', icon: '💜', col: [200, 120, 255], food: 400, clay: 0, crystal: 3,
              desc: '+1 Royal Jelly every 90s. Crystal layer only.', crystalOnly: true },
};
const CHAMBER_ORDER = ['nursery', 'barracks', 'fungus', 'granary', 'royal'];

// ── Doctrines (picked on each migration, stack per pick) ─────
const DOCTRINES = [
  { id: 'forager', icon: '🍎', name: 'FORAGER PATH', desc: 'Workers +20% speed, +25% food spawns.' },
  { id: 'war',     icon: '⚔️', name: 'WAR PATH',     desc: 'Soldiers +1 HP, +50% damage. Trophies ×1.5.' },
  { id: 'deep',    icon: '💎', name: 'DEEP COLONY',  desc: 'Digging +50% faster. Shards from digging ×2.' },
  { id: 'brood',   icon: '👑', name: 'BROOD PATH',   desc: '+6 ant cap, +30% egg laying.' },
];

// ── Priority modes ────────────────────────────────────────────
const MODES = {
  forage: { icon: '🍎', name: 'FORAGE', col: '#3A9A20',
            tip: 'FORAGE: ants +15% speed, idle specialists forage too.' },
  defend: { icon: '🛡️', name: 'DEFEND', col: '#B03020',
            tip: 'DEFEND: workers hide while enemies are out. Soldiers +50% damage.' },
  expand: { icon: '⛏️', name: 'EXPAND', col: '#A07020',
            tip: 'EXPAND: digging ×2 and some workers help dig. Foraging −40%.' },
  breed:  { icon: '🥚', name: 'BREED',  col: '#8030C0',
            tip: 'BREED: eggs laid ×2 faster but each costs double food.' },
};
const MODE_ORDER = ['forage', 'defend', 'expand', 'breed'];

// ── Food ──────────────────────────────────────────────────────
const FOOD_TYPES = [
  { id: 'leaf',    val: 2,  w: 60,  col: '#2E8010', hl: '#60CC28', name: 'Leaf' },
  { id: 'berry',   val: 5,  w: 26,  col: '#BB1818', hl: '#FF5040', name: 'Berry' },
  { id: 'sugar',   val: 12, w: 7,   col: '#D8E8FF', hl: '#FFFFFF', name: 'Sugar', rare: true },
  { id: 'diamond', val: 60, w: 0.5, col: '#20AAFF', hl: '#A0DDFF', name: 'Dew Diamond', rare: true },
  // Piles feed many trips, so several ants work them at once.
  { id: 'apple',       val: 2, w: 3,   pile: 12, col: '#D02818', hl: '#FF7A5A', name: 'Fallen Apple' },
  { id: 'grasshopper', val: 4, w: 1.5, pile: 8,  col: '#6A9A20', hl: '#B0D850', name: 'Dead Grasshopper' },
  // Bad food: carrying it triggers an effect. Scouts flag and remove it.
  { id: 'poison',  val: 0, w: 2.2, col: '#7010A8', hl: '#C050FF', name: 'Poison Shroom', bad: true },
  { id: 'rot',     val: 0, w: 1.6, col: '#5A3A08', hl: '#8A5A18', name: 'Rotten Food',   bad: true },
  { id: 'trap',    val: 0, w: 1.4, col: '#D08010', hl: '#FFB830', name: 'Sticky Trap',   bad: true },
  { id: 'wasp',    val: 0, w: 0.8, col: '#F0D000', hl: '#FFE840', name: 'Wasp Nest',     bad: true },
];
const TROPHY = { id: 'trophy', val: 20, col: '#C83040', hl: '#FF8090', name: 'Trophy' };
const FOOD_BASE_CAP = 9;
const FOOD_BASE_RATE = 0.5;    // spawns per second at base
const FOOD_STALE = 30, FOOD_ROT = 45, TROPHY_ROT = 120, PILE_ROT = 90;
const HONEYPOT_RATE = 0.06;   // food/s from each resting worker

// ── Enemies ───────────────────────────────────────────────────
const ENEMY_TYPES = {
  ant:    { hp: 3,  dps: 0.8, speed: 16, trophy: 1 },
  beetle: { hp: 10, dps: 1.2, speed: 10, trophy: 2 },
  wasp:   { hp: 2,  dps: 1.0, speed: 26, trophy: 1, flies: true },
  thief:  { hp: 2,  dps: 0,   speed: 30, trophy: 1 },
};

// ── Prestige ──────────────────────────────────────────────────
const PRESTIGE_BASE = 5000, PRESTIGE_GROWTH = 4, PRESTIGE_MULT = 1.5;

const COLONY_TITLES = ['COLONY', 'GREAT COLONY', 'EMPIRE', 'DYNASTY', 'LEGEND', 'MYTH', 'ETERNAL'];
