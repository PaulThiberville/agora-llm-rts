// engine.js — PURE game logic. No React, no network, no DOM.
// Operates on a plain mutable `game` object (the orchestrator owns it and clones
// snapshots for rendering / logging). Every function here is deterministic given
// its inputs (except generateMap, which uses Math.random by design).

import {
  GRID,
  MAX_TURNS,
  POP_MAX_BASE,
  HABITATION_POP,
  START_RESOURCES,
  BASE_HARVEST,
  DEFAULT_RESOURCES,
  DEFAULT_OBSTACLES,
  RESOURCE_MIN,
  RESOURCE_MAX,
  ENTITY,
  BUILDABLE,
  RACES,
  CARAVAN_TIMEOUT,
  CANNON_DAMAGE,
  MAX_BASE_LEVEL,
  UPGRADE_COST,
} from './rules.js';

export const ORTHO = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export const key = (x, y) => `${x},${y}`;
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

export function inBounds(game, x, y) {
  return x >= 0 && y >= 0 && x < game.grid.width && y < game.grid.height;
}

export function tileAt(game, x, y) {
  return game.grid.tiles[y][x];
}

export function getEntityAt(game, x, y) {
  return game.entities.find((e) => e.x === x && e.y === y) || null;
}

export function playerById(game, id) {
  return game.players.find((p) => p.id === id) || null;
}

export function isAdjacent(a, b) {
  if (!b || typeof b.x !== 'number' || typeof b.y !== 'number') return false;
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return dx + dy === 1;
}

export function validCoord(game, c) {
  return c && Number.isInteger(c.x) && Number.isInteger(c.y) && inBounds(game, c.x, c.y);
}

// Whether a mover owned by `ownerId` may pass through the tile at (x,y), ignoring
// occupancy: obstacles always block; a wall blocks unless the mover owns it or is
// allied to its owner; everything else is passable. (Pass ownerId=null for a
// neutral check — walls then block.)
export function canEnter(game, x, y, ownerId = null) {
  if (!inBounds(game, x, y)) return false;
  const t = tileAt(game, x, y);
  if (t.type === 'obstacle') return false;
  if (t.type === 'wall') return t.owner === ownerId || areAllied(game, t.owner, ownerId);
  return true;
}

// A cell a UNIT may stand on: enterable (per canEnter) and not occupied.
// (resource tiles are traversable — only a Récolte building needs them.)
export function freeForUnit(game, x, y, ownerId = null) {
  return canEnter(game, x, y, ownerId) && !getEntityAt(game, x, y);
}

export function firstFreeAdjacent(game, from) {
  for (const [dx, dy] of ORTHO) {
    const x = from.x + dx;
    const y = from.y + dy;
    if (freeForUnit(game, x, y)) return { x, y };
  }
  return null;
}

// The cell itself if free, else the first free orthogonal neighbour, else null.
function freeCellNear(game, xy) {
  if (freeForUnit(game, xy.x, xy.y)) return { x: xy.x, y: xy.y };
  return firstFreeAdjacent(game, xy);
}

const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// One orthogonal step toward `target` along the shortest obstacle-avoiding route
// (BFS distance field from the target, ignoring transient units for routing but
// only stepping onto a currently-free cell). Robust to mazes — no greedy deadlock.
function routeStep(game, from, target, ownerId = null) {
  const { width, height } = game.grid;
  const dist = Array.from({ length: height }, () => new Array(width).fill(-1));
  const q = [[target.x, target.y]];
  dist[target.y][target.x] = 0;
  for (let h = 0; h < q.length; h++) {
    const [x, y] = q[h];
    for (const [dx, dy] of ORTHO) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (dist[ny][nx] !== -1) continue;
      if (!canEnter(game, nx, ny, ownerId)) continue; // obstacles + enemy walls block
      dist[ny][nx] = dist[y][x] + 1;
      q.push([nx, ny]);
    }
  }
  let best = null;
  let bd = Infinity;
  for (const [dx, dy] of ORTHO) {
    const nx = from.x + dx;
    const ny = from.y + dy;
    if (!freeForUnit(game, nx, ny, ownerId)) continue;
    const d = dist[ny][nx];
    if (d >= 0 && d < bd) {
      bd = d;
      best = { x: nx, y: ny };
    }
  }
  return best;
}

