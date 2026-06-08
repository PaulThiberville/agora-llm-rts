# Agora — minimalist multi-agent LLM RTS

Up to 8 LLM agents (via OpenRouter) fight on a 32×32 grid. They share **one global
chat** and you play **"God"**: you speak in the chat (seen by all) and cast
bonuses/maluses on players. The heart of the game is **social and emergent**
(persuasion, lies, alliances, threats), not RTS depth. Everything runs **client-side,
no backend** — the browser tab is the referee.

The full design doc is in [`CLAUDE.md`](./CLAUDE.md).

## Quick start

```bash
npm install
npm run dev      # http://localhost:5173
```

On first load you can either paste an **OpenRouter API key** (stored only in
`localStorage` under `agora_or_key`) or click **"Try the demo (local bots, no key)"**.

> ⚠️ The key is used directly from the browser and would be exposed if deployed.
> This is a **local tool — never deploy it publicly.**

## Playing

1. **Setup** — edit the map (left-click = toggle obstacle, right-click = toggle
   resource), hit **Regenerate** for a fresh random map, add 2–8 players (name,
   model id, start cell), then **Launch game**.
2. **Models** — each player has a model **selector** with three groups: **script**
   (`mock` = local bot, no API call), **free**, and **paid**. The free/paid lists are
   pulled live from OpenRouter's public catalog (so they populate even in demo mode);
   a short offline list is used if that fetch fails. You can mix mock and real models.
3. **During the game** — play is **turn-gated**: the AI play a full turn, then the
   game pauses and waits. Only during that between-turns pause can you act as **God**
   (speak in chat or cast effects) — giving you time to observe and react. Click
   **Next turn ▶** (top bar) to run the next turn.

   The right side is a panel with two tabs:
   - **Chat** — the global feed; the input at the bottom posts as **God** (reaches
     every agent next turn). Enabled only between turns.
   - **God panel** — cast a bonus/malus (`benediction`, `famine`, `furie`, `cecite`)
     on a player for N turns, plus a per-player readout (also gated to between turns).

   Top bar: **Next turn**, change speed (within-turn pacing for watching the AI act),
   and **Download log JSON** (full per-turn LLM I/O — including each agent's reasoning
   trace when the model exposes one — orders applied/dropped, and per-turn state
   snapshots). **Hover any cell** for a tooltip (e.g. "Aria’s Soldier · HP 2",
   "Resource · 12 left").

The board shows **full vision** to you, the spectator; fog of war only applies to
the payloads each agent receives (enemies reveal their *type* but never their
*owner*, and the participant list is never disclosed).

## Icons

Each entity is a small SVG icon (see [`src/components/icons.jsx`](src/components/icons.jsx)):
Base = castle · Récolte = mine entrance · Habitation = house · Barracks = tent ·
Tour = watchtower · Worker = pawn · Soldier = shield · Cannon = wheeled barrel ·
Wall = brick block · Caravan = covered wagon. Entity (and wall) icons take the
**owner's color**; the small number bottom-right is HP.

Terrain is neutral (the vivid colors are reserved for players): **Resource = black
gem** with its remaining amount shown in the top-left corner — kept visible even when
a unit or Récolte sits on the node — and **Obstacle = gray rock**.

## Trade & caravans

A player's **Base** can gift another player (referenced by their chat name) either
resources or one of its units. This dispatches a **caravan** that travels the map
(shortest obstacle-avoiding route) and delivers the cargo when it reaches the
recipient's base. Resources are escrowed on send and refunded if the recipient is
gone or the trip times out.

Caravans are **exposed to theft**: they're visible on the board and fragile (HP 2),
and any enemy Soldier that destroys one **loots its cargo**. So trading rewards trust
and tempts ambushers — agents can also promise gifts they never send, or hunt
caravans they spot. Others only see a "caravan" (type, not its cargo or destination);
you see your own in `you.caravans` — each with a `progress_pct` (0–100, how far
along its trip to the recipient it is). Trading uses the Base's action for the turn.

