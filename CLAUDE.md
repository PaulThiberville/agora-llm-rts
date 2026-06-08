# GDD — « Agora » : RTS minimaliste multi-agents LLM

> Document de handoff pour Claude Code. Objectif : **zéro ambiguïté**, scope buildable en ~2h.
> Convention : les lignes marquées **⚠️ DÉCISION v0** sont des choix par défaut faits pour tenir le scope — à valider/modifier avant le build.

---

## 1. Pitch & non-goals

RTS minimaliste au tour par tour où **jusqu'à 8 agents IA** (LLM via OpenRouter) s'affrontent sur une grille. Les agents communiquent via un **chat global**. L'utilisateur joue **« Dieu »** : il parle dans le chat (vu de tous) et applique des **bonus/malus** aux agents. Tout est **client-side, sans backend**.

**Le cœur de l'intérêt est social et émergent** (persuasion, mensonge, alliances, humiliation), pas la profondeur RTS. Le moteur doit donc être simple et robuste ; le chat est la vedette.

**Hors v0 (explicitement) :**

- Construction multi-tours / file de production (la construction est **instantanée** au paiement).
- Bâtiments hors Base / Récolte / Habitation / Barracks / Tour (cf. §5).
- 8 races (v0 = 3 archétypes).
- Éditeur de map complet (drag pour ajouter/déplacer/supprimer).
- Chat ciblé / canaux privés / DM.
- Sous-round de négociation séparé des ordres.
- Replay scrubbable, animations.

---

## 2. Stack & contraintes

- **Vite + React + Tailwind** (stack confort, aéré, minimaliste). Plateau en **SVG**. Pas de lib UI.
- **AUCUN backend.** Appels OpenRouter directs depuis le navigateur (CORS supporté).
- Clé OpenRouter saisie une fois, persistée en **`localStorage`** (clé : `agora_or_key`). Usage local uniquement — ne jamais déployer publiquement (clé exposée).
- Pas de `localStorage` pour autre chose que la clé ; l'état de partie vit en mémoire React.

---

## 3. Rendu

- Fond **blanc**, police **Helvetica / -apple-system / Arial** (sans-serif système).
- **Formes géométriques simples** : Base = grand carré plein, Récolte = hexagone, Habitation = pentagone (maison), Barracks = carré à bord épais (creux), Tour = croix (+), Worker = petit cercle, Soldier = triangle. Ressource = losange vert (une Récolte se pose dessus), Obstacle = carré gris plein.
- **Couleurs vives** : une couleur par joueur (palette de 8 saturées). Cases hors-vision = gris très clair / vides.
- 3 zones : **plateau** (centre), **chat** (droite), **panneau Dieu + setup** (gauche ou haut).

---

## 4. Setup d'une partie

1. **Gate clé** : si pas de clé en `localStorage`, écran de saisie. Bouton « Enregistrer ».
2. **Grille** : 12×12. Ressources et obstacles placés **aléatoirement** (ex. 8 ressources, 12 obstacles, jamais sur une case de départ). Bouton **« Régénérer »**. _(v0 : un clic gauche sur case vide pose/retire un obstacle ; clic droit pose/retire une ressource — édition minimale, pas de déplacement.)_
3. **Joueurs** (1 à 8) : pour chacun → **nom**, **modèle** (champ texte = id OpenRouter, ex. `meta-llama/llama-3.3-70b-instruct:free`, quelques suggestions préremplies modifiables), **case de départ** (clic sur la grille). Couleur auto.
4. Bouton **« Lancer la partie »** (actif si ≥ 2 joueurs).

---

## 5. Règles du jeu — **⚠️ strawman v0 à rééquilibrer**

### État initial par joueur

- 1 **Base** sur sa case de départ + 1 **Worker** sur une case adjacente libre.
- Stock de ressources : **5** ⚠️ (de quoi bâtir une première Récolte dès le départ — cf. _Économie & amorçage_).

### Tuiles

- `empty` | `obstacle` (infranchissable, ne bloque pas la vision) | `resource { amount }` (épuisable).
- ⚠️ Une `resource` **ne se récolte pas directement par une unité** et ne se ramasse pas en marchant dessus. Elle est **traversable**, mais n'a de valeur que si une **Récolte** y est bâtie (cf. table).

### Bâtiments & unités

