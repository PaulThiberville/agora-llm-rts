// icons.jsx — recognizable SVG icons for every board entity, authored in a 24×24
// unit space. Entity icons are filled with the owner color; resource/obstacle use
// fixed neutral colors (resource = BLACK, since the vivid colors are reserved for
// players). Strokes use non-scaling-stroke so outlines stay crisp at small sizes.

const OUT = { strokeWidth: 1.1, vectorEffect: 'non-scaling-stroke', strokeLinejoin: 'round' };
const DARK = '#1a1a1a';

// How large each icon is relative to a cell (buildings read bigger than units).
export const ICON_SCALE = {
  base: 0.84,
  recolte: 0.82,
  habitation: 0.84,
  barracks: 0.84,
  tower: 0.82,
  worker: 0.66,
  soldier: 0.72,
  cannon: 0.8,
  wall: 0.94,
  caravan: 0.8,
  resource: 0.6,
  obstacle: 0.86,
};

// Owner-colored entity icons (paths in 0..24 space).
function EntityPaths({ type, color }) {
  const o = { ...OUT, stroke: '#111' };
  switch (type) {
    case 'base': // crenellated keep
      return (
        <>
          <rect x="3" y="11" width="18" height="10" fill={color} {...o} />
          <rect x="3" y="7" width="4" height="4" fill={color} {...o} />
          <rect x="10" y="7" width="4" height="4" fill={color} {...o} />
          <rect x="17" y="7" width="4" height="4" fill={color} {...o} />
          <rect x="10" y="15" width="4" height="6" fill={DARK} />
        </>
      );
    case 'habitation': // house
      return (
        <>
          <polygon points="12,3 21,11 3,11" fill={color} {...o} />
          <rect x="5" y="11" width="14" height="10" fill={color} {...o} />
          <rect x="10" y="15" width="4" height="6" fill={DARK} />
        </>
      );
    case 'barracks': // military tent + flag
      return (
        <>
          <polygon points="12,4 21,20 3,20" fill={color} {...o} />
          <polygon points="12,11 15,20 9,20" fill={DARK} />
          <polygon points="12,4 12,1 15.5,2.3 12,3.6" fill={DARK} {...o} />
        </>
      );
    case 'tower': // watchtower
      return (
        <>
          <rect x="8" y="7" width="8" height="13" fill={color} {...o} />
          <rect x="6" y="19.5" width="12" height="2.5" fill={color} {...o} />
          <rect x="7.5" y="4.5" width="3" height="3" fill={color} {...o} />
          <rect x="13.5" y="4.5" width="3" height="3" fill={color} {...o} />
          <rect x="11" y="11" width="2" height="4" fill={DARK} />
        </>
      );
    case 'recolte': // mine entrance (sits on a resource node)
      return (
        <>
          <path d="M4 21 V12 A8 8 0 0 1 20 12 V21 Z" fill={color} {...o} />
          <path d="M9 21 V13 A3 3 0 0 1 15 13 V21 Z" fill={DARK} />
        </>
      );
    case 'worker': // pawn
      return (
        <>
          <circle cx="12" cy="7.5" r="3.3" fill={color} {...o} />
          <path d="M5.5 21 V17 A6.5 6.5 0 0 1 18.5 17 V21 Z" fill={color} {...o} />
        </>
      );
    case 'soldier': // shield
      return (
        <>
          <path d="M12 3 L20 6 V12 Q20 18.5 12 22 Q4 18.5 4 12 V6 Z" fill={color} {...o} />
          <path d="M12 6 V18.5" stroke={DARK} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          <path d="M6 9.5 H18" stroke={DARK} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </>
      );
    case 'cannon': // barrel on a wheel
      return (
        <>
          <rect x="6" y="9" width="13" height="5" rx="1" fill={color} {...o} />
          <circle cx="19.5" cy="11.5" r="2.1" fill={DARK} />
          <circle cx="9" cy="17" r="3.4" fill={DARK} stroke="#111" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </>
      );
    case 'wall': // brick wall
      return (
        <>
          <rect x="3" y="6" width="18" height="12" fill={color} {...o} />
          <g stroke={DARK} strokeWidth="1" vectorEffect="non-scaling-stroke" opacity="0.65">
            <path d="M3 12 H21" />
            <path d="M9 6 V12" />
            <path d="M15 6 V12" />
            <path d="M6 12 V18" />
            <path d="M12 12 V18" />
            <path d="M18 12 V18" />
          </g>
        </>
      );
    case 'caravan': // covered wagon
      return (
        <>
          <rect x="3.5" y="9.5" width="14" height="6.5" fill={color} {...o} />
          <path d="M3.5 9.5 Q10.5 3.5 17.5 9.5 Z" fill={color} {...o} />
          <circle cx="7" cy="18" r="2.4" fill={DARK} stroke="#111" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <circle cx="14" cy="18" r="2.4" fill={DARK} stroke="#111" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </>
      );
    default:
      return null;
  }
}

function GemPaths() {
  // Resource — black faceted gem with faint highlight facets.
  return (
    <>
      <polygon points="5,9 9,4 15,4 19,9 12,21" fill="#111" stroke="#000" {...OUT} />
      <g stroke="#fff" strokeWidth="0.7" vectorEffect="non-scaling-stroke" fill="none" opacity="0.45">
        <path d="M5 9 H19" />
        <path d="M9 4 L12 9 L15 4" />
        <path d="M12 9 V21" />
      </g>
    </>
  );
}

function RockPaths() {
  // Obstacle — gray mountain/rock.
  return <polygon points="3,21 8,11 12,16 15,9 21,21" fill="#9aa0a6" stroke="#6b7178" {...OUT} />;
}

// Render any icon centered at (cx, cy), scaled into a cell of `cell` px.
// pointer-events are disabled so clicks fall through to the interaction layer.
export function Icon({ type, color, cx, cy, cell }) {
  const scale = (ICON_SCALE[type] ?? 0.7) * cell;
  const s = scale / 24;
  const tx = cx - 12 * s;
  const ty = cy - 12 * s;
  let inner = null;
  if (type === 'resource') inner = <GemPaths />;
  else if (type === 'obstacle') inner = <RockPaths />;
  else inner = <EntityPaths type={type} color={color} />;
  return (
    <g transform={`translate(${tx} ${ty}) scale(${s})`} style={{ pointerEvents: 'none' }}>
      {inner}
    </g>
  );
}