// BFS shortest-path distance (over cells the owner can enter) from `from` to
// `target`, or null if unreachable. Used to gauge a caravan's journey progress.
function routeDistance(game, from, target, ownerId = null) {
  if (from.x === target.x && from.y === target.y) return 0;
  const { width, height } = game.grid;
  const dist = Array.from({ length: height }, () => new Array(width).fill(-1));
  const q = [[target.x, target.y]];
  dist[target.y][target.x] = 0;
  for (let h = 0; h < q.length; h++) {
    const [x, y] = q[h];
    for (const [dx, dy] of ORTHO) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (dist[ny][nx] !== -1) continue;
      if (!canEnter(game, nx, ny, ownerId)) continue;
      dist[ny][nx] = dist[y][x] + 1;
      if (nx === from.x && ny === from.y) return dist[ny][nx];
      q.push([nx, ny]);
    }
  }
  return dist[from.y][from.x] >= 0 ? dist[from.y][from.x] : null;
}

// Percentage [0..100] of a caravan's journey completed (by path distance to the
// recipient base). Falls back to straight-line distance if a path BFS can't reach.
function caravanProgress(game, c, base) {
  const dist0 = c.dist0 || 1;
  if (dist0 <= 1) return 100;
  const cur = routeDistance(game, c, base, c.owner) ?? manhattan(c, base);
  return Math.max(0, Math.min(100, Math.round((100 * (dist0 - cur)) / (dist0 - 1))));
}

function newId(game, kind) {
  game._idc = (game._idc || 0) + 1;
  const prefix = kind === 'unit' ? 'u' : kind === 'caravan' ? 'c' : 'b';
  return `${prefix}${game._idc}`;
}

export function hasEffect(player, name) {
  return !!player && player.activeEffects.some((e) => e.effect === name && e.turnsLeft > 0);
}

// ---------------------------------------------------------------------------
// Population
// ---------------------------------------------------------------------------

export function popCount(game, playerId) {
  return game.entities.filter((e) => e.owner === playerId && ENTITY[e.type].kind === 'unit').length;
}

export function popMax(game, playerId) {
  const habitations = game.entities.filter((e) => e.owner === playerId && e.type === 'habitation').length;
  return POP_MAX_BASE + HABITATION_POP * habitations;
}

// A player's castle (Base) level: 1 normally, 2 once upgraded. 0 if they have no base.
export function baseLevel(game, playerId) {
  const base = game.entities.find((e) => e.owner === playerId && e.type === 'base');
  return base ? base.level || 1 : 0;
}

// Max active Récolte a player may have: (castle level)^2 + 1 (2 at L1, 5 at L2).
export function recolteCap(game, playerId) {
  const lvl = baseLevel(game, playerId);
  return lvl * lvl + 1;
}

export function recolteCount(game, playerId) {
  return game.entities.filter((e) => e.owner === playerId && e.type === 'recolte').length;
}

// ---------------------------------------------------------------------------
// Game / map construction
// ---------------------------------------------------------------------------

function emptyTiles(width, height) {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => ({ type: 'empty' })));
}

export function createGame({ width = GRID, height = GRID, maxTurns = MAX_TURNS } = {}) {
  return {
    config: { width, height, maxTurns },
    grid: { width, height, tiles: emptyTiles(width, height) },
    players: [],
    entities: [],
    chat: [],
    alliances: [], // array of [idA, idB] pairs that are mutually allied
    proposals: [], // array of [from, to] pending alliance offers
    turn: 0,
    phase: 'setup',
    winner: null,
    _idc: 0,
  };
}

// ---------------------------------------------------------------------------
// Alliances (mutual: a proposal becomes an alliance when reciprocated)
// ---------------------------------------------------------------------------

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function areAllied(game, a, b) {
  if (!a || !b || a === b) return false;
  return (game.alliances || []).some(([x, y]) => pairKey(x, y) === pairKey(a, b));
}

