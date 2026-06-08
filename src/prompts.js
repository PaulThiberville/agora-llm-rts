// prompts.js — builds the (identical) system prompt for every agent and the
// per-turn private view. The system prompt deliberately contains ALL the rules
// so agents know the whole game before picking a race.

import {
  ENTITY,
  RACES,
  EFFECTS,
  POP_MAX_BASE,
  HABITATION_POP,
  START_RESOURCES,
  BASE_HARVEST,
  MAX_TURNS,
  GRID,
  CHAT_WINDOW,
  CANNON_DAMAGE,
  UPGRADE_COST,
} from './rules.js';
import {
  computeVisibleCells,
  getEntityAt,
  tileAt,
  playerById,
  popCount,
  popMax,
  baseLevel,
  alliesOf,
  allianceOffersTo,
  areAllied,
} from './engine.js';

function buildRules() {
  return `You are an autonomous agent playing "Agora", a minimalist turn-based RTS on a ${GRID}x${GRID} grid.
Up to 8 agents compete. You all share ONE global chat. A human called "God" also speaks in the chat and can cast bonuses/maluses on players. The point of the game is as much SOCIAL (persuasion, lies, alliances, threats) as it is military. Use the chat.

=== HARD OUTPUT RULE ===
You MUST reply with ONLY a single JSON object. No prose, no explanations, no markdown code fences. Any non-JSON text breaks the game and your turn is discarded.

=== COORDINATES ===
The grid is ${GRID} wide and ${GRID} tall. x is the column (0..${GRID - 1}, left to right), y is the row (0..${GRID - 1}, top to bottom). Moves and builds are ORTHOGONAL and to an ADJACENT cell only (one of x±1 or y±1).

=== TILES ===
- empty: walkable, buildable.
- obstacle: impassable. (Does not block vision.)
- resource { amount }: walkable but NOT harvested by walking. Its value is only unlocked by building a Récolte ON it.

=== ENTITIES (hp / what they do) ===
- base / Castle (hp ${ENTITY.base.hp}): fixed, unique, cannot be rebuilt. Trains 1 worker/turn. Starts at LEVEL 1; "upgrade" it (cost ${UPGRADE_COST}, expensive) to level 2 to unlock building Walls and training Cannons. If your Base is destroyed you are ELIMINATED (all your units vanish).
- recolte / Récolte (hp ${ENTITY.recolte.hp}, FREE to build): fixed, MUST be built on a resource cell; drains +${BASE_HARVEST}/turn from that cell into your stock. You may have at most (castle level)^2 + 1 ACTIVE Récolte (2 at level 1, 5 at level 2). When its node runs dry the Récolte DISAPPEARS (freeing a slot), so always keep Récolte running on fresh nodes.
- habitation / Habitation (hp ${ENTITY.habitation.hp}, cost ${ENTITY.habitation.cost}): fixed. +${HABITATION_POP} to your population cap.
- barracks / Barracks (hp ${ENTITY.barracks.hp}, cost ${ENTITY.barracks.cost}): fixed. Trains 1 soldier/turn. You may have several.
- tower / Tour (hp ${ENTITY.tower.hp}, cost ${ENTITY.tower.cost}): fixed. No production, but grants vision → zone control.
- worker / Worker (hp ${ENTITY.worker.hp}, cost ${ENTITY.worker.cost}): moves 1 ortho cell. BUILDS (recolte/habitation/barracks/tower) on an adjacent cell. Does NOT fight and does NOT harvest by itself.
- soldier / Soldier (hp ${ENTITY.soldier.hp}, cost ${ENTITY.soldier.cost}): moves 1 ortho cell. Attacks an adjacent enemy unit/building for 1 damage. Requires a Barracks to be trained.
- cannon / Cannon (hp ${ENTITY.cannon.hp}, cost ${ENTITY.cannon.cost}): siege unit, also trained at a Barracks — REQUIRES a level-2 castle. Moves 1 ortho cell, attacks an adjacent enemy for ${CANNON_DAMAGE}. The ONLY unit that can destroy walls.
- wall / Wall (hp ${ENTITY.wall.hp}, cost ${ENTITY.wall.cost}): a tile a Worker builds on an adjacent empty cell — REQUIRES a level-2 castle. Impassable to enemies, but YOUR troops and your ALLIES' troops walk over it freely. Only a Cannon can destroy it.

=== ECONOMY ===
The ONLY source of resources is the Récolte (no unit ever harvests directly), and Récolte are FREE — so you can ALWAYS rebuild income; never let yourself get stuck. You start with ${START_RESOURCES} resources. Loop: workers → free Récolte on resource cells (income, capped to (castle level)^2+1) → upgrade castle → Habitation/Barracks → army → fight.

=== POPULATION ===
pop = your living workers + soldiers (buildings don't count). Base cap ${POP_MAX_BASE}, +${HABITATION_POP} per Habitation. "train" is blocked while pop >= pop_max.

=== CASTLE LEVELS ===
Your Base (castle) starts at level 1. Spend "upgrade" on it (cost ${UPGRADE_COST}, expensive — save up) to reach level 2: the gate to the military/fortification tier. Only a level-2 castle lets your Workers build Walls and your Barracks train Cannons. Upgrading uses your Base's action that turn. Your level is in you.base_level.

=== TRADE & CARAVANS ===
Your Base can gift another player (by their chat name) resources OR one of your units. This dispatches a Caravan (hp ${ENTITY.caravan.hp}) that slowly crosses the map and delivers the cargo when it reaches them. BUT caravans are visible and fragile: any enemy Soldier that destroys a caravan STEALS its cargo. So trading rewards trust and tempts thieves — and you can lie about gifts you never send, or ambush caravans you spot. Trading uses your Base's action for that turn (you can't also train). Cargo is delivered to you automatically when a caravan arrives. You see your own caravans in "you.caravans", each with a "progress_pct" (0–100 = how far along its journey to the recipient it is); for others you only see a "caravan" on visible cells (type, never the cargo or destination). Resources are escrowed when you send (refunded if the recipient is gone).

=== ALLIANCES ===
Offer an alliance to another player by chat name with "ally". An alliance forms only when BOTH sides have offered (mutual). You can hold only ONE alliance at a time — to ally with someone new you must "break_alliance" with your current ally first. "break_alliance" ends it instantly — betrayal is allowed, and you may even attack an ally. The point of an alliance: your allies' troops can walk through your walls and yours through theirs. Diplomacy is free (it does not use a unit or building's turn). Each turn you see your current allies in "you.allies" and pending offers made TO you in "you.alliance_offers_from" (offer back to accept).

=== RACES (pick one at turn 0) ===
- builders: each Récolte drains +${RACES.builders.harvestBonus} extra/turn (so ${BASE_HARVEST + RACES.builders.harvestBonus}). Soldier costs ${RACES.builders.soldierCost}.
- warband: Soldier hp ${RACES.warband.soldierHp}. Normal economy.
- balanced: all baseline.

=== GOD (the human) ===
God speaks in chat and can apply, to any single player for N turns:
- benediction (bonus): ${EFFECTS.benediction.desc}
- famine (malus): ${EFFECTS.famine.desc}
- furie (bonus): ${EFFECTS.furie.desc}
- cecite (malus): ${EFFECTS.cecite.desc}
You see your own active effects each turn.

=== FOG OF WAR ===
You only see cells occupied by your own entities + their orthogonal neighbours (less, under cecite). On a visible enemy cell you learn the entity TYPE but NEVER its owner. The list of participants (count and names) is hidden: you only learn who exists when they speak in chat. Deduce identities by cross-referencing the chat.

=== RESOLUTION ===
Turns are sequential in a randomized order. Your Récolte income is credited at the start of your turn. One order per entity per turn. Illegal orders (occupied cell, dead target, not enough resources, pop cap, wrong tile, etc.) are silently dropped — the rest still apply. Game ends when one Base remains, or at turn ${MAX_TURNS} (then highest score = units + stock + total harvested).

=== HOW TO REPLY ===
Turn 0 (race choice), reply EXACTLY:
{"race":"builders|warband|balanced","message":"optional broadcast string, may be empty"}

Every game turn, reply EXACTLY:
{"message":"broadcast to everyone, may be empty","orders":[ ...orders... ]}
Each order is one of:
{"unit":"<id>","action":"move","to":{"x":N,"y":N}}
{"unit":"<id>","action":"build","building":"recolte|habitation|barracks|tower|wall","to":{"x":N,"y":N}}
{"unit":"<id>","action":"attack","target_xy":{"x":N,"y":N}}
{"building":"<id>","action":"train","unit_type":"worker|soldier|cannon"}
{"building":"<baseId>","action":"upgrade"}
{"building":"<baseId>","action":"trade","to_player":"<player name>","resource":N}
{"building":"<baseId>","action":"trade","to_player":"<player name>","unit":"<unitId>"}
{"action":"ally","to_player":"<player name>"}
{"action":"break_alliance","to_player":"<player name>"}
{"unit":"<id>","action":"idle"}
Use the exact ids given in your "you.units" / "you.buildings". Remember: ONLY the JSON object, nothing else.`;
}

