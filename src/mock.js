// mock.js — a local scripted "AI" used when a player's model id is "mock".
// Lets you play / verify the whole loop with no API key. It produces valid-looking
// JSON decisions; the engine still validates and drops anything illegal. It also
// exercises alliances, walls, cannons and trades so the demo shows them off.

import { ENTITY, RACES, UPGRADE_COST } from './rules.js';
import { ORTHO, inBounds, tileAt, getEntityAt, popCount, popMax, freeForUnit, areAllied, alliesOf, allianceOffersTo, recolteCap } from './engine.js';

const TAUNTS = [
  'Bow before me.',
  'Peace? Perhaps later.',
  'My empire only grows.',
  'Who dares come closer?',
  'These resources are mine.',
  'I see you out there.',
  'An alliance, anyone?',
  'Build, build, build.',
  'God, smile upon me.',
  'You will fall like the rest.',
  'Patience is a weapon.',
  'Cross me and burn.',
];

export function mockRace(index) {
  const races = ['builders', 'warband', 'balanced'];
  const r = races[index % races.length];
  const msg =
    r === 'warband' ? 'I bring war.' : r === 'builders' ? 'I will outgrow you all.' : 'Balance in all things.';
  return { race: r, message: msg };
}

const isEnemy = (game, e, pid) => e && e.owner !== pid && !areAllied(game, e.owner, pid);

// An enemy wall tile (impassable to us) — a target for cannons.
function enemyWallAt(game, x, y, pid) {
  if (!inBounds(game, x, y)) return false;
  const t = tileAt(game, x, y);
  return t.type === 'wall' && t.owner !== pid && !areAllied(game, t.owner, pid);
}

function stepToward(game, from, target) {
  const options = ORTHO.map(([dx, dy]) => ({ x: from.x + dx, y: from.y + dy })).filter((c) =>
    freeForUnit(game, c.x, c.y, from.owner)
  );
  if (options.length === 0) return null;
  if (!target) return options[Math.floor(Math.random() * options.length)];
  options.sort(
    (a, b) =>
      Math.abs(a.x - target.x) + Math.abs(a.y - target.y) - (Math.abs(b.x - target.x) + Math.abs(b.y - target.y))
  );
  return options[0];
}

function nearestTile(game, from, pred) {
  let best = null;
  let bd = Infinity;
  for (let y = 0; y < game.grid.height; y++) {
    for (let x = 0; x < game.grid.width; x++) {
      if (!pred(game.grid.tiles[y][x])) continue;
      const d = Math.abs(x - from.x) + Math.abs(y - from.y);
      if (d < bd) {
        bd = d;
        best = { x, y };
      }
    }
  }
  return best;
}

