// Headless verification (GDD §12 step 4): run a full mock game with NO LLM and
// no UI, asserting the engine + loop reach a real ending. Run: npm run sim
import { createGame, generateMap, makePlayer, placeStartingUnits, computeVisibleCells } from '../src/engine.js';
import { GameRunner } from '../src/game.js';
import { buildTurnView } from '../src/prompts.js';
import { COLORS } from '../src/rules.js';

function assert(cond, msg) {
  if (!cond) {
    console.error('ASSERT FAILED:', msg);
    process.exit(1);
  }
}

const NAMES = ['Aria', 'Borg', 'Cyl', 'Dun'];
const STARTS = [
  { x: 2, y: 2 },
  { x: 29, y: 29 },
  { x: 29, y: 2 },
  { x: 2, y: 29 },
];

const NPLAYERS = 4;
const game = createGame({});
for (let i = 0; i < NPLAYERS; i++) {
  game.players.push(
    makePlayer({ id: `p${i}`, name: NAMES[i], model: 'mock', color: COLORS[i], startCell: STARTS[i] })
  );
}
generateMap(game, { resources: 10, obstacles: 12, avoid: STARTS });
placeStartingUnits(game);

// --- Fog-of-war sanity check before the loop ---
const vis = computeVisibleCells(game, 'p0');
assert(vis.length > 0, 'p0 should see at least its own cells');
const view = buildTurnView(game, 'p0');
assert(view.you.name === 'Aria', 'view.you.name');
assert(view.you.resources === 5, 'starting resources should be 5');
assert(Array.isArray(view.visible_cells), 'visible_cells is an array');
for (const c of view.visible_cells) {
  assert(!('owner' in (c.content || {})), 'enemy cells must never reveal owner');
}

let updates = 0;
const runner = new GameRunner(game, { apiKey: '', delayMs: 0, autoplay: true, onUpdate: () => { updates++; } });

console.log(`Starting headless mock game: ${NPLAYERS} players on ${game.grid.width}x${game.grid.height}...`);
const winner = await runner.run();

assert(game.phase === 'ended', `game should end (phase=${game.phase})`);
assert(winner && typeof winner === 'object', 'a winner verdict object should be set');
assert(runner.log.length >= 1, 'log should contain entries');
assert(updates > 0, 'onUpdate should have fired');

const winnerPlayer = winner.winnerId ? game.players.find((p) => p.id === winner.winnerId) : null;
console.log('--- RESULT ---');
console.log('turns played :', game.turn);
console.log('reason       :', winner.reason);
console.log('winner       :', winnerPlayer ? `${winnerPlayer.name} (${winnerPlayer.race})` : 'draw / none');
if (winner.scores) console.log('scores       :', winner.scores.map((s) => `${s.name}:${s.score}`).join('  '));
console.log('alive players:', game.players.filter((p) => p.alive).map((p) => p.name).join(', ') || '(none)');
console.log('chat lines   :', game.chat.length);
console.log('log records  :', runner.log.length, '(1 per race choice + 1 per turn)');
console.log('entities left:', game.entities.length);

// A couple of invariants on the final state.
const bases = game.entities.filter((e) => e.type === 'base');
assert(bases.length === game.players.filter((p) => p.alive).length, 'one base per alive player');
for (const p of game.players) {
  assert(p.resources >= 0, `${p.name} resources non-negative`);
}

console.log('\nOK — engine + loop verified headless.');
