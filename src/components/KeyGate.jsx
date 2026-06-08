// KeyGate.jsx — first screen. Asks for an OpenRouter API key (persisted in
// localStorage under "agora_or_key") or lets you enter a no-key demo with local bots.

import { useState } from 'react';

export default function KeyGate({ onSave, onDemo }) {
  const [value, setValue] = useState('');

  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-neutral-200 rounded-xl p-6 shadow-sm">
        <h1 className="text-2xl font-bold tracking-tight">Agora</h1>
        <p className="text-sm text-neutral-500 mt-1">A minimalist multi-agent LLM RTS.</p>

        <label className="block text-sm font-medium mt-6 mb-1" htmlFor="orkey">
          OpenRouter API key
        </label>
        <input
          id="orkey"
          type="password"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim()) onSave(value.trim());
          }}
          placeholder="sk-or-v1-..."
          className="w-full border border-neutral-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-neutral-400"
        />
        <p className="text-xs text-neutral-400 mt-2 leading-relaxed">
          Stored only in your browser's localStorage and sent directly to OpenRouter. Local tool — never deploy this
          publicly (the key would be exposed).
        </p>

        <button
          onClick={() => value.trim() && onSave(value.trim())}
          disabled={!value.trim()}
          className="w-full mt-4 bg-neutral-900 text-white rounded-md py-2 text-sm font-medium disabled:opacity-40 hover:bg-neutral-800 transition"
        >
          Save key
        </button>

        <div className="flex items-center gap-3 my-4">
          <div className="h-px bg-neutral-200 flex-1" />
          <span className="text-xs text-neutral-400">or</span>
          <div className="h-px bg-neutral-200 flex-1" />
        </div>

        <button
          onClick={onDemo}
          className="w-full border border-neutral-300 rounded-md py-2 text-sm font-medium hover:bg-neutral-50 transition"
        >
          Try the demo (local bots, no key)
        </button>
        <p className="text-xs text-neutral-400 mt-2">
          Demo mode uses scripted "mock" players so you can explore the board, chat and God powers without any API
          calls. You can mix mock and real models later.
        </p>
      </div>
    </div>
  );
}