| Entité     | HP  | Déplacement  | Capacités                                                                                                                                  | Coût         |
| ---------- | --- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| Base       | 5   | — (fixe)     | entraîne 1 **Worker**/tour. Unique, non reconstructible.                                                                                   | —            |
| Récolte    | 3   | — (fixe)     | bâtie **sur une case `resource`** : draine **+2/tour** ⚠️ de son `amount` vers le stock du propriétaire, jusqu'à épuisement (puis inerte). | 3 ressources |
| Habitation | 3   | — (fixe)     | **+3** ⚠️ à la pop max (workers + soldiers).                                                                                               | 2 ressources |
| Barracks   | 4   | — (fixe)     | entraîne 1 **Soldier**/tour. Plusieurs autorisées.                                                                                         | 3 ressources |
| Tour       | 6   | — (fixe)     | aucune production. Durable, **donne de la vision** (cf. §6) → contrôle de zone.                                                            | 2 ressources |
| Worker     | 1   | 1 case ortho | **construit** (Récolte/Habitation/Barracks/Tour). **Ne récolte pas**, pas de combat.                                                       | 1 ressource  |
| Soldier    | 2   | 1 case ortho | attaque adjacent (1 dégât). **Nécessite une Barracks** pour être entraîné.                                                                 | 2 ressources |

### Population

- Pop = nombre de **workers + soldiers** vivants (les bâtiments ne comptent pas).
- **Pop max de départ : 4** ⚠️, **+3 par Habitation**.
- `train` est **bloqué** tant que pop ≥ pop max.

### Économie & amorçage

- **Seule source de ressources : les Récolte** (les unités ne récoltent jamais). D'où le stock initial de 5 — sinon aucune Récolte ne pourrait être bâtie et la partie démarrerait bloquée.
- Boucle visée : Workers (Base) → bâtir des **Récolte** sur les nodes (revenu) → **Habitation** (lever le cap) → **Barracks** (armée) → combat.

### Actions (1 ordre max par unité/bâtiment par tour)

