// Setup.jsx — configure a game before launch: an editable 32×32 map (left-click
// toggles an obstacle, right-click toggles a resource), 2–8 players (name / model /
// start cell), map regeneration, and the launch button.

import { useEffect, useMemo, useState } from 'react';
import { createGame, generateMap } from '../engine.js';
import { fetchModelCatalog } from '../llm.js';
import { COLORS, FALLBACK_FREE_MODELS, FALLBACK_PAID_MODELS, GRID, RESOURCE_MIN, RESOURCE_MAX } from '../rules.js';
import Board from './Board.jsx';

const PRESET_STARTS = [
  { x: 1, y: 1 },
  { x: GRID - 2, y: GRID - 2 },
  { x: GRID - 2, y: 1 },
  { x: 1, y: GRID - 2 },
  { x: Math.floor(GRID / 2), y: 0 },
  { x: Math.floor(GRID / 2) - 1, y: GRID - 1 },
  { x: 0, y: Math.floor(GRID / 2) },
  { x: GRID - 1, y: Math.floor(GRID / 2) - 1 },
];

function genTiles(avoid) {
  const g = createGame({});
  generateMap(g, { avoid });
  return g.grid.tiles;
}

const randAmount = () => Math.floor(Math.random() * (RESOURCE_MAX - RESOURCE_MIN + 1)) + RESOURCE_MIN;

