// game.js — the orchestration loop (race round + turn loop). Browser-friendly and
// headless-friendly (used by scripts/sim.mjs). Drives the engine, talks to the LLM
// (or the mock bot), buffers chat, applies God interventions, and records a
// replayable per-turn log. No model output ever crashes the loop.
//
// Turn flow is USER-GATED: the AI play a whole turn, then the runner stops and waits
// for the user to click "Next turn". Only during that between-turns gate may the user
// speak as God / cast effects — giving them time to observe and react. (Headless
// mode `autoplay:true` skips the gate so a full game can run unattended.)

import { SYSTEM_PROMPT, RACE_PROMPT, buildTurnView } from './prompts.js';
import { requestDecision, isMockModel } from './llm.js';
import { mockRace, mockTurn } from './mock.js';
import { harvestIncome, validateAndApplyOrder, decrementEffects, evaluateEnd, transitCaravans } from './engine.js';
import { RACES } from './rules.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class GameRunner {
  constructor(game, { apiKey = '', onUpdate = () => {}, delayMs = 400, timeoutMs = 30000, autoplay = false } = {}) {
    this.game = game;
    this.apiKey = apiKey;
    this.onUpdate = onUpdate;
    this.delayMs = delayMs;
    this.timeoutMs = timeoutMs;
    this.autoplay = autoplay; // headless: skip the between-turns gate

    this.log = []; // replayable: one entry per race choice + one per turn
    this.awaitingNext = false; // true while waiting for the user to advance the turn
    this._nextResolve = null;
    this.stopped = false;
    this.running = false;
    this.thinking = null; // { playerId, turn } while an agent is being queried
    this.error = null;
    this.abort = new AbortController();
  }

  // Push a fresh renderable snapshot to the UI.
  emit() {
    const snap = structuredClone(this.game);
    snap.thinking = this.thinking;
    snap.awaitingNext = this.awaitingNext;
    snap.running = this.running;
    snap.stopped = this.stopped;
    snap.error = this.error;
    this.onUpdate(snap);
  }

  setThinking(pid) {
    this.thinking = { playerId: pid, turn: this.game.turn };
  }
  clearThinking() {
    this.thinking = null;
  }

  // Between-turns gate: the AI have finished; wait until the user clicks "Next turn".
  // While awaiting, the user may speak as God / cast effects.
  async waitForNext() {
    if (this.autoplay || this.stopped) return;
    this.awaitingNext = true;
    this.clearThinking();
    this.emit();
    await new Promise((resolve) => {
      this._nextResolve = resolve;
    });
    this.awaitingNext = false;
    this._nextResolve = null;
    this.emit();
  }

  nextTurn() {
    if (!this.awaitingNext) return;
    const resolve = this._nextResolve;
    this._nextResolve = null;
    if (resolve) resolve();
  }

  async maybeDelay() {
    if (this.delayMs > 0) await sleep(this.delayMs);
  }

  // --- God (human) interventions — only allowed during the between-turns gate ---
  postGodMessage(text) {
    if (!this.awaitingNext) return;
    if (!text || !text.trim()) return;
    this.game.chat.push({ turn: this.game.turn, from: 'God', text: text.trim() });
    this.emit();
  }

  applyGodEffect(playerId, effect, turns) {
    if (!this.awaitingNext) return;
    const p = this.game.players.find((x) => x.id === playerId);
    if (!p) return;
    // Refresh duration if the same effect is re-applied.
    p.activeEffects = p.activeEffects.filter((e) => e.effect !== effect);
    p.activeEffects.push({ effect, turnsLeft: Math.max(1, turns | 0) });
    this.emit();
  }

  stop() {
    this.stopped = true;
    this.abort.abort();
    // Release any pending gate so run() can unwind.
    const resolve = this._nextResolve;
    this._nextResolve = null;
    if (resolve) resolve();
  }

  // Get a decision for a player, mock or real. Never throws.
  // `view` is the prebuilt private turn-view (so the loop can also log it).
  async decideFor(player, phase, view = null) {
    if (isMockModel(player.model)) {
      const decision =
        phase === 'race' ? mockRace(this.game.players.indexOf(player)) : mockTurn(this.game, player.id);
      return { decision, raw: JSON.stringify(decision), reasoning: null, error: null, messages: null };
    }
    const userContent = phase === 'race' ? RACE_PROMPT : JSON.stringify(view ?? buildTurnView(this.game, player.id));
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ];
    try {
      const res = await requestDecision({
        apiKey: this.apiKey,
        model: player.model,
        messages,
        timeoutMs: this.timeoutMs,
        signal: this.abort.signal,
      });
      return { ...res, messages };
    } catch (e) {
      return { decision: { message: null, orders: [] }, raw: '', error: String(e?.message || e), messages };
    }
  }

  async run() {
    this.running = true;
    this.error = null;
    this.emit();
    try {
      await this.raceRound();
      if (!this.stopped) await this.turnLoop();
    } catch (e) {
      this.error = String(e?.message || e);
    } finally {
      this.running = false;
      this.awaitingNext = false;
      this.clearThinking();
      this.emit();
    }
    return this.game.winner;
  }

  // Turn 0: each player picks a race (sequential). Runs straight through.
  async raceRound() {
    this.game.phase = 'race';
    this.game.turn = 0;
    this.emit();
    for (const p of this.game.players) {
      if (this.stopped) return;
      this.setThinking(p.id);
      this.emit();
      const { decision, raw, reasoning, error, messages } = await this.decideFor(p, 'race');
      p.race = decision && RACES[decision.race] ? decision.race : 'balanced';
      p.lastError = error || null; // surfaced per-player in the UI
      if (decision && decision.message) {
        this.game.chat.push({ turn: 0, from: p.name, text: String(decision.message) });
      }
      this.log.push({ turn: 0, type: 'race', playerId: p.id, race: p.race, messages, raw, reasoning, decision, error });
      this.clearThinking();
      this.emit();
      await this.maybeDelay();
    }
  }

  async turnLoop() {
    this.game.phase = 'playing';
    this.emit();
    while (!this.stopped) {
      // Between-turns gate: user observes + optionally speaks/casts as God, then advances.
      await this.waitForNext();
      if (this.stopped) return;

      this.game.turn += 1;
      const turn = this.game.turn;
      // Transit phase: every caravan advances one step toward its recipient (and
      // may deliver / be refunded) before anyone acts.
      const caravanEvents = transitCaravans(this.game);
      if (caravanEvents.length) this.emit();
      const order = shuffle(this.game.players.filter((p) => p.alive).map((p) => p.id));
      // Replayable per-turn state snapshot (before any income/orders this turn).
      const record = {
        turn,
        type: 'turn',
        order,
        caravanEvents,
        stateBefore: {
          entities: structuredClone(this.game.entities),
          players: this.game.players.map((p) => ({
            id: p.id,
            resources: p.resources,
            totalHarvested: p.totalHarvested,
            alive: p.alive,
            activeEffects: structuredClone(p.activeEffects),
          })),
        },
        players: [],
      };

      for (const pid of order) {
        if (this.stopped) return;
        const p = this.game.players.find((x) => x.id === pid);
        if (!p || !p.alive) continue; // may have been eliminated earlier this turn

        const income = harvestIncome(this.game, pid);
        const view = buildTurnView(this.game, pid); // the fogged view the agent decides on
        this.setThinking(pid);
        this.emit();

        const { decision, raw, reasoning, error, messages } = await this.decideFor(p, 'turn', view);
        const applied = [];
        const dropped = [];
        const acted = new Set();
        if (decision && Array.isArray(decision.orders)) {
          for (const ord of decision.orders) {
            const r = validateAndApplyOrder(this.game, pid, ord, acted);
            if (r.ok) applied.push({ order: ord, ...r });
            else dropped.push({ order: ord, reason: r.reason });
          }
        }
        if (decision && decision.message) {
          this.game.chat.push({ turn, from: p.name, text: String(decision.message) });
        }
        p.lastError = error || null; // surfaced per-player in the UI
        record.players.push({ playerId: pid, income, view, messages, raw, reasoning, decision, applied, dropped, error });
        this.clearThinking();
        this.emit();
        await this.maybeDelay();
      }

      decrementEffects(this.game);
      this.log.push(record);

      const end = evaluateEnd(this.game, turn);
      if (end.ended) {
        this.game.phase = 'ended';
        this.game.winner = end;
        this.emit();
        return;
      }
      this.emit();
    }
  }

  // Serialize the full replayable log (GDD §10.4).
  buildLogBlob() {
    return {
      meta: {
        generatedAt: new Date().toISOString(),
        turns: this.game.turn,
        phase: this.game.phase,
        winner: this.game.winner,
      },
      players: this.game.players.map((p) => ({
        id: p.id,
        name: p.name,
        model: p.model,
        race: p.race,
        alive: p.alive,
        resources: p.resources,
        totalHarvested: p.totalHarvested,
      })),
      finalState: {
        grid: this.game.grid,
        entities: this.game.entities,
        chat: this.game.chat,
      },
      log: this.log,
    };
  }
}