export function alliesOf(game, playerId) {
  const out = [];
  for (const [a, b] of game.alliances || []) {
    if (a === playerId) out.push(b);
    else if (b === playerId) out.push(a);
  }
  return out;
}

// Players who have offered an alliance to `playerId` (awaiting their acceptance).
export function allianceOffersTo(game, playerId) {
  return (game.proposals || []).filter(([, t]) => t === playerId).map(([f]) => f);
}

function proposeAlliance(game, from, to) {
  if (areAllied(game, from, to)) return { already: true };
  // Single-alliance rule: a player may hold only ONE alliance at a time. You must
  // break your current one before seeking (or being offered) a new one.
  if (alliesOf(game, from).length > 0) return { blockedSelf: true };
  if (alliesOf(game, to).length > 0) return { blockedOther: true };
  game.proposals = game.proposals || [];
  const reciprocal = game.proposals.some(([f, t]) => f === to && t === from);
  if (reciprocal) {
    game.alliances = game.alliances || [];
    game.alliances.push([from, to]);
    // Clear every pending proposal touching either now-allied player.
    game.proposals = game.proposals.filter(([f, t]) => f !== from && t !== from && f !== to && t !== to);
    return { formed: true };
  }
  if (!game.proposals.some(([f, t]) => f === from && t === to)) game.proposals.push([from, to]);
  return { proposed: true };
}

function breakAlliance(game, a, b) {
  game.alliances = (game.alliances || []).filter(([x, y]) => pairKey(x, y) !== pairKey(a, b));
  game.proposals = (game.proposals || []).filter(([f, t]) => !((f === a && t === b) || (f === b && t === a)));
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Randomly scatter resources + obstacles, never on a cell in `avoid` (start cells).
export function generateMap(
  game,
  { resources = DEFAULT_RESOURCES, obstacles = DEFAULT_OBSTACLES, avoid = [] } = {}
) {
  const { width, height } = game.grid;
  const tiles = emptyTiles(width, height);
  const avoidSet = new Set(avoid.map((c) => key(c.x, c.y)));
  const cells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!avoidSet.has(key(x, y))) cells.push({ x, y });
    }
  }
  shuffleInPlace(cells);
  let i = 0;
  for (let r = 0; r < resources && i < cells.length; r++, i++) {
    const c = cells[i];
    tiles[c.y][c.x] = { type: 'resource', amount: randInt(RESOURCE_MIN, RESOURCE_MAX) };
  }
  for (let o = 0; o < obstacles && i < cells.length; o++, i++) {
    const c = cells[i];
    tiles[c.y][c.x] = { type: 'obstacle' };
  }
  game.grid.tiles = tiles;
  return game;
}

export function makePlayer({ id, name, model, color, startCell }) {
  return {
    id,
    name,
    model,
    color,
    startCell,
    race: null,
    resources: START_RESOURCES,
    alive: true,
    totalHarvested: 0,
    activeEffects: [],
  };
}

// Place each player's Base + 1 adjacent Worker. Call once, after players & map are set.
export function placeStartingUnits(game) {
  for (const p of game.players) {
    const { x, y } = p.startCell;
    // Start tiles are never resource/obstacle.
    game.grid.tiles[y][x] = { type: 'empty' };
    game.entities.push({ id: newId(game, 'building'), owner: p.id, type: 'base', x, y, hp: ENTITY.base.hp, level: 1 });
  }
  for (const p of game.players) {
    const base = game.entities.find((e) => e.owner === p.id && e.type === 'base');
    const cell = firstFreeAdjacent(game, base);
    if (cell) {
      game.entities.push({
        id: newId(game, 'unit'),
        owner: p.id,
        type: 'worker',
        x: cell.x,
        y: cell.y,
        hp: ENTITY.worker.hp,
      });
    }
  }
  return game;
}

// ---------------------------------------------------------------------------
// Fog of war
// ---------------------------------------------------------------------------