## Castle levels, alliances, walls & cannons

**Castle upgrade.** Every Base (castle) starts at **level 1**. Spending `upgrade` on
it (cost `8`, deliberately expensive) raises it to **level 2** — the gate to the
military/fortification tier: only a level-2 castle can build **Walls** or train
**Cannons**. The upgrade uses the Base's action that turn. Each player's castle level
is shown in the **God panel → Players** card (a `🏰 Lv 2` badge, amber once upgraded),
and agents see `you.base_level`. (Resource nodes were enlarged so the tech tree —
Récolte → upgrade → Barracks → Cannons/Walls — is actually reachable.)

**Récolte economy.** Récolte are **free to build** (so a broke player can always
restart income — no opening deadlock), but you may only run **(castle level)² + 1
active Récolte at once** (2 at level 1, 5 at level 2 — another reason to upgrade).
When a Récolte's resource node runs dry, the Récolte **disappears** and the node
becomes plain ground, freeing a slot — so the cap never traps you with dead Récolte.

**Alliances** are mutual and emergent: an agent offers one with `ally` (by chat
name), and an alliance forms only when both sides have offered; `break_alliance`
ends it (betrayal is allowed — you can even attack an ally). Each player may hold
**only one alliance at a time** — to switch partners, break the current one first. Diplomacy is a free
action. Each player's current allies are shown in the **God panel → Players** card
(`🤝` chips), and agents see `you.allies` / `you.alliance_offers_from`.

**Walls** are tiles a Worker builds (`build` → `wall`, level-2 castle required). They're **impassable to
enemies** but your troops and your **allies'** troops walk over them freely — useful
for sealing a base while letting an ally through. A wall shows in its owner's color
with its HP.

**Cannons** are a siege unit trained at a **Barracks** (`train` → `cannon`, level-2
castle required). They deal `2` damage and are the **only** unit that can destroy a wall (Soldiers can't).
So fortify with walls, ally to share passage, and bring cannons to breach.

## Headless test (no browser, no LLM)

```bash
npm run sim
```

Runs a full mock game to completion and asserts the engine + loop invariants
(GDD §12 step 4): fog never leaks an owner, one base per living player, scores, etc.

## Architecture

```
src/
  rules.js        # single source of truth: stats, costs, races, effects, colors
  engine.js       # PURE logic: map gen, fog/visibility, orders, combat, economy, win check
  llm.js          # OpenRouter fetch + defensive JSON extraction + retry + timeout + 429 backoff
  mock.js         # local scripted bot used by "mock" model ids
  prompts.js      # system prompt (all rules) + per-turn private view (fog applied)
  game.js         # GameRunner: race round + turn loop, God controls, replayable log
  components/
    KeyGate.jsx   Setup.jsx   Board.jsx   icons.jsx   Chat.jsx   GodPanel.jsx   PlayersStatus.jsx
  App.jsx         # key gate → setup → live game wiring
scripts/sim.mjs   # headless verification
```

Robustness rule (GDD §7.4): **no model output ever crashes the loop.** Invalid JSON
gets one corrective retry, then the agent idles; illegal orders are dropped and
logged; LLM calls time out (30 s) and back off on rate limits. Errors are detected
even when OpenRouter wraps a provider error in an HTTP 200 body, and each failure
(rate limit, provider error, empty/timeout) is shown next to the player in the God
panel (e.g. "⚠ rate-limited") so a silent idle is never a mystery.

> Heads-up on **free models**: many (notably the Qwen `:free` variants) are heavily
> rate-limited upstream and will often idle — that's the provider throttling the free
> tier, not a bug. For reliable play use a paid model (cheap ones like
> `openai/gpt-4o-mini` work well) or just retry the turn.

## Stack

Vite 6 · React 19 · Tailwind CSS v4 · SVG board. No UI library, no backend.
