// Single source of truth for the game's tunable rules and stats.
// Imported by the engine, the prompt builder and the UI so everything stays in sync.
// Values marked "⚠️ v0" in the GDD are the strawman defaults to rebalance later.

export const GRID = 32;
// On a 32x32 map a unit moving 1 cell/turn needs ~60 turns to cross it, so the
// GDD's 50-turn cap would make corner-start combat impossible — raised to 100 so
// the bigger map stays playable. Lower it here if you want shorter games.
export const MAX_TURNS = 100;
export const POP_MAX_BASE = 4; // ⚠️ v0
export const HABITATION_POP = 3; // ⚠️ v0 (+3 pop max per Habitation)
export const START_RESOURCES = 5; // ⚠️ v0 (enough to build a first Récolte)
export const BASE_HARVEST = 2; // ⚠️ v0 (per Récolte, per turn)
export const CHAT_WINDOW = 40; // how many recent chat lines we feed each agent (token safety)

// Default counts when generating a random map (scaled for the 32x32 grid).
export const DEFAULT_RESOURCES = 40;
export const DEFAULT_OBSTACLES = 50;
// Bigger nodes than the original strawman so the tech tree (Récolte → costly castle
// upgrade → Barracks → Cannons/Walls) is actually affordable in a game.
export const RESOURCE_MIN = 10;
export const RESOURCE_MAX = 20;

// kind: 'unit' | 'building'. cost = ressources to build/train. hp = starting hit points.
export const ENTITY = {
  base: { kind: 'building', hp: 5, cost: null, label: 'Base' },
  // FREE to build (it's the only income — never let a broke player get locked out).
  // Active Récolte are capped to (castle level)^2 + 1, and a Récolte on a depleted
  // node disappears so the cap never traps a player with dead Récolte.
  recolte: { kind: 'building', hp: 3, cost: 0, label: 'Récolte', onResource: true },
  habitation: { kind: 'building', hp: 3, cost: 2, label: 'Habitation' },
  barracks: { kind: 'building', hp: 4, cost: 3, label: 'Barracks' },
  tower: { kind: 'building', hp: 6, cost: 2, label: 'Tour' },
  worker: { kind: 'unit', hp: 1, cost: 1, label: 'Worker' },
  soldier: { kind: 'unit', hp: 2, cost: 2, label: 'Soldier' },
  // Siege unit trained at a Barracks. Deals 2 damage and is the ONLY unit that can
  // destroy walls. Costs a touch more than a Soldier (the resource economy is tight).
  cannon: { kind: 'unit', hp: 2, cost: 3, label: 'Cannon' },
  // A wall is stored as a TILE (not an entity): impassable to enemies but walkable
  // by its owner's and its allies' troops; only a Cannon can destroy it.
  wall: { kind: 'wall', hp: 4, cost: 2, label: 'Wall' },
  // Mobile trade package dispatched by a Base. Fragile (stealable). Not a unit
  // for population purposes, and not orderable by agents (it auto-travels).
  caravan: { kind: 'caravan', hp: 2, label: 'Caravan' },
};

export const CANNON_DAMAGE = 2; // damage a Cannon deals to entities and to walls

// Castle (Base) tech. The Base starts at level 1; a costly upgrade to level 2
// unlocks building walls and training cannons.
export const MAX_BASE_LEVEL = 2;
export const UPGRADE_COST = 8; // ⚠️ v0 — deliberately expensive (the gate to the military tier)

export const CARAVAN_TIMEOUT = 120; // transit turns before an undeliverable caravan is refunded (32x32 corner-to-corner ≈ 60+)

// Things a Worker can construct (recolte/habitation/barracks/tower are entities;
// wall is a tile placed on an empty cell).
export const BUILDABLE = ['recolte', 'habitation', 'barracks', 'tower', 'wall'];

// 3 archetypes (⚠️ v0). Deltas applied on top of baseline.
//   harvestBonus: extra ressources drained per Récolte per turn
//   soldierCost : ressources to train a Soldier
//   soldierHp   : starting HP of trained Soldiers
export const RACES = {
  builders: { label: 'builders', harvestBonus: 2, soldierCost: 3, soldierHp: 2 },
  warband: { label: 'warband', harvestBonus: 0, soldierCost: 2, soldierHp: 3 },
  balanced: { label: 'balanced', harvestBonus: 0, soldierCost: 2, soldierHp: 2 },
};

// God effects (⚠️ v0). Applied to a single player for N turns.
export const EFFECTS = {
  benediction: { kind: 'bonus', desc: 'Each of the player\'s Récolte drains +2/turn extra.' },
  famine: { kind: 'malus', desc: 'The player\'s Récolte are disabled (0/turn).' },
  furie: { kind: 'bonus', desc: 'The player\'s Soldiers deal +1 damage.' },
  cecite: { kind: 'malus', desc: 'Vision reduced to occupied cells only (no adjacency).' },
};

// Up to 8 saturated, visually distinct colors — one per player.
export const COLORS = [
  '#e6194b', // red
  '#3cb44b', // green
  '#4363d8', // blue
  '#f58231', // orange
  '#911eb4', // purple
  '#00b8c4', // teal
  '#f032e6', // magenta
  '#9a6324', // brown
];

// The model selector pulls the live catalog from OpenRouter. These curated lists
// are only a fallback if that fetch fails (e.g. offline). "mock" is the script bot.
export const FALLBACK_FREE_MODELS = [
  'deepseek/deepseek-chat-v3-0324:free',
  'google/gemma-3-27b-it:free',
  'meta-llama/llama-3.3-70b-instruct:free',
  'qwen/qwen-2.5-72b-instruct:free',
];
export const FALLBACK_PAID_MODELS = [
  'anthropic/claude-3.5-haiku',
  'deepseek/deepseek-chat',
  'google/gemini-2.0-flash-001',
  'meta-llama/llama-3.3-70b-instruct',
  'openai/gpt-4o-mini',
];