export default function Setup({ apiKey, onStart }) {
  const [players, setPlayers] = useState(() => [
    { name: 'Aria', model: 'mock', startCell: PRESET_STARTS[0] },
    { name: 'Borg', model: 'mock', startCell: PRESET_STARTS[1] },
  ]);
  const [tiles, setTiles] = useState(() => genTiles(PRESET_STARTS.slice(0, 2)));
  const [placingFor, setPlacingFor] = useState(null); // player index awaiting a start-cell click

  // Live model catalog (free vs paid) for the model selector; falls back if it fails.
  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchModelCatalog(apiKey)
      .then((c) => alive && setCatalog(c))
      .catch((e) => alive && setCatalogError(String(e?.message || e)));
    return () => {
      alive = false;
    };
  }, [apiKey]);
  const freeModels = catalog?.free ?? FALLBACK_FREE_MODELS;
  const paidModels = catalog?.paid ?? FALLBACK_PAID_MODELS;
  const knownModels = useMemo(() => new Set(['mock', ...freeModels, ...paidModels]), [freeModels, paidModels]);

  const startCells = players.map((p) => p.startCell).filter(Boolean);
  const startKey = (c) => `${c.x},${c.y}`;
  const startSet = useMemo(() => new Set(startCells.map(startKey)), [players]);

  const isStartCell = (x, y) => startSet.has(`${x},${y}`);

  const setTile = (x, y, tile) => {
    setTiles((prev) => prev.map((row, ry) => (ry === y ? row.map((t, rx) => (rx === x ? tile : t)) : row)));
  };

  const handleCellClick = (x, y) => {
    if (placingFor != null) {
      // Assign this cell as the player's start (must be free of obstacle/another start).
      if (isStartCell(x, y)) return;
      setTile(x, y, { type: 'empty' });
      setPlayers((prev) => prev.map((p, i) => (i === placingFor ? { ...p, startCell: { x, y } } : p)));
      setPlacingFor(null);
      return;
    }
    if (isStartCell(x, y)) return; // don't bury a start cell
    const t = tiles[y][x];
    setTile(x, y, t.type === 'obstacle' ? { type: 'empty' } : { type: 'obstacle' });
  };

  const handleCellRightClick = (x, y) => {
    if (placingFor != null || isStartCell(x, y)) return;
    const t = tiles[y][x];
    setTile(x, y, t.type === 'resource' ? { type: 'empty' } : { type: 'resource', amount: randAmount() });
  };

  const regenerate = () => setTiles(genTiles(startCells));

  const addPlayer = () => {
    if (players.length >= 8) return;
    const used = new Set(startCells.map(startKey));
    const freePreset = PRESET_STARTS.find((c) => !used.has(startKey(c)) && tiles[c.y][c.x].type !== 'obstacle');
    const fallback = (() => {
      for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
        if (!used.has(`${x},${y}`) && tiles[y][x].type === 'empty') return { x, y };
      }
      return { x: 0, y: 0 };
    })();
    const startCell = freePreset || fallback;
    setTiles((prev) => prev.map((row, ry) => (ry === startCell.y ? row.map((t, rx) => (rx === startCell.x ? { type: 'empty' } : t)) : row)));
    setPlayers((prev) => [
      ...prev,
      { name: `Player ${prev.length + 1}`, model: 'mock', startCell },
    ]);
  };

  const removePlayer = (i) => {
    setPlayers((prev) => prev.filter((_, idx) => idx !== i));
    if (placingFor === i) setPlacingFor(null);
  };

  const updatePlayer = (i, patch) => setPlayers((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...patch } : p)));

  const canLaunch = players.length >= 2 && players.every((p) => p.startCell && p.name.trim() && p.model.trim());

  const launch = () => {
    if (!canLaunch) return;
    onStart({ players: players.map((p) => ({ ...p, name: p.name.trim(), model: p.model.trim() })), tiles });
  };

  const startMarkers = players
    .map((p, i) => (p.startCell ? { ...p.startCell, color: COLORS[i % 8], label: String(i + 1) } : null))
    .filter(Boolean);

  return (
    <div className="flex flex-col lg:flex-row gap-6 p-5 max-w-6xl mx-auto">
      {/* Map */}
      <div className="flex-shrink-0">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-bold">Map</h2>
          <button onClick={regenerate} className="text-sm border border-neutral-300 rounded-md px-3 py-1 hover:bg-neutral-50">
            Regenerate
          </button>
        </div>
        <div className="border border-neutral-200 rounded-lg p-2 inline-block">
          <Board
            grid={{ width: GRID, height: GRID, tiles }}
            players={players.map((p, i) => ({ id: `p${i}`, color: COLORS[i % 8] }))}
            cellSize={20}
            onCellClick={handleCellClick}
            onCellRightClick={handleCellRightClick}
            startMarkers={startMarkers}
            highlightCells={placingFor != null ? [] : []}
          />
        </div>
        <p className="text-xs text-neutral-500 mt-2">
          {placingFor != null ? (
            <span className="text-neutral-900 font-medium">
              Click a cell to set the start for {players[placingFor]?.name}. (Esc-free: click any empty cell.)
            </span>
          ) : (
            <>Left-click: toggle obstacle ▪ · Right-click: toggle resource ◆ · Numbered dashes are start cells.</>
          )}
        </p>
        <div className="flex gap-4 mt-2 text-xs text-neutral-500">
          <span>◆ resource</span>
          <span>▪ obstacle</span>
          <span>{tiles.flat().filter((t) => t.type === 'resource').length} resources</span>
          <span>{tiles.flat().filter((t) => t.type === 'obstacle').length} obstacles</span>
        </div>
      </div>

      {/* Players */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-bold">Players ({players.length}/8)</h2>
          <button
            onClick={addPlayer}
            disabled={players.length >= 8}
            className="text-sm border border-neutral-300 rounded-md px-3 py-1 hover:bg-neutral-50 disabled:opacity-40"
          >
            + Add player
          </button>
        </div>

        <div className="space-y-2">
          {players.map((p, i) => (
            <div key={i} className="border border-neutral-200 rounded-lg p-3 flex flex-wrap items-center gap-2">
              <span className="w-4 h-4 rounded-sm flex-shrink-0" style={{ background: COLORS[i % 8] }} title="player color" />
              <input
                value={p.name}
                onChange={(e) => updatePlayer(i, { name: e.target.value })}
                placeholder="Name"
                className="w-28 border border-neutral-300 rounded-md px-2 py-1 text-sm"
              />
              <select
                value={p.model}
                onChange={(e) => updatePlayer(i, { model: e.target.value })}
                className="flex-1 min-w-[200px] border border-neutral-300 rounded-md px-2 py-1 text-sm font-mono bg-white"
              >
                <optgroup label="script">
                  <option value="mock">mock</option>
                </optgroup>
                <optgroup label={`free (${freeModels.length})`}>
                  {freeModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={`paid (${paidModels.length})`}>
                  {paidModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </optgroup>
                {!knownModels.has(p.model) && (
                  <optgroup label="custom">
                    <option value={p.model}>{p.model}</option>
                  </optgroup>
                )}
              </select>
              <button
                onClick={() => setPlacingFor(placingFor === i ? null : i)}
                className={`text-xs rounded-md px-2 py-1 border ${
                  placingFor === i ? 'bg-neutral-900 text-white border-neutral-900' : 'border-neutral-300 hover:bg-neutral-50'
                }`}
                title="Then click a cell on the map"
              >
                {p.startCell ? `start ${p.startCell.x},${p.startCell.y}` : 'set start'}
              </button>
              <button
                onClick={() => removePlayer(i)}
                disabled={players.length <= 2}
                className="text-xs text-red-600 px-2 py-1 rounded-md hover:bg-red-50 disabled:opacity-30"
                title={players.length <= 2 ? 'Need at least 2 players' : 'Remove'}
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        <div className="mt-3 text-xs text-neutral-500 leading-relaxed">
          Pick a model per player — <span className="font-mono">script</span> (mock = local bot, no API call),{' '}
          <span className="font-mono">free</span>, or <span className="font-mono">paid</span>. Mixing is fine.{' '}
          {catalogError ? (
            <span className="text-amber-600">Couldn’t load the live catalog — showing a short offline list.</span>
          ) : catalog ? (
            <span>
              {freeModels.length} free · {paidModels.length} paid models from OpenRouter.
            </span>
          ) : (
            <span>Loading model catalog…</span>
          )}
        </div>

        <button
          onClick={launch}
          disabled={!canLaunch}
          className="w-full mt-4 bg-neutral-900 text-white rounded-md py-2.5 text-sm font-semibold disabled:opacity-40 hover:bg-neutral-800 transition"
        >
          {canLaunch ? 'Launch game ▶' : 'Add ≥2 players with start cells to launch'}
        </button>
      </div>
    </div>
  );
}