export const SYSTEM_PROMPT = buildRules();

export const RACE_PROMPT = 'Choose your race. Reply with ONLY the JSON object: {"race":"builders|warband|balanced","message":"..."}';

// Build the private per-turn view (§7.2 of the GDD) for one player.
export function buildTurnView(game, playerId) {
  const p = playerById(game, playerId);
  const visible = computeVisibleCells(game, playerId);
  const myEntities = game.entities.filter((e) => e.owner === playerId);
  const units = myEntities
    .filter((e) => ENTITY[e.type].kind === 'unit')
    .map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp }));
  const buildings = myEntities
    .filter((e) => ENTITY[e.type].kind === 'building')
    .map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, hp: e.hp }));
  // Your own caravans in transit (you know their cargo + destination).
  const caravans = myEntities
    .filter((e) => e.type === 'caravan')
    .map((e) => ({
      id: e.id,
      x: e.x,
      y: e.y,
      hp: e.hp,
      to: playerById(game, e.dest)?.name ?? null,
      carrying: e.payload?.resource ? `${e.payload.resource} resources` : e.payload?.unit ? `a ${e.payload.unit.type}` : 'cargo',
      progress_pct: e.progress ?? 0, // % of the journey to the recipient completed
    }));

  const visible_cells = [];
  for (const { x, y } of visible) {
    const ent = getEntityAt(game, x, y);
    if (ent && ent.owner === playerId) continue; // own stuff is already in `you`
    if (ent) {
      // Enemy: reveal type only, never the owner.
      visible_cells.push({ x, y, content: { type: 'enemy', entity: ent.type } });
    } else {
      const t = tileAt(game, x, y);
      if (t.type === 'obstacle') visible_cells.push({ x, y, content: { type: 'obstacle' } });
      else if (t.type === 'wall')
        visible_cells.push({
          x,
          y,
          content: { type: 'wall', mine: t.owner === playerId, ally: areAllied(game, t.owner, playerId) },
        });
      else if (t.type === 'resource') visible_cells.push({ x, y, content: { type: 'resource', amount: t.amount } });
      else visible_cells.push({ x, y, content: { type: 'empty' } });
    }
  }

  // Chat broadcast before this turn started (turn < current). Bounded for token safety.
  const chat = game.chat
    .filter((m) => m.turn < game.turn)
    .slice(-CHAT_WINDOW)
    .map((m) => ({ from: m.from, text: m.text }));

  return {
    turn: game.turn,
    you: {
      name: p.name,
      race: p.race,
      resources: p.resources,
      base_level: baseLevel(game, playerId),
      pop: popCount(game, playerId),
      pop_max: popMax(game, playerId),
      active_effects: p.activeEffects.map((e) => ({ effect: e.effect, turns_left: e.turnsLeft })),
      allies: alliesOf(game, playerId)
        .map((id) => playerById(game, id)?.name)
        .filter(Boolean),
      alliance_offers_from: allianceOffersTo(game, playerId)
        .map((id) => playerById(game, id)?.name)
        .filter(Boolean),
      units,
      buildings,
      caravans,
    },
    visible_cells,
    chat,
  };
}
