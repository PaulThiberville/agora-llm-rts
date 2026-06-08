// GodPanel.jsx — the human's divine intervention: cast a bonus/malus on one player
// for N turns. (Speaking as "God" now lives as an input in the Chat tab.)

import { useState } from 'react';
import { EFFECTS } from '../rules.js';

const EFFECT_KEYS = Object.keys(EFFECTS);

export default function GodPanel({ players = [], disabled, onApplyEffect }) {
  const alive = players.filter((p) => p.alive);
  const [target, setTarget] = useState('');
  const [effect, setEffect] = useState(EFFECT_KEYS[0]);
  const [turns, setTurns] = useState(3);

  const effectiveTarget = alive.some((p) => p.id === target) ? target : alive[0]?.id || '';

  const apply = () => {
    if (!effectiveTarget) return;
    onApplyEffect(effectiveTarget, effect, Math.max(1, Number(turns) || 1));
  };

  return (
    <div className="border border-neutral-200 rounded-lg p-3">
      <div className="text-sm font-semibold mb-2">Bonus / Malus</div>
      <div className="space-y-2">
        <label className="block text-xs text-neutral-500">
          Player
          <select
            value={effectiveTarget}
            onChange={(e) => setTarget(e.target.value)}
            className="mt-0.5 w-full border border-neutral-300 rounded-md px-2 py-1.5 text-sm"
          >
            {alive.length === 0 && <option value="">— no players —</option>}
            {alive.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-neutral-500">
          Effect
          <select
            value={effect}
            onChange={(e) => setEffect(e.target.value)}
            className="mt-0.5 w-full border border-neutral-300 rounded-md px-2 py-1.5 text-sm"
          >
            {EFFECT_KEYS.map((k) => (
              <option key={k} value={k}>
                {k} — {EFFECTS[k].kind}
              </option>
            ))}
          </select>
        </label>

        <p className="text-xs text-neutral-400 leading-snug min-h-[2.5em]">{EFFECTS[effect]?.desc}</p>

        <label className="block text-xs text-neutral-500">
          Duration (turns)
          <input
            type="number"
            min={1}
            max={50}
            value={turns}
            onChange={(e) => setTurns(e.target.value)}
            className="mt-0.5 w-full border border-neutral-300 rounded-md px-2 py-1.5 text-sm"
          />
        </label>

        <button
          onClick={apply}
          disabled={disabled || !effectiveTarget}
          className="w-full border border-neutral-900 text-neutral-900 rounded-md py-1.5 text-sm font-medium disabled:opacity-40 hover:bg-neutral-100 transition"
        >
          Apply effect
        </button>
      </div>
    </div>
  );
}