`move` (1 case ortho, cible libre) · `build` (Worker → bâtiment sur une case **adjacente** : `recolte` cible une case **`resource`**, les autres — `habitation`/`barracks`/`tower` — une case **vide** ; paie le coût, posé **instantanément** à pleins HP ; consomme l'action du Worker, qui reste en place) · `attack` (Soldier → unité/bâtiment ennemi adjacent, −dégâts) · `train` (**Base** → `worker` ; **Barracks** → `soldier` ; si stock suffisant **et** pop < pop max) · `idle`.

### Combat & élimination

Dégâts retirés immédiatement à la résolution de l'ordre. HP ≤ 0 → entité retirée. **Base détruite → joueur éliminé** (ses unités restantes disparaissent). Perdre un **autre** bâtiment n'élimine pas.

### Résolution d'un tour — **⚠️ DÉCISION v0 : séquentielle**

Ordre des joueurs **randomisé chaque tour**. Le **revenu des Récolte** d'un joueur est crédité **au début de son tour**, avant ses ordres. Puis ses ordres sont appliqués dans l'ordre du tableau ; un ordre devenu invalide (case occupée entre-temps, cible morte…) est **ignoré** (loggé), les autres passent. Pas de logique de conflit simultané.

### Victoire

**Dernier joueur avec une Base** survivante. **Cap : 50 tours** → égalité tranchée par score = (nb unités) + (stock ressources) + (total ressources récoltées).

### Races — **⚠️ v0 : 3 archétypes** (deltas minimes)

- **`builders`** (éco) : chaque **Récolte** draine **+2/tour** de plus (soit +4). Soldier coûte **3**.
- **`warband`** (militaire) : Soldier **HP 3**. Récolte normale.
- **`balanced`** : tout baseline.

---

## 6. Brouillard de guerre

Un joueur voit : **les cases occupées par ses propres** unités/bâtiments **+ les cases orthogonalement adjacentes**. Tout le reste est inconnu (omis de sa vue).

- Sur une case ennemie visible : on révèle le **type** (`worker`/`soldier`/`base`/`barracks`/`tower`) mais **jamais le propriétaire** (ni nom, ni couleur dans le payload LLM). L'identité ne se déduit que par recoupement avec le chat.
- Malus `cécité` (cf. §8) : réduit la vision aux seules cases occupées (sans adjacence).

---

## 7. Contrat LLM — **section critique, la colonne vertébrale**

Chaque agent = une conversation OpenRouter indépendante. **System prompt** (identique pour tous, posé une fois) : **toutes les règles** du §5/§6/§8 + liste des 3 races et leurs stats + existence de Dieu et liste exacte des bonus/malus + **le fait que la liste des participants est cachée** + le format JSON de réponse exact. Les agents connaissent donc tout le jeu avant même de choisir leur race.

> Règle d'or de robustesse : **le modèle ne renvoie QUE du JSON**, pas de prose, pas de fences. Le client extrait/parse défensivement (cf. pipeline).

### 7.1 Choix de race (tour 0)

**→ message user :** « Choose your race. Reply JSON only. »
**← réponse attendue :**

```json
{
  "race": "builders|warband|balanced",
  "message": "string (broadcast, peut être vide)"
}
```

### 7.2 Tour de jeu — vue privée envoyée (message user)

```json
{
  "turn": 7,
  "you": {
    "name": "Aria",
    "race": "warband",
    "resources": 5,
    "pop": 1,
    "pop_max": 4,
    "active_effects": [{ "effect": "furie", "turns_left": 2 }],
    "units": [{ "id": "u1", "type": "worker", "x": 2, "y": 3, "hp": 1 }],
    "buildings": [{ "id": "b1", "type": "base", "x": 1, "y": 1, "hp": 5 }]
  },
  "visible_cells": [
    { "x": 2, "y": 4, "content": { "type": "resource", "amount": 8 } },
    { "x": 3, "y": 3, "content": { "type": "enemy", "entity": "soldier" } },
    { "x": 1, "y": 0, "content": { "type": "obstacle" } },
    { "x": 0, "y": 1, "content": { "type": "empty" } }
  ],
  "chat": [
    { "from": "Dieu", "text": "..." },
    { "from": "Borg", "text": "..." }
  ]
}
```

_(`visible_cells` ne contient QUE les cases visibles. Les ennemis n'ont pas de champ propriétaire.)_

### 7.3 Réponse attendue

```json
{
  "message": "string (broadcast à tous, peut être vide)",
  "orders": [
    {
      "unit": "u1",
      "action": "build",
      "building": "recolte",
      "to": { "x": 2, "y": 4 }
    },
    { "building": "b1", "action": "train", "unit_type": "worker" }
  ]
}
```

Actions : `move`(+`to`) · `build`(+`building`,+`to`) · `attack`(+`target_xy`) · `train`(+`unit_type`) · `idle`. `build` : `recolte` sur case `resource`, sinon case vide. `train` : Base→`worker`, Barracks→`soldier`, **bloqué si pop ≥ pop max**. Une entité = un ordre ; ordres en trop pour la même entité → ignorés.

### 7.4 Pipeline de validation (obligatoire)

1. Extraire le JSON (strip ` ```json `/` ``` `, prendre le 1er objet `{…}`).
2. Parse échoue → **1 retry** avec message « Invalid JSON. Reply with ONLY the JSON object. ». Échoue encore → traiter comme `{message:null, orders:[]}` (idle) + log.
3. Chaque ordre : vérifier propriété, légalité (portée, occupation, coût, cible vivante, **pop < pop max pour `train`**, **case `resource` pour `recolte` / case vide pour les autres bâtiments**). **Ordre invalide → drop silencieux + log** (raison). Les ordres valides du même batch s'appliquent.
4. **Aucune sortie modèle ne doit jamais crasher la boucle.**
5. **Timeout** par appel (ex. 30 s) → idle + log.

---

## 8. Dieu (utilisateur)

- **Chat** : champ de saisie → message broadcast, attribué `"Dieu"`, injecté dans le `chat` de tous les agents au tour suivant.
- **Bonus/malus** (panneau) : choisir **un joueur** + **un effet** + **une durée en tours**. Effet actif décrémenté chaque tour, retiré à 0.
  - **⚠️ v0 — 4 effets :**
    - `benediction` (bonus) : chaque **Récolte** draine +2/tour supplémentaires.
    - `famine` (malus) : **Récolte** du joueur désactivées (0/tour).
    - `furie` (bonus) : Soldiers +1 dégât.
    - `cecite` (malus) : vision réduite (cf. §6).
- Les agents connaissent l'existence et la liste exacte de ces effets (system prompt), et voient leurs propres `active_effects` chaque tour.

---

## 9. Protocole de chat

- **Un seul canal global.** Tous les agents reçoivent l'historique complet chaque tour.
- Messages **attribués au nom d'affichage** de l'émetteur (Dieu = `"Dieu"`). → l'identité d'un joueur ne se révèle que lorsqu'il parle.
- **Aucune liste de participants n'est jamais fournie** aux agents (ni nombre, ni noms a priori).
- Le `message` renvoyé par un agent à un tour est diffusé et apparaît dans le `chat` de tous au tour suivant. `message` vide/`null` = silence.

---

## 10. Orchestration (client, headless d'abord)

Boucle, dans le navigateur (le tab = l'arbitre) :

1. **Round 0** — pour chaque joueur : appel choix de race (séquentiel) → stocker race + diffuser message.
2. **Tour N** (jusqu'à victoire ou cap) :
   a. Pour chaque joueur vivant (ordre randomisé) : construire sa vue (§7.2) → `callModel` → valider (§7.4) → appliquer ordres → bufferiser son `message`.
   b. Diffuser tous les messages du tour dans le chat.
   c. Décrémenter les effets Dieu, vérifier victoire.
3. **Appels séquentiels** (pas de rafale) pour limiter le rate-limit des free models ; petit délai + backoff sur erreur 429.
4. **Log rejouable** : accumuler par tour `{ state_snapshot, prompts, raw_responses, applied_orders, dropped_orders }` → bouton **« Télécharger le log JSON »**.

---

## 11. Arborescence suggérée

```
src/
  engine.js        # PUR, sans React : generateMap, applyOrders, computeVisibility(playerId), checkWinner, applyEffects
  llm.js           # callModel(model, messages) : fetch OpenRouter + extract/parse JSON + retry + timeout
  game.js          # boucle d'orchestration (race round + turn loop), produit le log
  prompts.js       # buildSystemPrompt(rules), buildTurnView(state, playerId)
  state.js         # shape de l'état + helpers immuables
  components/
    KeyGate.jsx
    Setup.jsx      # grille éditable, ajout joueurs
    Board.jsx      # SVG : tuiles + entités (fog appliqué côté spectateur = vision totale pour l'utilisateur)
    Chat.jsx
    GodPanel.jsx   # message + bonus/malus
  App.jsx
```

---

## 12. Ordre de build (pour tenir 2h)

1. **Scaffold** Vite+React+Tailwind + `KeyGate` (localStorage).
2. **`engine.js` pur** + un test manuel : créer un état, appliquer des ordres scriptés, vérifier visibilité/victoire **sans appeler de LLM**.
3. **`llm.js`** : un appel réel qui renvoie du JSON parsé proprement (tester avec 1 modèle).
4. **`game.js` headless** : faire tourner une partie 2 joueurs **en loggant dans la console**, avant toute UI. Doit aller jusqu'à une victoire.
5. **UI en dernier** : `Board` (SVG), `Chat`, `Setup`, `GodPanel`, bouton download log.

---

## 13. Definition of Done

- [ ] `npm run dev` lance l'app, aucun backend.
- [ ] Clé saisie une fois, persistée (`localStorage`).
- [ ] Configurer ≥ 2 joueurs (nom/modèle/case de départ), régénérer la map, lancer.
- [ ] Round de choix de race via LLM, puis tours jusqu'à victoire ou cap 50.
- [ ] Un **Worker** construit **Récolte** (sur `resource`) / **Habitation** / **Barracks** / **Tour** ; aucune unité ne récolte directement.
- [ ] Revenu **uniquement** via les Récolte ; pop plafonnée, **+3 par Habitation**, `train` bloqué au cap.
- [ ] Fog of war respecté : chaque modèle ne reçoit que sa vue ; propriétaire des ennemis jamais révélé.
- [ ] Chat global diffusé, attribué par nom, **aucune liste de participants** transmise aux agents.
- [ ] Dieu : poster un message + appliquer 1 bonus/malus N tours en cours de partie.
- [ ] Sortie modèle invalide → jamais de crash (idle + log).
- [ ] Bouton « Télécharger le log JSON » avec l'I/O LLM tour par tour.

---

## 14. Risques connus

- **Free models** : rate-limits bas et JSON parfois sale → d'où §7.4 (parsing défensif + retry) et §10.3 (séquentiel + backoff). Prévoir que l'utilisateur puisse mettre des modèles payants bon marché.
- **8 joueurs = 8 appels/tour** : lent mais acceptable au tour par tour. Afficher un indicateur « Joueur X réfléchit… ».
- **Clé exposée** : assumé (outil perso, local). Ne pas déployer.
