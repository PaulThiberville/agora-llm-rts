// App.jsx — top-level wiring: key gate → setup → live game. The GameRunner owns the
// authoritative state and pushes render snapshots via onUpdate; God controls and
// pause/stop are forwarded to the runner. The board shows full vision (no fog).

import { useEffect, useRef, useState } from 'react';
import { createGame, makePlayer, placeStartingUnits } from './engine.js';
import { GameRunner } from './game.js';
import { COLORS, MAX_TURNS } from './rules.js';
import KeyGate from './components/KeyGate.jsx';
import Setup from './components/Setup.jsx';
import Board from './components/Board.jsx';
import Chat from './components/Chat.jsx';
import GodPanel from './components/GodPanel.jsx';
import PlayersStatus from './components/PlayersStatus.jsx';

const KEY_STORAGE = 'agora_or_key';
const SPEEDS = [
  { label: 'Fast', ms: 120 },
  { label: 'Normal', ms: 500 },
  { label: 'Slow', ms: 1200 },
];

export default function App() {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(KEY_STORAGE) || '');
  const [demo, setDemo] = useState(false);
  const [view, setView] = useState('setup'); // 'setup' | 'game'
  const [snap, setSnap] = useState(null);
  const [delayMs, setDelayMs] = useState(500);
  const [tab, setTab] = useState('chat'); // side panel: 'chat' | 'god'
  const runnerRef = useRef(null);

  useEffect(() => () => runnerRef.current?.stop(), []);

  const saveKey = (k) => {
    localStorage.setItem(KEY_STORAGE, k);
    setApiKey(k);
  };
  const forgetKey = () => {
    runnerRef.current?.stop();
    runnerRef.current = null;
    localStorage.removeItem(KEY_STORAGE);
    setApiKey('');
    setDemo(false);
    setSnap(null);
    setView('setup');
  };

  const startGame = ({ players, tiles }) => {
    runnerRef.current?.stop();
    const g = createGame({});
    g.grid.tiles = tiles;
    players.forEach((pl, i) => {
      g.players.push(
        makePlayer({ id: `p${i}`, name: pl.name, model: pl.model, color: COLORS[i % 8], startCell: pl.startCell })
      );
    });
    placeStartingUnits(g);
    const runner = new GameRunner(g, { apiKey, onUpdate: setSnap, delayMs, timeoutMs: 30000 });
    runnerRef.current = runner;
    setSnap(structuredClone(g));
    setView('game');
    runner.run();
  };

  const newGame = () => {
    runnerRef.current?.stop();
    runnerRef.current = null;
    setSnap(null);
    setView('setup');
  };

  const setSpeed = (ms) => {
    setDelayMs(ms);
    if (runnerRef.current) runnerRef.current.delayMs = ms;
  };

  const downloadLog = () => {
    const runner = runnerRef.current;
    if (!runner) return;
    const blob = new Blob([JSON.stringify(runner.buildLogBlob(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agora-log-turn${snap?.turn ?? 0}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // --- Screens ---
  if (!apiKey && !demo) {
    return <KeyGate onSave={saveKey} onDemo={() => setDemo(true)} />;
  }

  if (view === 'setup' || !snap) {
    return (
      <div className="min-h-full">
        <TopBar
          apiKey={apiKey}
          demo={demo}
          onForgetKey={forgetKey}
          right={<span className="text-sm text-neutral-500">New game setup</span>}
        />
        <Setup apiKey={apiKey} onStart={startGame} />
      </div>
    );
  }

  // --- Live game ---
  const thinkingId = snap.thinking?.playerId || null;
  const thinkingName = thinkingId ? snap.players.find((p) => p.id === thinkingId)?.name : null;
  const ended = snap.phase === 'ended';
  const winner = snap.winner;
  const winnerName = winner?.winnerId ? snap.players.find((p) => p.id === winner.winnerId)?.name : null;

  let statusText;
  if (ended) statusText = 'Game over';
  else if (snap.phase === 'race') statusText = 'Choosing races…';
  else if (snap.awaitingNext)
    statusText = snap.turn === 0 ? 'Races chosen — your move, God' : `Turn ${snap.turn} done — your move, God`;
  else if (snap.phase === 'playing') statusText = `Turn ${snap.turn} / ${MAX_TURNS} — players acting…`;
  else statusText = 'Ready';

  return (
    <div className="min-h-full flex flex-col">
      <TopBar
        apiKey={apiKey}
        demo={demo}
        onForgetKey={forgetKey}
        right={
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium tabular-nums">{statusText}</span>
            {thinkingName && !ended && (
              <span className="text-sm text-neutral-500 animate-pulse">· {thinkingName} is thinking…</span>
            )}
          </div>
        }
      />

      {/* Controls */}
      <div className="px-4 py-2 border-b border-neutral-200 flex flex-wrap items-center gap-2 bg-neutral-50">
        {!ended && (
          <button
            onClick={() => runnerRef.current?.nextTurn()}
            disabled={!snap.awaitingNext}
            className={`text-sm rounded-md px-3 py-1 border font-medium transition ${
              snap.awaitingNext
                ? 'bg-neutral-900 text-white border-neutral-900 hover:bg-neutral-800'
                : 'border-neutral-200 text-neutral-300 cursor-not-allowed'
            }`}
            title={snap.awaitingNext ? 'Play the next turn' : 'Players are acting…'}
          >
            {snap.turn === 0 ? 'Start turn 1 ▶' : 'Next turn ▶'}
          </button>
        )}
        <button onClick={newGame} className="text-sm border border-neutral-300 rounded-md px-3 py-1 hover:bg-white">
          ↺ New game
        </button>
        <button onClick={downloadLog} className="text-sm border border-neutral-300 rounded-md px-3 py-1 hover:bg-white">
          ⤓ Download log JSON
        </button>
        <div className="flex items-center gap-1 ml-auto text-sm">
          <span className="text-neutral-500">Speed</span>
          {SPEEDS.map((s) => (
            <button
              key={s.ms}
              onClick={() => setSpeed(s.ms)}
              className={`rounded-md px-2 py-1 border ${
                delayMs === s.ms ? 'bg-neutral-900 text-white border-neutral-900' : 'border-neutral-300 hover:bg-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {ended && (
        <div className="px-4 py-3 bg-neutral-900 text-white">
          <span className="font-bold">
            {winnerName ? `🏆 ${winnerName} wins!` : '🤝 Draw.'}
          </span>
          <span className="ml-2 text-neutral-300 text-sm">{winner?.reason}</span>
          {winner?.scores && (
            <span className="ml-3 text-neutral-400 text-sm">
              {winner.scores.map((s) => `${s.name}: ${s.score}`).join('   ')}
            </span>
          )}
        </div>
      )}

      {snap.error && (
        <div className="px-4 py-2 bg-red-50 text-red-700 text-sm border-b border-red-200">
          Runner error: {snap.error}
        </div>
      )}

      {/* Board (left) + a tabbed side panel: Chat / God (right) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_24rem] gap-4 p-4 min-h-0">
        <div className="order-1 flex justify-center items-start overflow-auto">
          <div className="border border-neutral-200 rounded-lg p-2 bg-white">
            <Board
              grid={snap.grid}
              entities={snap.entities}
              players={snap.players}
              cellSize={22}
              thinkingPlayerId={thinkingId}
            />
          </div>
        </div>

        <div className="order-2 flex flex-col min-h-[420px] lg:min-h-0 lg:h-[calc(100vh-9rem)]">
          <div className="flex gap-1 mb-2">
            <TabBtn active={tab === 'chat'} onClick={() => setTab('chat')}>
              Chat
            </TabBtn>
            <TabBtn active={tab === 'god'} onClick={() => setTab('god')}>
              God panel
            </TabBtn>
          </div>
          <div className="flex-1 min-h-0">
            {tab === 'chat' ? (
              <Chat
                chat={snap.chat}
                players={snap.players}
                disabled={!snap.awaitingNext || ended}
                placeholder={ended ? 'Game over' : snap.awaitingNext ? 'Speak as God…' : 'Players are acting…'}
                onSend={(t) => runnerRef.current?.postGodMessage(t)}
              />
            ) : (
              <div className="h-full overflow-y-auto thin-scroll space-y-4 pr-1">
                <GodPanel
                  players={snap.players}
                  disabled={!snap.awaitingNext || ended}
                  onApplyEffect={(pid, eff, turns) => runnerRef.current?.applyGodEffect(pid, eff, turns)}
                />
                <PlayersStatus snap={snap} thinkingPlayerId={thinkingId} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TabBtn({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={`flex-1 text-sm font-medium rounded-md py-1.5 border transition ${
        active ? 'bg-neutral-900 text-white border-neutral-900' : 'border-neutral-300 text-neutral-600 hover:bg-neutral-50'
      }`}
    >
      {children}
    </button>
  );
}

function TopBar({ apiKey, demo, onForgetKey, right }) {
  return (
    <div className="flex items-center justify-between px-4 py-2 border-b border-neutral-200">
      <div className="flex items-baseline gap-2">
        <h1 className="text-xl font-bold tracking-tight">Agora</h1>
        <span className="text-xs text-neutral-400">LLM RTS</span>
        {demo ? (
          <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">demo</span>
        ) : (
          <span className="text-xs px-1.5 py-0.5 rounded bg-green-100 text-green-700">key set</span>
        )}
      </div>
      <div className="flex items-center gap-3">
        {right}
        <button onClick={onForgetKey} className="text-xs text-neutral-400 hover:text-neutral-700 underline">
          {demo ? 'exit demo' : 'change key'}
        </button>
      </div>
    </div>
  );
}
