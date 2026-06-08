// Chat.jsx — the single global channel. Messages are attributed by display name
// (the human is "God"). Auto-scrolls to the latest line. The input at the bottom
// posts your message to the chat as "God" (seen by every agent next turn).

import { useEffect, useRef, useState } from 'react';

export default function Chat({ chat = [], players = [], onSend, disabled, placeholder = 'Speak as God…' }) {
  const endRef = useRef(null);
  const [draft, setDraft] = useState('');
  const colorOf = (from) => {
    if (from === 'God') return '#111';
    return players.find((p) => p.name === from)?.color || '#666';
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length]);

  const send = () => {
    const t = draft.trim();
    if (!t || disabled) return;
    onSend?.(t);
    setDraft('');
  };

  return (
    <div className="flex flex-col h-full border border-neutral-200 rounded-lg overflow-hidden">
      <div className="px-3 py-2 border-b border-neutral-200 bg-neutral-50 text-sm font-semibold flex items-center justify-between">
        <span>Global chat</span>
        <span className="text-xs font-normal text-neutral-400">{chat.length} msg</span>
      </div>

      <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-2 text-sm">
        {chat.length === 0 && <p className="text-neutral-400 text-xs italic">No messages yet…</p>}
        {chat.map((m, i) => {
          const isGod = m.from === 'God';
          return (
            <div key={i} className={isGod ? 'pl-2 border-l-2 border-neutral-900' : ''}>
              <span className="font-semibold" style={{ color: colorOf(m.from) }}>
                {isGod ? '✶ God' : m.from}
              </span>
              <span className="text-neutral-300 text-xs ml-1">·t{m.turn}</span>
              <span className="ml-2 text-neutral-800 break-words">{m.text}</span>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Speak as God — a plain chat input */}
      <div className="border-t border-neutral-200 p-2 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') send();
          }}
          disabled={disabled}
          placeholder={placeholder}
          className="flex-1 min-w-0 border border-neutral-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-400 disabled:bg-neutral-50"
        />
        <button
          onClick={send}
          disabled={disabled || !draft.trim()}
          className="bg-neutral-900 text-white rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-40 hover:bg-neutral-800 transition"
        >
          Send
        </button>
      </div>
    </div>
  );
}