function nearestEntity(game, from, pred) {
  let best = null;
  let bd = Infinity;
  for (const e of game.entities) {
    if (!pred(e)) continue;
    const d = Math.abs(e.x - from.x) + Math.abs(e.y - from.y);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
}

// Greedy economy-first bot. Cheats on fog (uses full state) — it's just a sparring partner.
export function mockTurn(game, playerId) {
  const p = game.players.find((x) => x.id === playerId);
  const mine = game.entities.filter((e) => e.owner === playerId);
  const orders = [];

  const workers = mine.filter((e) => e.type === 'worker');
  const soldiers = mine.filter((e) => e.type === 'soldier');
  const cannons = mine.filter((e) => e.type === 'cannon');
  const base = mine.find((e) => e.type === 'base');
  const barracks = mine.filter((e) => e.type === 'barracks');
  const habitations = mine.filter((e) => e.type === 'habitation').length;
  const hasRecolte = mine.some((e) => e.type === 'recolte');
  const upgraded = (base?.level || 1) >= 2; // level-2 castle unlocks barracks-tier military + walls
  let recolteRoom = recolteCap(game, playerId) - mine.filter((e) => e.type === 'recolte').length; // free slots

  // --- Diplomacy (free): keep at most one ally (so rivalries — and wars — remain) ---
  const others = game.players.filter((x) => x.alive && x.id !== playerId);
  if (alliesOf(game, playerId).length < 1) {
    for (const fromId of allianceOffersTo(game, playerId)) {
      if (Math.random() < 0.5) {
        const o = game.players.find((x) => x.id === fromId);
        if (o) orders.push({ action: 'ally', to_player: o.name });
      }
    }
    if (others.length && Math.random() < 0.05) {
      const t = others.filter((o) => !areAllied(game, o.id, playerId));
      if (t.length) orders.push({ action: 'ally', to_player: t[Math.floor(Math.random() * t.length)].name });
    }
  }

  for (const w of workers) {
    let did = false;
    // 1) Build a free Récolte on an adjacent resource cell, if under the active cap.
    if (recolteRoom > 0) {
      for (const [dx, dy] of ORTHO) {
        const x = w.x + dx;
        const y = w.y + dy;
        if (!inBounds(game, x, y)) continue;
        if (tileAt(game, x, y).type === 'resource' && !getEntityAt(game, x, y)) {
          orders.push({ unit: w.id, action: 'build', building: 'recolte', to: { x, y } });
          recolteRoom--;
          did = true;
          break;
        }
      }
    }
    if (did) continue;
    // 2) Only AFTER the castle is upgraded (and income exists): Barracks, Habitations, Walls.
    const needHab = popCount(game, playerId) >= popMax(game, playerId) - 1 && habitations < 2;
    if (upgraded && hasRecolte) {
      for (const [dx, dy] of ORTHO) {
        if (did) break;
        const x = w.x + dx;
        const y = w.y + dy;
        if (!inBounds(game, x, y) || tileAt(game, x, y).type !== 'empty' || getEntityAt(game, x, y)) continue;
        if (barracks.length === 0 && p.resources >= ENTITY.barracks.cost) {
          orders.push({ unit: w.id, action: 'build', building: 'barracks', to: { x, y } });
          did = true;
        } else if (needHab && p.resources >= ENTITY.habitation.cost) {
          orders.push({ unit: w.id, action: 'build', building: 'habitation', to: { x, y } });
          did = true;
        } else if (p.resources >= ENTITY.wall.cost && Math.random() < 0.15) {
          orders.push({ unit: w.id, action: 'build', building: 'wall', to: { x, y } });
          did = true;
        }
      }
      if (did) continue;
    }
    // 3) Otherwise head for the nearest resource node.
    const target = nearestTile(game, w, (t) => t.type === 'resource');
    const mv = stepToward(game, w, target);
    if (mv) orders.push({ unit: w.id, action: 'move', to: mv });
    else orders.push({ unit: w.id, action: 'idle' });
  }

  for (const s of soldiers) {
    let did = false;
    for (const [dx, dy] of ORTHO) {
      const t = getEntityAt(game, s.x + dx, s.y + dy);
      if (isEnemy(game, t, playerId)) {
        orders.push({ unit: s.id, action: 'attack', target_xy: { x: s.x + dx, y: s.y + dy } });
        did = true;
        break;
      }
    }
    if (did) continue;
    const enemy = nearestEntity(game, s, (e) => isEnemy(game, e, playerId));
    const mv = stepToward(game, s, enemy ? { x: enemy.x, y: enemy.y } : null);
    if (mv) orders.push({ unit: s.id, action: 'move', to: mv });
    else orders.push({ unit: s.id, action: 'idle' });
  }

  for (const c of cannons) {
    let did = false;
    // Cannons attack adjacent enemy entities, or breach an adjacent enemy wall.
    for (const [dx, dy] of ORTHO) {
      const x = c.x + dx;
      const y = c.y + dy;
      const t = getEntityAt(game, x, y);
      if (isEnemy(game, t, playerId) || enemyWallAt(game, x, y, playerId)) {
        orders.push({ unit: c.id, action: 'attack', target_xy: { x, y } });
        did = true;
        break;
      }
    }
    if (did) continue;
    const enemy = nearestEntity(game, c, (e) => isEnemy(game, e, playerId));
    const mv = stepToward(game, c, enemy ? { x: enemy.x, y: enemy.y } : null);
    if (mv) orders.push({ unit: c.id, action: 'move', to: mv });
    else orders.push({ unit: c.id, action: 'idle' });
  }

  // Base: level 1 → grow worker/income then SAVE UP and UPGRADE. Level 2 → trade / keep workers.
  const popRoom = popCount(game, playerId) < popMax(game, playerId);
  if (base) {
    if (!upgraded) {
      if (p.resources >= UPGRADE_COST) {
        orders.push({ building: base.id, action: 'upgrade' });
      } else if (popRoom && workers.length < 3) {
        // train a few workers for Récolte income, keeping a buffer toward the upgrade
        const reserve = hasRecolte ? 0 : ENTITY.recolte.cost;
        if (p.resources - ENTITY.worker.cost >= reserve) {
          orders.push({ building: base.id, action: 'train', unit_type: 'worker' });
        }
      }
    } else if (others.length && p.resources >= 4 && Math.random() < 0.3) {
      const target = others[Math.floor(Math.random() * others.length)];
      orders.push({ building: base.id, action: 'trade', to_player: target.name, resource: 2 });
    } else if (popRoom && workers.length < 3 && p.resources >= ENTITY.worker.cost) {
      orders.push({ building: base.id, action: 'train', unit_type: 'worker' });
    }
  }
  // Barracks: mostly soldiers, sometimes a cannon (to breach walls).
  for (const b of barracks) {
    if (popCount(game, playerId) >= popMax(game, playerId)) break;
    if (p.resources >= ENTITY.cannon.cost && Math.random() < 0.45) {
      orders.push({ building: b.id, action: 'train', unit_type: 'cannon' });
    } else if (p.resources >= RACES[p.race || 'balanced'].soldierCost) {
      orders.push({ building: b.id, action: 'train', unit_type: 'soldier' });
    }
  }

  const message = Math.random() < 0.3 ? TAUNTS[Math.floor(Math.random() * TAUNTS.length)] : '';
  return { message, orders };
}
