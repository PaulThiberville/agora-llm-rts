// PlayersStatus.jsx — per-player dashboard for the spectator (the human sees
// everything; this is not what agents receive). Lives in the God panel tab.

import { ENTITY, EFFECTS } from '../rules.js';
import { popMax, alliesOf, baseLevel } from '../engine.js';

const BUILDING_LABEL = { base: 'Base', recolte: 'Récolte', habitation: 'Hab.', barracks: 'Barracks', tower: 'Tower' };

// Turn a raw runner error string into a short, friendly label.
function modelErrorLabel(e) {
  if (!e) return null;
  if (/(^|[^0-9])429/.test(e)) return 'rate-limited';
  if (/(^|[^0-9])402/.test(e)) return 'needs credits';
  if (/timeout/i.test(e)) return 'timed out';
  if (/empty/i.test(e)) return 'empty reply';
  if (/unparseable|invalid json/i.test(e)) return 'bad JSON';
  if (/(^|[^0-9])40[0-9]/.test(e)) return 'provider error';
  return 'model error';
}

function Stat({ label, value }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-neutral-400">{label}</div>
      <div className="text-neutral-800 truncate">{value}</div>
    </div>
  );
}

export default function PlayersStatus({ snap, thinkingPlayerId }) {
  const { players = [], entities = [] } = snap || {};

  const tiles = snap?.grid?.tiles || [];
  const wallsOf = (pid) => tiles.reduce((n, row) => n + row.filter((t) => t.type === 'wall' && t.owner === pid).length, 0);
  const nameOf = (id) => players.find((p) => p.id === id)?.name || id;

  const statsOf = (pid) => {
    let workers = 0;
    let soldiers = 0;
    let cannons = 0;
    let caravans = 0;
    const buildings = {};
    for (const e of entities) {
      if (e.owner !== pid) continue;
      if (e.type === 'worker') workers++;
      else if (e.type === 'soldier') soldiers++;
      else if (e.type === 'cannon') cannons++;
      else if (e.type === 'caravan') caravans++;
      else buildings[e.type] = (buildings[e.type] || 0) + 1;
    }
    return { workers, soldiers, cannons, caravans, buildings };
  };

  return (
    <div className="border border-neutral-200 rounded-lg p-3">
      <div className="text-sm font-semibold mb-2">Players</div>
      <div className="space-y-2">
        {players.map((p) => {
          const dead = !p.alive;
          const thinking = thinkingPlayerId === p.id;
          const { workers, soldiers, cannons, caravans, buildings } = statsOf(p.id);
          const pop = workers + soldiers + cannons;
          const max = popMax(snap, p.id);
          const walls = wallsOf(p.id);
          const lvl = baseLevel(snap, p.id);
          const allies = alliesOf(snap, p.id).map(nameOf);
          const buildingStr =
            Object.entries(buildings)
              .map(([k, n]) => `${n} ${BUILDING_LABEL[k] || k}`)
              .join(', ') || '—';

          return (
            <div
              key={p.id}
              className={`rounded-lg border p-2 transition ${dead ? 'opacity-50' : ''} ${
                thinking ? 'ring-1 ring-neutral-400 bg-neutral-50' : ''
              }`}
              style={{ borderColor: '#e5e5e5', borderLeft: `3px solid ${p.color}` }}
            >
              {/* header: name + race */}
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: p.color }} />
                <span className="font-semibold text-sm truncate">{p.name}</span>
                {dead && (
                  <span title="eliminated" className="text-red-600 text-xs">
                    ✝ out
                  </span>
                )}
                {!dead && (
                  <span
                    className={`ml-auto text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0 font-medium ${
                      lvl >= 2 ? 'bg-amber-100 text-amber-700' : 'bg-neutral-100 text-neutral-500'
                    }`}
                    title="Castle level"
                  >
                    🏰 Lv {lvl}
                  </span>
                )}
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-100 text-neutral-600 flex-shrink-0 ${
                    dead ? 'ml-auto' : ''
                  }`}
                >
                  {p.race || '—'}
                </span>
              </div>

              {/* model id + thinking / error */}
              <div className="flex items-center gap-1.5 mt-1">
                <span className="text-[10px] text-neutral-400 font-mono truncate" title={p.model}>
                  {p.model}
                </span>
                {thinking && <span className="text-[10px] text-neutral-500 animate-pulse flex-shrink-0">thinking…</span>}
                {!dead && p.lastError && (
                  <span
                    className="text-[10px] px-1 rounded bg-amber-100 text-amber-700 flex-shrink-0"
                    title={p.lastError}
                  >
                    ⚠ {modelErrorLabel(p.lastError)}
                  </span>
                )}
              </div>

              {!dead && (
                <>
                  {/* stats */}
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <Stat label="Resources" value={`◆ ${p.resources}`} />
                    <Stat label="Harvested" value={`⛏ ${p.totalHarvested}`} />
                    <Stat
                      label="Units"
                      value={`${workers}W · ${soldiers}S · ${cannons}C${caravans ? ` · ${caravans}🛒` : ''}`}
                    />
                    <Stat label="Buildings" value={walls ? `${buildingStr === '—' ? '' : `${buildingStr}, `}${walls} Wall` : buildingStr} />
                    <div className="col-span-2">
                      <div className="flex items-center justify-between text-[10px] uppercase tracking-wide text-neutral-400">
                        <span>Population</span>
                        <span className="text-neutral-700 normal-case tracking-normal">
                          {pop}/{max}
                        </span>
                      </div>
                      <div className="h-1.5 bg-neutral-100 rounded-full overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${max ? Math.min(100, (pop / max) * 100) : 0}%`, background: p.color }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* active effects (bonus / malus) with remaining turns */}
                  <div className="mt-2 pt-2 border-t border-neutral-100">
                    <div className="text-[10px] uppercase tracking-wide text-neutral-400 mb-1">Active effects</div>
                    {p.activeEffects?.length ? (
                      <div className="flex flex-wrap gap-1">
                        {p.activeEffects.map((e, i) => {
                          const bonus = EFFECTS[e.effect]?.kind === 'bonus';
                          return (
                            <span
                              key={i}
                              title={EFFECTS[e.effect]?.desc}
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                                bonus ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                              }`}
                            >
                              {bonus ? '▲' : '▼'} {e.effect} · {e.turnsLeft}t
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[10px] text-neutral-300">none</span>
                    )}
                  </div>

                  {/* alliances */}
                  <div className="mt-2 pt-2 border-t border-neutral-100">
                    <div className="text-[10px] uppercase tracking-wide text-neutral-400 mb-1">Allies</div>
                    {allies.length ? (
                      <div className="flex flex-wrap gap-1">
                        {allies.map((name) => (
                          <span
                            key={name}
                            className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-blue-100 text-blue-700"
                          >
                            🤝 {name}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[10px] text-neutral-300">none</span>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