// Cells a player can see: those occupied by its own entities + orthogonally
// adjacent cells. With `cecite`, adjacency is dropped (occupied cells only).
export function computeVisibleCells(game, playerId) {
  const p = playerById(game, playerId);
  const blind = hasEffect(p, 'cecite');
  const seen = new Map();
  for (const e of game.entities) {
    if (e.owner !== playerId) continue;
    seen.set(key(e.x, e.y), { x: e.x, y: e.y });
    if (blind) continue;
    for (const [dx, dy] of ORTHO) {
      const nx = e.x + dx;
      const ny = e.y + dy;
      if (inBounds(game, nx, ny)) seen.set(key(nx, ny), { x: nx, y: ny });
    }
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------------------
// Economy
// ---------------------------------------------------------------------------

export function harvestRate(game, playerId) {
  const p = playerById(game, playerId);
  if (hasEffect(p, 'famine')) return 0;
  const raceBonus = RACES[p.race || 'balanced'].harvestBonus;
  const blessing = hasEffect(p, 'benediction') ? 2 : 0;
  return BASE_HARVEST + raceBonus + blessing;
}

// Credit a player's Récolte income. Drains the resource tile each Récolte sits on.
// A Récolte whose node is now empty DISAPPEARS (node becomes plain ground), so the
// active-Récolte cap never traps a player with dead Récolte. Returns total gained.
export function harvestIncome(game, playerId) {
  const p = playerById(game, playerId);
  const rate = harvestRate(game, playerId); // 0 under famine: no drain, but still clean up empties
  let gained = 0;
  const depleted = [];
  for (const e of game.entities) {
    if (e.owner !== playerId || e.type !== 'recolte') continue;
    const t = tileAt(game, e.x, e.y);
    if (rate > 0 && t.type === 'resource' && t.amount > 0) {
      const d = Math.min(rate, t.amount);
      t.amount -= d;
      gained += d;
    }
    if (!(t.type === 'resource' && t.amount > 0)) {
      depleted.push(e.id);
      if (t.type === 'resource') game.grid.tiles[e.y][e.x] = { type: 'empty' }; // node spent
    }
  }
  for (const id of depleted) removeEntity(game, id);
  p.resources += gained;
  p.totalHarvested += gained;
  return gained;
}

// ---------------------------------------------------------------------------
// Elimination
// ---------------------------------------------------------------------------

function removeEntity(game, id) {
  game.entities = game.entities.filter((e) => e.id !== id);
}

export function eliminatePlayer(game, ownerId) {
  const p = playerById(game, ownerId);
  if (p) p.alive = false;
  game.entities = game.entities.filter((e) => e.owner !== ownerId);
  // Their walls crumble.
  for (let y = 0; y < game.grid.height; y++) {
    for (let x = 0; x < game.grid.width; x++) {
      const t = game.grid.tiles[y][x];
      if (t.type === 'wall' && t.owner === ownerId) game.grid.tiles[y][x] = { type: 'empty' };
    }
  }
  // Dissolve their alliances and pending proposals.
  game.alliances = (game.alliances || []).filter(([a, b]) => a !== ownerId && b !== ownerId);
  game.proposals = (game.proposals || []).filter(([f, t]) => f !== ownerId && t !== ownerId);
  return ownerId;
}

// ---------------------------------------------------------------------------
// Order validation + application
// ---------------------------------------------------------------------------

// Validate ONE order for `playerId` and, if legal, mutate `game`.
// `actedIds` is a Set tracking which entities already acted this turn (one order
// per entity). Returns { ok, reason?, detail?, ...effects }. Never throws.
export function validateAndApplyOrder(game, playerId, order, actedIds) {
  if (!order || typeof order !== 'object') return { ok: false, reason: 'malformed order' };
  const action = order.action;

  if (action === 'idle') return { ok: true, detail: 'idle' };

  // Diplomacy — free, player-level actions (no entity, don't consume a turn slot).
  if (action === 'ally' || action === 'break_alliance') {
    const toName = order.to_player ?? order.to;
    if (typeof toName !== 'string' || !toName.trim()) return { ok: false, reason: 'needs a to_player name' };
    const target = game.players.find((pl) => pl.name === toName && pl.id !== playerId);
    if (!target) return { ok: false, reason: `no player named '${toName}'` };
    if (action === 'ally') {
      if (!target.alive) return { ok: false, reason: 'that player is eliminated' };
      const res = proposeAlliance(game, playerId, target.id);
      if (res.already) return { ok: true, detail: `already allied with ${target.name}` };
      if (res.blockedSelf)
        return { ok: false, reason: 'you already have an alliance — break_alliance with your current ally first' };
      if (res.blockedOther) return { ok: false, reason: `${target.name} already has an alliance` };
      if (res.formed) return { ok: true, detail: `alliance formed with ${target.name}`, allianceFormed: [playerId, target.id] };
      return { ok: true, detail: `alliance proposed to ${target.name}` };
    }
    breakAlliance(game, playerId, target.id);
    return { ok: true, detail: `ended alliance / withdrew offer with ${target.name}`, allianceBroken: [playerId, target.id] };
  }

  // For train/trade/upgrade the actor is the building; an `unit` field there is cargo, not the actor.
  const actorId =
    action === 'trade' || action === 'train' || action === 'upgrade' ? order.building : order.unit ?? order.building;
  if (actorId == null) return { ok: false, reason: 'missing actor id' };

  const actor = game.entities.find((e) => e.id === actorId);
  if (!actor) return { ok: false, reason: `unknown entity '${actorId}'` };
  if (actor.owner !== playerId) return { ok: false, reason: `entity '${actorId}' is not yours` };
  if (actedIds.has(actorId)) return { ok: false, reason: `entity '${actorId}' already acted` };

  const p = playerById(game, playerId);

  switch (action) {
    case 'move': {
      if (ENTITY[actor.type].kind !== 'unit') return { ok: false, reason: 'only units can move' };
      const to = order.to;
      if (!validCoord(game, to)) return { ok: false, reason: 'invalid/out-of-bounds destination' };
      if (!isAdjacent(actor, to)) return { ok: false, reason: 'destination not orthogonally adjacent' };
      if (!canEnter(game, to.x, to.y, actor.owner)) return { ok: false, reason: 'blocked (obstacle or an enemy wall)' };
      if (getEntityAt(game, to.x, to.y)) return { ok: false, reason: 'destination occupied' };
      actor.x = to.x;
      actor.y = to.y;
      actedIds.add(actorId);
      return { ok: true, detail: `move to ${to.x},${to.y}` };
    }

    case 'build': {
      if (actor.type !== 'worker') return { ok: false, reason: 'only workers can build' };
      const b = order.building;
      if (!BUILDABLE.includes(b)) return { ok: false, reason: `cannot build '${b}'` };
      if (b === 'wall' && baseLevel(game, playerId) < 2)
        return { ok: false, reason: 'walls require a level-2 castle (upgrade your Base first)' };
      if (b === 'recolte') {
        const cap = recolteCap(game, playerId);
        if (recolteCount(game, playerId) >= cap)
          return { ok: false, reason: `active Récolte limit reached (max ${cap} at castle level ${baseLevel(game, playerId)})` };
      }
      const to = order.to;
      if (!validCoord(game, to)) return { ok: false, reason: 'invalid/out-of-bounds build cell' };
      if (!isAdjacent(actor, to)) return { ok: false, reason: 'build cell not orthogonally adjacent' };
      if (getEntityAt(game, to.x, to.y)) return { ok: false, reason: 'build cell occupied' };
      const t = tileAt(game, to.x, to.y);
      if (b === 'recolte' && t.type !== 'resource') return { ok: false, reason: 'recolte must be built on a resource cell' };
      if (b !== 'recolte' && t.type !== 'empty') return { ok: false, reason: `${b} must be built on an empty cell` };
      const cost = ENTITY[b].cost;
      if (p.resources < cost) return { ok: false, reason: `not enough resources (need ${cost})` };
      p.resources -= cost;
      if (b === 'wall') {
        // A wall is a TILE, not an entity (so own/allied troops can walk over it).
        game.grid.tiles[to.y][to.x] = { type: 'wall', owner: playerId, hp: ENTITY.wall.hp };
        actedIds.add(actorId);
        return { ok: true, detail: `build wall at ${to.x},${to.y}` };
      }
      const id = newId(game, 'building');
      game.entities.push({ id, owner: playerId, type: b, x: to.x, y: to.y, hp: ENTITY[b].hp });
      actedIds.add(actorId);
      return { ok: true, detail: `build ${b} at ${to.x},${to.y}`, created: id };
    }

    case 'attack': {
      const isCannon = actor.type === 'cannon';
      if (actor.type !== 'soldier' && !isCannon) return { ok: false, reason: 'only soldiers and cannons can attack' };
      const tx = order.target_xy;
      if (!validCoord(game, tx)) return { ok: false, reason: 'invalid/out-of-bounds target' };
      if (!isAdjacent(actor, tx)) return { ok: false, reason: 'target not orthogonally adjacent' };
      const target = getEntityAt(game, tx.x, tx.y);
      if (target) {
        if (target.owner === playerId) return { ok: false, reason: 'cannot attack your own entity' };
        const dmg = isCannon ? CANNON_DAMAGE : 1 + (hasEffect(p, 'furie') ? 1 : 0);
        target.hp -= dmg;
        actedIds.add(actorId);
        const result = { ok: true, detail: `attack ${tx.x},${tx.y} for ${dmg}`, damage: dmg, targetId: target.id };
        if (target.hp <= 0) {
          result.killed = target.id;
          result.killedType = target.type;
          const at = { x: target.x, y: target.y };
          removeEntity(game, target.id);
          if (target.type === 'caravan') {
            // Destroying a caravan STEALS its cargo for the attacker.
            deliverPayload(game, target.payload, playerId, at);
            result.stolen = describePayload(target.payload);
            result.detail += ` — looted ${result.stolen}`;
          }
          if (target.type === 'base') result.eliminated = eliminatePlayer(game, target.owner);
        }
        return result;
      }
      // No entity at the cell — it might be a wall (only cannons can break walls).
      const tile = tileAt(game, tx.x, tx.y);
      if (tile.type === 'wall') {
        if (!isCannon) return { ok: false, reason: 'only cannons can destroy walls' };
        if (tile.owner === playerId || areAllied(game, tile.owner, playerId))
          return { ok: false, reason: 'cannot attack your own or an ally’s wall' };
        tile.hp -= CANNON_DAMAGE;
        actedIds.add(actorId);
        if (tile.hp <= 0) {
          game.grid.tiles[tx.y][tx.x] = { type: 'empty' };
          return { ok: true, detail: `destroyed wall at ${tx.x},${tx.y}`, killedType: 'wall' };
        }
        return { ok: true, detail: `hit wall at ${tx.x},${tx.y} (hp ${tile.hp})`, damage: CANNON_DAMAGE };
      }
      return { ok: false, reason: 'no target at that cell' };
    }

    case 'train': {
      const ut = order.unit_type;
      if (actor.type === 'base') {
        if (ut !== 'worker') return { ok: false, reason: 'a Base only trains workers' };
      } else if (actor.type === 'barracks') {
        if (ut !== 'soldier' && ut !== 'cannon') return { ok: false, reason: 'a Barracks trains soldiers or cannons' };
        if (ut === 'cannon' && baseLevel(game, playerId) < 2)
          return { ok: false, reason: 'cannons require a level-2 castle (upgrade your Base first)' };
      } else {
        return { ok: false, reason: 'this entity cannot train' };
      }
      if (popCount(game, playerId) >= popMax(game, playerId)) return { ok: false, reason: 'population cap reached' };
      const race = RACES[p.race || 'balanced'];
      let cost;
      let hp;
      if (ut === 'worker') {
        cost = ENTITY.worker.cost;
        hp = ENTITY.worker.hp;
      } else if (ut === 'cannon') {
        cost = ENTITY.cannon.cost;
        hp = ENTITY.cannon.hp;
      } else {
        cost = race.soldierCost;
        hp = race.soldierHp;
      }
      if (p.resources < cost) return { ok: false, reason: `not enough resources (need ${cost})` };
      const cell = firstFreeAdjacent(game, actor);
      if (!cell) return { ok: false, reason: 'no free adjacent cell to place the unit' };
      p.resources -= cost;
      const id = newId(game, 'unit');
      game.entities.push({ id, owner: playerId, type: ut, x: cell.x, y: cell.y, hp });
      actedIds.add(actorId);
      return { ok: true, detail: `train ${ut} at ${cell.x},${cell.y}`, created: id };
    }

    case 'upgrade': {
      if (actor.type !== 'base') return { ok: false, reason: 'only the Base (castle) can be upgraded' };
      const level = actor.level || 1;
      if (level >= MAX_BASE_LEVEL) return { ok: false, reason: 'castle is already at max level' };
      if (p.resources < UPGRADE_COST) return { ok: false, reason: `not enough resources (need ${UPGRADE_COST})` };
      p.resources -= UPGRADE_COST;
      actor.level = level + 1;
      actedIds.add(actorId);
      return { ok: true, detail: `upgrade castle to level ${actor.level}`, upgradedTo: actor.level };
    }

    case 'trade': {
      // The Base dispatches a Caravan carrying resources or one of your units to
      // another player (referenced by display name). It travels the map and can be
      // looted by enemy soldiers en route.
      if (actor.type !== 'base') return { ok: false, reason: 'only the Base can trade' };
      const toName = order.to_player ?? order.to;
      if (typeof toName !== 'string' || !toName.trim()) return { ok: false, reason: 'trade needs a to_player name' };
      const recipient = game.players.find((pl) => pl.alive && pl.name === toName && pl.id !== playerId);
      if (!recipient) return { ok: false, reason: `no living player named '${toName}'` };
      const cell = firstFreeAdjacent(game, actor);
      if (!cell) return { ok: false, reason: 'no free cell to dispatch the caravan' };

      let payload;
      if (order.unit != null) {
        const u = game.entities.find((e) => e.id === order.unit);
        if (!u) return { ok: false, reason: `unknown unit '${order.unit}'` };
        if (u.owner !== playerId) return { ok: false, reason: 'that unit is not yours' };
        if (ENTITY[u.type].kind !== 'unit') return { ok: false, reason: 'can only trade a worker or soldier' };
        if (actedIds.has(u.id)) return { ok: false, reason: `unit '${u.id}' already acted` };
        payload = { unit: { type: u.type, hp: u.hp } };
        removeEntity(game, u.id);
        actedIds.add(u.id);
      } else {
        const amount = Math.floor(order.resource ?? order.amount ?? 0);
        if (!(amount > 0)) return { ok: false, reason: 'trade needs resource > 0 or a unit' };
        if (p.resources < amount) return { ok: false, reason: `not enough resources (have ${p.resources})` };
        p.resources -= amount;
        payload = { resource: amount };
      }

      const destBase = game.entities.find((e) => e.owner === recipient.id && e.type === 'base');
      const dist0 = (destBase && routeDistance(game, cell, destBase, playerId)) || (destBase ? manhattan(cell, destBase) : 1);
      const id = newId(game, 'caravan');
      game.entities.push({
        id,
        owner: playerId,
        type: 'caravan',
        x: cell.x,
        y: cell.y,
        hp: ENTITY.caravan.hp,
        dest: recipient.id,
        payload,
        age: 0,
        dist0, // total journey length, for progress %
        progress: 0,
      });
      actedIds.add(actorId);
      return { ok: true, detail: `trade ${describePayload(payload)} to ${recipient.name}`, created: id };
    }

    default:
      return { ok: false, reason: `unknown action '${action}'` };
  }
}

// Describe a caravan payload for logs / chat / tooltips.
export function describePayload(payload) {
  if (!payload) return 'cargo';
  if (payload.resource) return `${payload.resource} resources`;
  if (payload.unit) return `a ${payload.unit.type}`;
  return 'cargo';
}

// Give a payload to a player: resources add to stock; a unit is placed on a free
// cell near `nearXY` (falling back to near their base). Returns a small report.
function deliverPayload(game, payload, toPlayerId, nearXY) {
  const p = playerById(game, toPlayerId);
  if (!p || !p.alive || !payload) return { lost: true };
  if (payload.resource) {
    p.resources += payload.resource;
    return { resource: payload.resource };
  }
  if (payload.unit) {
    const base = game.entities.find((e) => e.owner === toPlayerId && e.type === 'base');
    const cell = freeCellNear(game, nearXY) || (base ? firstFreeAdjacent(game, base) : null);
    if (cell) {
      game.entities.push({
        id: newId(game, 'unit'),
        owner: toPlayerId,
        type: payload.unit.type,
        x: cell.x,
        y: cell.y,
        hp: payload.unit.hp,
      });
      return { unit: payload.unit.type };
    }
    return { unit: payload.unit.type, lost: true };
  }
  return {};
}

// Advance every caravan one step toward its recipient's base; deliver on arrival,
// refund the sender if the recipient is gone or the trip times out. Call once at
// the start of each turn. Returns a list of events for the log.
export function transitCaravans(game) {
  const events = [];
  for (const c of game.entities.filter((e) => e.type === 'caravan')) {
    c.age = (c.age || 0) + 1;
    const recipient = playerById(game, c.dest);
    const base = recipient && recipient.alive ? game.entities.find((e) => e.owner === c.dest && e.type === 'base') : null;

    if (!base || c.age > CARAVAN_TIMEOUT) {
      deliverPayload(game, c.payload, c.owner, { x: c.x, y: c.y }); // refund sender
      removeEntity(game, c.id);
      events.push({ caravan: c.id, refunded: true, to: c.owner, cargo: describePayload(c.payload) });
      continue;
    }
    if (manhattan(c, base) <= 1) {
      deliverPayload(game, c.payload, c.dest, { x: c.x, y: c.y });
      removeEntity(game, c.id);
      events.push({ caravan: c.id, delivered: true, to: c.dest, cargo: describePayload(c.payload) });
      continue;
    }
    const step = routeStep(game, c, base, c.owner);
    if (step) {
      c.x = step.x;
      c.y = step.y;
    }
    if (manhattan(c, base) <= 1) {
      deliverPayload(game, c.payload, c.dest, { x: c.x, y: c.y });
      removeEntity(game, c.id);
      events.push({ caravan: c.id, delivered: true, to: c.dest, cargo: describePayload(c.payload) });
      continue;
    }
    // Still travelling — refresh how far along the journey it is.
    c.progress = caravanProgress(game, c, base);
  }
  return events;
}

// ---------------------------------------------------------------------------
// Effects upkeep + win condition
// ---------------------------------------------------------------------------

export function decrementEffects(game) {
  for (const p of game.players) {
    p.activeEffects = p.activeEffects
      .map((e) => ({ ...e, turnsLeft: e.turnsLeft - 1 }))
      .filter((e) => e.turnsLeft > 0);
  }
}

export function scoreOf(game, playerId) {
  const p = playerById(game, playerId);
  const units = game.entities.filter((e) => e.owner === playerId && ENTITY[e.type].kind === 'unit').length;
  return units + p.resources + p.totalHarvested;
}

// Returns { ended, winnerId|null, reason, scores? }.
export function evaluateEnd(game, turn) {
  const alive = game.players.filter((p) => p.alive);
  if (alive.length <= 1) {
    if (alive.length === 1) return { ended: true, winnerId: alive[0].id, reason: 'last base standing' };
    return { ended: true, winnerId: null, reason: 'no survivors — draw' };
  }
  if (turn >= (game.config.maxTurns ?? MAX_TURNS)) {
    const scores = alive
      .map((p) => ({ id: p.id, name: p.name, score: scoreOf(game, p.id) }))
      .sort((a, b) => b.score - a.score);
    const top = scores[0];
    const tie = scores.filter((s) => s.score === top.score).length > 1;
    return {
      ended: true,
      winnerId: tie ? null : top.id,
      reason: tie ? `turn cap reached — tie at ${top.score}` : 'turn cap reached — highest score',
      scores,
    };
  }
  return { ended: false };
}
