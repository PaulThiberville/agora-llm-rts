// Board.jsx — the SVG board. White background, icon-based rendering, one vivid
// color per player (resources/obstacles are neutral — black gem / gray rock).
// The human spectator sees everything; fog only applies to LLM payloads.
//
// Interaction + hover both go through ONE transparent overlay rect that maps the
// mouse to a grid cell via the SVG CTM (robust to responsive scaling). Hovering a
// cell shows a tooltip describing what's there (entity / resource / obstacle).

import { useRef, useState } from 'react';
import { ENTITY } from '../rules.js';
import { Icon } from './icons.jsx';

export default function Board({
  grid,
  entities = [],
  players = [],
  cellSize = 20,
  pad = 18,
  onCellClick,
  onCellRightClick,
  startMarkers = [],
  highlightCells = [],
  thinkingPlayerId = null,
}) {
  const { width, height, tiles } = grid;
  const W = width * cellSize + pad * 2;
  const H = height * cellSize + pad * 2;
  const svgRef = useRef(null);
  const lastKey = useRef(null);
  const [hover, setHover] = useState(null); // { x, y, text, cx, cy }

  const colorOf = (ownerId) => players.find((p) => p.id === ownerId)?.color || '#999';
  const cx = (x) => pad + x * cellSize + cellSize / 2;
  const cy = (y) => pad + y * cellSize + cellSize / 2;
  const tickStep = width > 16 ? 4 : 1;
  const labelSize = Math.max(7, Math.min(11, cellSize * 0.4));
  const hpSize = Math.max(6.5, Math.min(10, cellSize * 0.36));

  // Screen point -> grid cell (accounts for viewBox + CSS scaling).
  const eventToCell = (evt) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const sp = pt.matrixTransform(ctm.inverse());
    const x = Math.floor((sp.x - pad) / cellSize);
    const y = Math.floor((sp.y - pad) / cellSize);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
  };

  const describe = (x, y) => {
    const e = entities.find((en) => en.x === x && en.y === y);
    if (e) {
      const owner = players.find((p) => p.id === e.owner);
      const who = owner ? `${owner.name}’s ` : '';
      if (e.type === 'caravan') {
        const to = players.find((p) => p.id === e.dest);
        const cargo = e.payload?.resource
          ? `${e.payload.resource} res`
          : e.payload?.unit
          ? `a ${e.payload.unit.type}`
          : 'cargo';
        return `${who}Caravan → ${to ? to.name : '?'} (${cargo}, ${e.progress ?? 0}%) · HP ${e.hp}`;
      }
      if (e.type === 'base') return `${who}Castle (Lv ${e.level || 1}) · HP ${e.hp}`;
      const label = ENTITY[e.type]?.label || e.type;
      return `${who}${label} · HP ${e.hp}`;
    }
    const t = tiles[y][x];
    if (t.type === 'wall') {
      const owner = players.find((p) => p.id === t.owner);
      return `${owner ? `${owner.name}’s ` : ''}Wall · HP ${t.hp}`;
    }
    if (t.type === 'resource') return `Resource · ${t.amount} left`;
    if (t.type === 'obstacle') return 'Obstacle';
    return null;
  };

  const handleMove = (evt) => {
    const cell = eventToCell(evt);
    const key = cell ? `${cell.x},${cell.y}` : null;
    if (key === lastKey.current) return;
    lastKey.current = key;
    if (!cell) {
      setHover(null);
      return;
    }
    const text = describe(cell.x, cell.y);
    setHover(text ? { x: cell.x, y: cell.y, text, cx: evt.clientX, cy: evt.clientY } : null);
  };
  const handleLeave = () => {
    lastKey.current = null;
    setHover(null);
  };
  const handleClick = (evt) => {
    if (!onCellClick) return;
    const cell = eventToCell(evt);
    if (cell) onCellClick(cell.x, cell.y);
  };
  const handleContext = (evt) => {
    if (!onCellRightClick) return;
    evt.preventDefault();
    const cell = eventToCell(evt);
    if (cell) onCellRightClick(cell.x, cell.y);
  };

  // Sparse terrain (avoid iterating 1024 cells in the render tree more than once).
  const resourceCells = [];
  const obstacleCells = [];
  const wallCells = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = tiles[y][x];
      if (t.type === 'resource') resourceCells.push({ x, y, amount: t.amount });
      else if (t.type === 'obstacle') obstacleCells.push({ x, y });
      else if (t.type === 'wall') wallCells.push({ x, y, owner: t.owner, hp: t.hp });
    }
  }

  const lines = [];
  for (let i = 0; i <= width; i++) {
    const x = pad + i * cellSize;
    lines.push(<line key={`v${i}`} x1={x} y1={pad} x2={x} y2={pad + height * cellSize} stroke="#ededed" strokeWidth={1} />);
  }
  for (let j = 0; j <= height; j++) {
    const y = pad + j * cellSize;
    lines.push(<line key={`h${j}`} x1={pad} y1={y} x2={pad + width * cellSize} y2={y} stroke="#ededed" strokeWidth={1} />);
  }

  const occupied = new Set(entities.map((e) => `${e.x},${e.y}`));
  const tooltipLeft = hover ? Math.min(hover.cx + 14, (typeof window !== 'undefined' ? window.innerWidth : 9999) - 180) : 0;

  return (
    <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
      <svg
        ref={svgRef}
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="select-none"
        style={{ maxWidth: '100%', height: 'auto', touchAction: 'none' }}
      >
        <rect x={pad} y={pad} width={width * cellSize} height={height * cellSize} fill="#ffffff" />

        {/* coordinate ticks */}
        {Array.from({ length: width }).map((_, x) =>
          x % tickStep === 0 ? (
            <text key={`tx${x}`} x={cx(x)} y={pad - 5} fontSize={9} fill="#bbb" textAnchor="middle">
              {x}
            </text>
          ) : null
        )}
        {Array.from({ length: height }).map((_, y) =>
          y % tickStep === 0 ? (
            <text key={`ty${y}`} x={pad - 7} y={cy(y) + 3} fontSize={9} fill="#bbb" textAnchor="middle">
              {y}
            </text>
          ) : null
        )}

        {/* resource tint (under entities so a built Récolte still reads as a node) */}
        {resourceCells.map(({ x, y }) => (
          <rect key={`rt${x},${y}`} x={pad + x * cellSize} y={pad + y * cellSize} width={cellSize} height={cellSize} fill="#111" opacity={0.06} />
        ))}

        {/* highlighted cells */}
        {highlightCells.map((c) => (
          <rect key={`hl${c.x},${c.y}`} x={pad + c.x * cellSize} y={pad + c.y * cellSize} width={cellSize} height={cellSize} fill="#fff6cc" />
        ))}

        {lines}

        {/* terrain icons */}
        {obstacleCells.map(({ x, y }) => (
          <Icon key={`ob${x},${y}`} type="obstacle" cx={cx(x)} cy={cy(y)} cell={cellSize} />
        ))}
        {wallCells.map(({ x, y, owner }) =>
          occupied.has(`${x},${y}`) ? null : (
            <Icon key={`wall${x},${y}`} type="wall" color={colorOf(owner)} cx={cx(x)} cy={cy(y)} cell={cellSize} />
          )
        )}
        {resourceCells.map(({ x, y }) =>
          occupied.has(`${x},${y}`) ? null : <Icon key={`gem${x},${y}`} type="resource" cx={cx(x)} cy={cy(y)} cell={cellSize} />
        )}

        {/* start-cell markers (setup) */}
        {startMarkers.map((m, i) => (
          <g key={`sm${i}`} pointerEvents="none">
            <rect
              x={pad + m.x * cellSize + 2}
              y={pad + m.y * cellSize + 2}
              width={cellSize - 4}
              height={cellSize - 4}
              fill="none"
              stroke={m.color}
              strokeWidth={2.5}
              strokeDasharray="4 3"
            />
            <text x={cx(m.x)} y={cy(m.y) + 4} fontSize={Math.min(12, cellSize * 0.5)} fill={m.color} textAnchor="middle" fontWeight="bold">
              {m.label}
            </text>
          </g>
        ))}

        {/* entities */}
        {entities.map((e) => {
          const color = colorOf(e.owner);
          const isThinking = thinkingPlayerId && e.owner === thinkingPlayerId;
          return (
            <g key={e.id} pointerEvents="none">
              {isThinking && (
                <rect x={pad + e.x * cellSize + 1} y={pad + e.y * cellSize + 1} width={cellSize - 2} height={cellSize - 2} fill="none" stroke={color} strokeWidth={1.5} opacity={0.5} />
              )}
              <Icon type={e.type} color={color} cx={cx(e.x)} cy={cy(e.y)} cell={cellSize} />
            </g>
          );
        })}

        {/* resource amounts — drawn last so they're never hidden by an entity */}
        {resourceCells.map(({ x, y, amount }) => (
          <text
            key={`amt${x},${y}`}
            x={pad + x * cellSize + 2}
            y={pad + y * cellSize + labelSize}
            fontSize={labelSize}
            fill="#111"
            textAnchor="start"
            stroke="#fff"
            strokeWidth={2}
            paintOrder="stroke"
            fontWeight="bold"
          >
            {amount}
          </text>
        ))}

        {/* wall HP (bottom-right) for unoccupied wall cells */}
        {wallCells.map(({ x, y, hp }) =>
          occupied.has(`${x},${y}`) ? null : (
            <text
              key={`whp${x},${y}`}
              x={pad + x * cellSize + cellSize - 2}
              y={pad + y * cellSize + cellSize - 2}
              fontSize={hpSize}
              fill="#111"
              textAnchor="end"
              stroke="#fff"
              strokeWidth={1.6}
              paintOrder="stroke"
            >
              {hp}
            </text>
          )
        )}

        {/* entity HP */}
        {entities.map((e) =>
          ENTITY[e.type] ? (
            <text
              key={`hp${e.id}`}
              x={pad + e.x * cellSize + cellSize - 2}
              y={pad + e.y * cellSize + cellSize - 2}
              fontSize={hpSize}
              fill="#111"
              textAnchor="end"
              stroke="#fff"
              strokeWidth={1.6}
              paintOrder="stroke"
            >
              {e.hp}
            </text>
          ) : null
        )}

        {/* single interaction + hover surface (topmost) */}
        <rect
          x={pad}
          y={pad}
          width={width * cellSize}
          height={height * cellSize}
          fill="transparent"
          pointerEvents="all"
          style={{ cursor: onCellClick ? 'pointer' : 'default' }}
          onMouseMove={handleMove}
          onMouseLeave={handleLeave}
          onClick={handleClick}
          onContextMenu={handleContext}
        />
      </svg>

      {hover && (
        <div
          className="pointer-events-none fixed z-50 px-2 py-1 rounded-md bg-neutral-900 text-white text-xs shadow-lg whitespace-nowrap"
          style={{ left: tooltipLeft, top: hover.cy + 14 }}
        >
          {hover.text}
        </div>
      )}
    </div>
  );
}
