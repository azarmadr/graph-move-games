## Context

See `proposal.md` — Why. This document records the consolidated shape of the
solution after the first implementation pass was discarded.

**Current state.** `crates/core` has a `Board` that owns a `Grid<u32>`, a fused
`resolve_move`, a thread-local `sample_spawn`, and an `Engine` whose
`make_move` performs merge → node → spawn → node → two edges in one call.
`GameInstance` holds a single `current_board_id`, a score, and a config.

**Constraints that shape the design.**

- The DAG is content-addressed and deduplicated. It must keep that property
  while holding boards from games whose merge behaviour differs.
- `Engine` is serialized and re-imported wholesale. Every piece of live state
  that affects the next action — agent RNG, the Threes deck, spawn credit,
  the last swipe — must serialize with it.
- `crates/tui`, `crates/merge-cli`, and the WASM bridge all consume the engine
  API, so the public facade must stay small and deliberate.
- The board trait is the pivot. Game orchestration must not grow a parallel
  hierarchy above it.

## Goals / Non-Goals

**Goals:**

- Keep one board-level trait with the essential board methods, and build every
  game on top of it without a second gameplay trait.
- Make the board pure content and geometry: no rule value, no randomness, no
  score, no mode.
- Express 2048 and Threes as one board whose `Tile` carries its kind, so merge
  behaviour derives from the tile instead of a separate rule value.
- Make spawning an explicit, spawn-only config that owns values, count, and the
  score formula, and that never reacts to a swipe. Placement policy is the
  game config's `placement` rule, stored on each slot.
- Derive score from the board and the spawn record instead of storing a score
  or reporting score deltas.
- Make `Game` and `Table` first-class, with config and spawn config shared by
  every mode.
- Put graph identity and storage entirely inside the graph module, with
  explicit config and graph schemas.
- Keep the public surface to what other crates actually need.

**Non-Goals:**

- A word tile. Tiles carry a numeric kind today (`Tile::Classic | Threes`);
  the word board is a later concrete type implementing the same traits.
- Networked multiplayer, replayability, or difficulty beyond `RandomBot`.
- A second production board type in this change.
- Preserving the old fused `make_move` contract across the bridge; the bridge
  change is part of this change.

## Design Model

### The pipeline

Every mode is the same three-stage pipeline:

```text
        Swipe ───────────── Board ───────────── Spawn
          │                    │                   │
     tile kind           geometry            values
     (on the tile)        content            count
                                              score credit
                                              placement <- GameConfig
                                                        -> slot.rule
```

- **Swipe** is a board action. Whether two tiles merge is decided by the kind
  carried on each tile; no rule value is supplied at the call site.
- **Board** is the pivot. It owns content, geometry, slide, placement, empty
  positions, and termination. It knows nothing about 2048, Threes, spawning,
  scoring, seats, or modes.
- **Spawn** is a spawn-only config. It owns the value source, the count, and
  the score formula. It is shared by every mode.
- **Placement** is part of the game config. `GameConfig::placement` says
  whether a spawn may use any empty cell or only the line opposite the last
  swipe; each slot stores it at creation.
- **Score** is not a stage and not stored. It is a function of the board and
  the spawn record, supplied by the spawn config.

### Class diagram

From the board up to the engine, with the corrections so far: the tile carries
its kind, `Geometry` replaces the old grid trait, `BoardSlot` is
`(board, rule)`, the spawn config is data only, the Threes deck is one per
game, ids belong to the graph, and the engine speaks `Request`/`Response`
commands — there is no `GameState` DTO.

```mermaid
classDiagram
    direction TB

    class Tile {
        <<enum>>
        Classic(u32)
        Threes(u32)
    }

    class Geometry {
        <<trait>>
        +rows() usize
        +cols() usize
        +get(pos) Option~Tile~
        +set(pos, tile)
        +positions() iterator
        +empties() Vec~Pos~
        +line(direction, index) list of cells
        +slide(direction) Vec~Tile~
        +is_empty() bool
        +is_full() bool
    }

    class BoardGame {
        <<trait>>
        +valid_swipes() Vec~Direction~
        +spawn_space() SpawnSpace
        +apply(action) Result~Board, ActionError~
        +is_terminal() bool
    }

    class Board {
        +grid Grid
    }

    class Action {
        <<enum>>
        Swipe(Direction)
        Place(Vec~Cell~)
    }

    class SpawnRule {
        <<enum>>
        AnyEmpty
        OppositeLine
    }

    class BoardSlot {
        +board Board
        +rule SpawnRule
    }

    class GameConfig {
        +mode ModeConfig
        +rows u8
        +cols u8
        +players u8
        +spawn SpawnConfig
        +placement SpawnRule
        +difficulty Difficulty
    }

    class ModeConfig {
        <<enum>>
        Single
        Race(shared_spawner)
        Crossfire(strategy)
    }

    class SpawnConfig {
        <<enum>>
        Classic(weights, count)
        Threes(seed)
    }

    class Deck {
        +cards Vec~u32~
        +cursor usize
    }

    class ModeState {
        <<enum>>
        Single
        Race(policy, shared_spawner)
        Crossfire(cursors, strategy)
    }

    class Table {
        +slots list of BoardSlot
        +seats list
        +obligations list
        +agents list
        +round u32
        +acted list
    }

    class Game {
        +id GameId
        +config GameConfig
        +history list
        -table Table
        -mode ModeState
        +act(seat, action) TurnReport
        +seats() list
        +obligations() list
        +candidates(seat, chosen) Candidates
        +board(slot) Board
        +pending() list
        +score(slot) u64
        +outcome() Outcome
    }

    class TurnReport {
        +transitions list
    }

    class Candidates {
        +positions list
    }

    class Outcome {
        <<enum>>
    }

    class Seat {
        +id SeatId
        +slot BoardSlot
        +agent AgentRef
    }

    class Obligation {
        <<enum>>
        Swipe
        Place(target)
        +seat SeatId
    }

    class BoardId {
        <<content addressed>>
        +value u64
    }

    class GameId {
        +value u64
    }

    class Edge {
        <<enum>>
        Swipe(Direction)
        Spawn(Vec~Cell~)
    }

    class GraphEdge {
        +from BoardId
        +to BoardId
        +kind Edge
    }

    class GraphStore {
        +nodes map from BoardId to Board
        +edges map from EdgeId to GraphEdge
    }

    class GraphData {
        +nodes map from BoardId to Board
        +edges map from EdgeId to GraphEdge
    }

    class ImportResult {
        +success bool
        +games u32
    }

    class Request {
        <<enum>>
        CreateGame(GameConfig)
        Act(game, seat, action)
        Candidates(game, seat)
        GetGame(GameId)
        GetGraph
        Export
        Import(data)
    }

    class Response {
        <<enum>>
        Created(GameId)
        Turn(game, turn)
        Candidates(Candidates)
        Game(JSON)
        Graph(GraphData)
        Export(JSON)
        Imported(ImportResult)
    }

    class Engine {
        +version u32
        -graph GraphStore
        -games map from GameId to Game
        -next_game_nonce u64
        +handle(request) Response
    }

    Board ..|> Geometry
    Board ..|> BoardGame
    Board --> Tile : cells
    BoardGame ..> Action
    BoardSlot --> Board : holds
    BoardSlot --> SpawnRule : placement
    GameConfig --> ModeConfig : mode
    GameConfig --> SpawnConfig : spawn
    Game --> GameConfig : config
    Game --> ModeState : mode state
    Game --> Deck : Threes only, one per Game
    Game *-- Table
    Table --> BoardSlot : one per slot
    Table *-- Seat
    Table *-- Obligation
    Game ..> Action : one vocabulary
    Game ..> TurnReport : returns
    Engine ..> Action : passes through
    BoardId ..> Board : content hash
    Engine *-- GraphStore
    Engine *-- Game : many
    Engine ..> Request : receives
    Engine ..> Response : returns
    Response --> TurnReport
    Response --> GraphData
    Response --> ImportResult
    GraphStore --> Board : nodes
    GraphStore --> GraphEdge : edges
    GraphEdge --> Edge : kind
    GraphEdge --> BoardId : endpoints
```

Notes on the diagram:

- **`Board`** — `grid::Grid<Option<Tile>>`; `None` is an empty cell, no zero-tile sentinel.
- **`BoardGame`** — no rule argument: the tiles answer validity; no `id` method, identity is a graph concern.
- **`BoardSlot`** — the settled pair is `(board, rule)`.
- **`SpawnRule`** — placement policy: `AnyEmpty` offers every empty cell, `OppositeLine` narrows to the line opposite the last swipe; named by `GameConfig::placement` and copied onto each slot at creation.
- **`SpawnConfig`** — data only: weights/count or seed; value drawing and the score formula are free functions over it, not methods.
- **`Deck`** — Threes runtime state, one deck per `Game`, cursor serializes with the game.
- **`Table`** — open: what else a slot stores (credit, player, last swipe), and whether `last_swipe` is per `Game` or per slot in Race/Crossfire.
- **`Game`** — one public entry point: `act(seat, action)` — swipe and place are `Action` constructors at the call site, not methods; seats/obligations/board are reads over the private `Table`; the mode wiring is private and is the only match on `ModeState`.
- **`Engine`** — the whole surface is `handle(request) -> Result<Response, EngineError>`: commands mutate and record (`CreateGame`, `Act`, `Import`) and `Export` snapshots for persistence, queries read (`Candidates`, `GetGame` returns the serialized `Game` with every slot, `GetGraph` the graph); the engine records `TurnReport`s inside `handle`, so game and graph meet in exactly one place, and nothing here assumes a single board per game.

### Tiles: a kind and a value

```rust
pub enum Tile {
    Classic(u32),
    Threes(u32),
}
```

Empty cells are `None` in the grid; there is no zero-tile sentinel.

- `Classic`: `2, 4, 8, 16, ...`
- `Threes`: `1, 2, 3, 6, 12, 24, ...`

The tile **is** the kind. Merge behaviour reads it directly, so there is no
`Rule` value on the board, no `MergeRule` struct, and no threshold threaded
through board calls. Only these two kinds exist.

A later word game is a separate concrete board with a word tile type,
implementing the same geometry trait; it does not change the numeric board.

### Geometry

`Geometry` is the trait for positions, lines, and sliding. The `grid` crate
supplies the storage; `Board` implements the trait over it. There is no
in-repo `DenseGrid`.

```rust
pub trait Geometry {
    fn rows(&self) -> usize;
    fn cols(&self) -> usize;
    fn get(&self, pos: Pos) -> Option<Tile>;
    fn set(&mut self, pos: Pos, value: Option<Tile>);

    // provided from the four required methods
    fn positions(&self) -> impl Iterator<Item = Pos> + '_;
    fn indexed_iter(&self) -> impl Iterator<Item = (Pos, Option<Tile>)> + '_;
    fn empties(&self) -> Vec<Pos>;
    fn line(&self, direction: Direction, index: u8) -> Vec<(Pos, Option<Tile>)>;
    fn slide(&mut self, direction: Direction) -> Vec<Tile>;
    fn is_empty(&self) -> bool;
    fn is_full(&self) -> bool;
}
```

`Board` holds `grid::Grid<Option<Tile>>` and implements `Geometry`. There is no
`Board<G: Geometry>`: a board is one value the graph can store, hash, compare,
and serialize, and geometry is already independent of 2048/Threes.

`slide` reads the merge kind off the tiles themselves, and passes operands in
reading order (left/upper tile first) even when scanning right or down.

### The board trait

The board trait keeps only the methods the board itself can answer:

```rust
pub(crate) trait BoardGame: Clone + Eq {
    type Action;

    fn valid_swipes(&self) -> Vec<Direction>;
    fn spawn_space(&self) -> SpawnSpace;
    fn apply(&self, action: &Self::Action) -> Result<Self, ActionError>;
    fn is_terminal(&self) -> bool;
}
```

- `valid_swipes` and `is_terminal` take no rule argument: whether a swipe would
  change the board is answered by the tiles.
- `spawn_space` is every empty position, in stable order. It is the full set;
  the slot's `rule` narrows it when a mode needs the opposite line only.
- `apply` is pure. It returns the new board only; it does not report a score or
  the produced tiles.
- There is no `id` method. Identity is a graph concern.

The numeric board is:

```rust
pub(crate) struct Board {
    pub(crate) grid: grid::Grid<Option<Tile>>,
}
```

It has no rule, no threshold, no deck, no score, and no RNG.

Merge is a function of the tile kind:

- **`Classic`**: equal tiles merge. `2 + 2 = 4`, `8 + 8 = 16`.
- **`Threes`**: below `3`, different tiles merge only when their sum is at most
  `3` -- `1 + 2 = 3`, while `1 + 1` and `2 + 2` do not. At or above `3`, equal
  tiles merge -- `3 + 3 = 6`, `6 + 6 = 12`.

### The spawn config

The spawn config is **spawn-only** and data only. It is selected at
creation, stored on `GameConfig`, and shared by every mode. It owns what is
spawned and the score formula — as free functions over it. It never owns a
swipe callback and it has no methods.

```rust
pub enum SpawnConfig {
    Classic { weights: HashMap<u32, u32>, count: SpawnCount },
    Threes { seed: u64 },
}
```

The Threes deck is runtime state, not config: one `Deck` per `Game`, its
cursor serializing with the game. Value drawing and scoring are free
functions over the config:

```rust
fn spawn_count(config: &SpawnConfig, empties: usize) -> usize;
fn draw_values(config: &SpawnConfig, deck: &mut Deck, rng: &mut RngState) -> Vec<u32>;
fn spawn_credit(config: &SpawnConfig, tile: u32) -> u64;
fn score(config: &SpawnConfig, board: &Board, credit: u64) -> u64;
```

There is no `SpawnContext`, no `default_merge`, and no variant method the
board could call: merge behaviour comes from the tile kind.
```

`SwipeTrace` records the direction and the lines a swipe actually changed:

```rust
pub(crate) struct SwipeTrace {
    pub direction: Direction,
    pub changed_lines: Vec<u8>,
}
```

It is spawn-side data, not a callback: nothing on the spawn config reacts to
a swipe, and there is no `after_swipe`. When a spawn is due, the game
narrows `spawn_space()` with the slot's `SpawnRule`:

- `AnyEmpty` offers every empty cell.
- `OppositeLine` offers the empty cells on the line opposite the trace's
  direction, among the lines the swipe changed.
- An opening spawn has no trace, so it offers every empty cell.

The config never mutates during a swipe; the only spawn-side mutation is the
deck cursor advancing when values are drawn.

The spawn config is shared by every mode. A per-slot `credit` value
(described below) carries the spawn-side score contribution so a shared
config does not need per-slot mutable state.

### Scoring: derived, not stored

There is no `score` field on a slot, no `ScoreDelta`, and no `Scoring` enum.
The spawn config owns the formula because the formula depends on what was
spawned; the formula is a free function over the config.

**Classic.** The running 2048 score is the sum of all merge outputs. It can be
recovered from the board and the values that ever entered it:

```text
value(t) = t * (log2(t) - 1)

score(board, credit) = Σ value(tile) - credit
credit               = Σ value(spawned tile)
```

Only spawns above `2` contribute to `credit`; a `4` contributes `4`, an `8`
contributes `16`. This is the formula from the earlier discussion.

**Threes.** The rarity table is a pure function of the board:

```text
rarity(t) = 0                    for t < 3
rarity(t) = 3^(k + 1)            for t = 3 * 2^k
```

So `3 → 3`, `6 → 9`, `12 → 27`, `24 → 81`. The score is the sum over the
board; spawned `1`s and `2`s contribute nothing, and the variant therefore
does not need a credit adjustment.

`spawn_credit(&SpawnConfig, tile)` returns the value to add to the slot's
credit, and `score(&SpawnConfig, board, credit)` computes the score from the
current board and that credit. The game computes a score on demand; nothing
stores one.

### Game and Table are first-class

There is no `GameMode` trait, no `Game<M>`, and no `AnyGame`. One struct owns
the game, and one `Table` owns the shared state:

```rust
pub struct Game {
    pub id: GameId,
    pub config: GameConfig, // carries the SpawnConfig; there is no separate variant field
    table: Table,
    mode: ModeState,
    history: Vec<Action>,
}

pub(crate) struct Table {
    pub slots: Vec<BoardSlot>,
    pub seats: Vec<Seat>,
    pub obligations: Vec<Obligation>,
    pub agents: Vec<Agent>,
    pub round: u32,
    pub acted: Vec<SeatId>,
    // what else a slot stores — spawn credit, owner, last-swipe trace —
    // is open, see the Table note in the class diagram
}

pub(crate) enum ModeState {
    Single,
    Race { policy: SpawnPolicy, shared_spawner: bool },
    Crossfire { cursors: Vec<BoardSlot>, strategy: TargetStrategy },
}
```

`config` is on `Game`, so every mode receives it — dimensions, players, and
the spawn config. No mode carries its own copy of dimensions, weights, deck,
or spawn count. The mode-specific state is only
what genuinely differs: the Race fairness policy, or the Crossfire cursors
and target strategy.

`Game` is the public gameplay surface:

```rust
impl Game {
    pub fn act(&mut self, seat: SeatId, action: Action) -> Result<TurnReport, GameError>;

    // reads over the private Table
    pub fn seats(&self) -> &[Seat];
    pub fn obligations(&self) -> &[Obligation];
    pub fn board(&self, slot: BoardSlot) -> Option<&Board>;
    pub fn candidates(&self, seat: SeatId, chosen: &[Pos]) -> Candidates;
    pub fn pending(&self) -> &[SeatId];
    pub fn score(&self, slot: BoardSlot) -> u64;
    pub fn outcome(&self) -> Option<Outcome>;
}
```

`act` is the only public gameplay entry point: callers construct
`Action::Swipe(direction)` or `Action::Place(cells)` at the call site, and
`act` runs the mode wiring (the only match on `ModeState`) and drives every
automated obligation that becomes due until a human obligation is pending.
It returns a `TurnReport` of board transitions. There is no `swipe`/`place`
pair on `Game`, and no gameplay verb on `Engine` either — the engine reaches
`Game` only by handling `Request::Act`.

A mode is a private set of wiring methods selected by `ModeState`, not a
public trait. Adding a mode adds a variant and its wiring; no public
abstraction changes.

### Ids live in the graph

`BoardId`, `EdgeId`, and `GameId` move from `types.rs` into
`graph/ids.rs`. The board trait loses `id`; the graph computes board identity
from board content. The tile carries its kind, so kind is hashed with the
cells — no threshold is threaded in.

```rust
pub struct BoardId(u64);
pub struct EdgeId(u64);
pub struct GameId(u64);

impl From<&Board> for BoardId {
    fn from(board: &Board) -> Self {
        let mut h = Fnv1a::new();
        board.hash_content(&mut h);
        Self(h.finish())
    }
}
```

Boards whose cells match but whose tile kinds differ are different boards and
must not share a node. Hashing the content, kind included, keeps one graph
store correct when a Classic game and a Threes game run together. The board
itself still carries no rule and no id.

### Graph storage schema

The graph is an explicit pair of maps. There is no hidden index to rebuild,
and the node is the board itself — no wrapper, no rule field.

```rust
pub(crate) struct GraphEdge {
    pub from: BoardId,
    pub to: BoardId,
    pub kind: Edge,
}

pub(crate) enum Edge {
    Swipe(Direction),
    Spawn(Vec<Cell>),
}

pub(crate) struct GraphStore {
    pub nodes: HashMap<BoardId, Board>,
    pub edges: HashMap<EdgeId, GraphEdge>,
}
```

`EdgeId` hashes `(from, to, kind tag, payload)`: tag `0` for `Swipe` with the
direction, tag `1` for `Spawn` with each cell's position and value.

The serialized graph schema is:

```json
{
  "nodes": {
    "<BoardId>": {
      "dim": [4, 4],
      "tiles": [{ "pos": { "r": 0, "c": 1 }, "tile": { "Classic": 2 } }]
    }
  },
  "edges": {
    "<EdgeId-A>": {
      "from": "<BoardId>",
      "to": "<BoardId>",
      "kind": { "Swipe": "Left" }
    },
    "<EdgeId-B>": {
      "from": "<BoardId>",
      "to": "<BoardId>",
      "kind": { "Spawn": [{ "pos": { "r": 3, "c": 2 }, "value": 4 }] }
    }
  }
}
```

The graph stores boards and board actions. It never stores a game, a seat, a
slot, a score, a spawn config, or a mode.

### Config schema

One creation payload: a `GameConfig`. The spawn config is a field of it, and
`ModeConfig` is an enum of the mode's options. There is no `CreateGame`
wrapper, no separate `variant` field, and no `merge` field — merge derives
from the tile kind.

```rust
pub struct GameConfig {
    pub mode: ModeConfig,
    pub rows: u8,
    pub cols: u8,
    pub players: u8,
    pub spawn: SpawnConfig,
    pub placement: SpawnRule,
    pub difficulty: Difficulty,
}

pub enum ModeConfig {
    Single,
    Race { shared_spawner: bool },
    Crossfire { strategy: TargetStrategy },
}

pub enum SpawnConfig {
    Classic { weights: HashMap<u32, u32>, count: SpawnCount },
    Threes { seed: u64 },
}

pub enum SpawnCount {
    Fixed(u8),
    ByEmpties,
}
```

At creation Classic keeps weights and count; Threes shuffles a deck from the
seed; `placement` is copied onto every slot as its `rule`. `Game` stores the
resolved `GameConfig` and the live deck.

A creation payload, with the enum variants spelled out:

```json
{
  "mode": { "Race": { "shared_spawner": true } },
  "rows": 4,
  "cols": 4,
  "players": 3,
  "spawn": {
    "Classic": { "weights": { "2": 9, "4": 1 }, "count": { "Fixed": 1 } }
  },
  "placement": "AnyEmpty",
  "difficulty": 1
}
```

Other variants occupy the same shape: `"mode": "Single"`,
`"spawn": { "Threes": { "seed": 42 } }`. There is no second payload
specification.

The engine serialization schema is:

```json
{
  "version": 2,
  "graph": { "nodes": {}, "edges": {} },
  "games": {
    "<GameId>": {
      "config": {
        "mode": "Single",
        "rows": 4,
        "cols": 4,
        "players": 1,
        "spawn": { "Threes": { "seed": 42 } },
        "placement": "OppositeLine",
        "difficulty": 1
      },
      "deck": { "cards": [1, 2, 3], "cursor": 0 },
      "table": {
        "slots": [{ "board": {}, "rule": "AnyEmpty" }],
        "seats": [],
        "obligations": [],
        "agents": [],
        "round": 0,
        "acted": []
      },
      "mode": "Single",
      "history": []
    }
  },
  "next_game_nonce": 1
}
```

The game is keyed by its map key; there is no `"id"` field inside it. The
deck is runtime state serialized next to the config, not part of it.

### Module diagram

```text
crates/core/src
│
├── lib.rs                 facade: re-exports only
│
├── grid/
│   └── mod.rs             Pos
│
├── board/
│   ├── mod.rs             Board · BoardGame · Geometry · Tile · Action · Cell
│   │                      Direction · SpawnSpace · ActionError
│   └── move_logic.rs      line scan · slide · merge (decided by tile kind)
│
├── graph/
│   ├── mod.rs             GraphStore · GraphEdge · Edge · GraphData
│   ├── ids.rs             BoardId · EdgeId · GameId
│   └── hash.rs            Fnv1a, internal to graph
│
├── engine.rs              Engine · Request · Response · EngineError
│                          ImportResult
│                          Game · Table · Seat · Obligation · Agent · ModeState
│                          GameConfig · ModeConfig · SpawnConfig · SpawnCount
│                          Difficulty · TargetStrategy
│                          Deck · SwipeTrace · SpawnPolicy
│                          spawn free functions (count · draw · credit · score)
│                          private mode wiring: single · race · crossfire
└── ...
```

Dependency direction:

```text
  grid ──▶ board ──▶ engine ──▶ wasm · tui · merge-cli
             │          ▲
             └──▶ graph ┘
```

- `grid` holds `Pos`; the external `grid` crate supplies storage.
- `board` knows `grid`, and nothing about games.
- `graph` knows `board` and `ids`, and nothing about games.
- `engine` is the only place that joins a `Game` to a `GraphStore`.

### Visibility

Only the facade is `pub`:

```text
pub
  Engine · EngineError · Request · Response · ImportResult
  Game · GameError · Seat · SeatId · Obligation · Agent · Candidates
  · TurnReport
  GameConfig · ModeConfig · SpawnConfig · Difficulty · TargetStrategy
  Action · Direction · Pos · Cell · SpawnSpace
  Board · BoardGame · Geometry · Tile · BoardSlot · SpawnRule
  BoardId · EdgeId · GameId
  Edge · GraphData · Outcome

pub(crate)
  Table · ModeState · Deck · SpawnPolicy · SwipeTrace
  GraphStore · GraphEdge

private
  line/slide helpers · merge helpers · score helpers · mode wiring helpers
```

Tests use `pub(crate)` types directly. No public method exists only to forward
to another public method. There is no `swipe`/`place` pair on `Board` or
`Game`: each takes one `Action` and does the work the action names. `Engine`
has no gameplay verbs at all — commands are its API.

### Modes

Every mode is the same pipeline with a different seat table:

| Mode | Slots | Swipe seats | Placement seats | Spawn scope |
|---|---|---|---|---|
| `Single` | 1 | one human | one bot | the one slot |
| `Race` | N | one per player | one shared bot (default) | every live slot |
| `Crossfire` | N ≥ 2 | one per player | one per player | one rotating target |

All three use the same `Board`, the same `GameConfig`, and the same
`SpawnConfig`. The spawn config is selected at creation and can be Classic or
Threes under any mode. Placement follows the target slot's `SpawnRule`:
`AnyEmpty` offers every empty cell, `OppositeLine` narrows to the line
opposite that board's last swipe.

### Commands

The engine hands out no object references. Its whole surface is one entry
point:

```rust
impl Engine {
    pub fn handle(&mut self, request: Request) -> Result<Response, EngineError>;
}

pub enum Request {
    CreateGame(GameConfig),
    Act { game: GameId, seat: SeatId, action: Action },
    Candidates { game: GameId, seat: SeatId },
    GetGame(GameId),
    GetGraph,
    Export,
    Import(data),
}

pub enum Response {
    Created(GameId),
    Turn { game: GameId, turn: TurnReport },
    Candidates(Candidates),
    Game(String),   // the serialized Game: config, table with every slot, mode, history
    Graph(GraphData),
    Export(String), // the serialized engine: version, graph, games, nonce
    Imported(ImportResult),
}
```

- **Commands mutate.** `CreateGame` and `Act` run the game and record the
  resulting transitions into the graph *inside* `handle` — the command is the
  one place where game and graph meet. `Import` replaces wholesale, `Export`
  snapshots the engine for persistence.
- **Queries read.** `GetGame` returns the serialized `Game`, table and every
  slot included; `Candidates` reports what a pending seat may do next. There
  is no `GameState` DTO and no `active_board`: the
  frontend derives which board to render from the pending seat's slot.
- **Everything is serializable.** Requests and responses are the wire
  format. The wasm bridge, the TUI, and a future network client all send the
  same `Request`s, and a database can later sit behind `handle` without
  changing the surface.

### The turn

```text
handle(Request::Act { game, seat, action: Action::Swipe(dir) })
  → Game::act(seat, action)
    → Board::apply(Swipe(dir))
    → update the slot's last swipe (direction + changed lines)
    → create the placement obligation
    → drive automated seats until a human obligation is pending
    → TurnReport { transitions, created, resolved, pending }
  → handle records each transition:
      insert before/after boards, id = BoardId::from(&board)
      insert the Swipe or Spawn edge
  → Response::Turn { game, turn }

handle(Request::Act { game, seat, action: Action::Place(cells) })
  → Game::act(seat, action)
    → draw spawn values from SpawnConfig (free function over it)
    → narrow spawn_space() by the target slot's SpawnRule
    → Board::apply(Place(cells))
    → update slot credit
    → create the next swipe obligation
    → TurnReport
```

`handle` is not a second implementation: it calls `Game::act` exactly once
and records the transitions the game reports. The engine never invents a
transition.

### Opening and termination

- Creation inserts empty boards and an opening placement obligation. The
  opening spawn is the first action; there is no seeded starting tile.
- A Threes opening has no swipe trace, so it may place on any empty cell.
- A slot is terminated when it has no valid swipe. A terminated slot has no
  empty positions, so it leaves the placement scope and the round gate.
- A match ends when every slot is terminated. Scores are then computed from
  each slot's board and credit, and the highest score wins.

## Decisions

### D1. One board trait; one first-class Game

`BoardGame` is the only gameplay contract below the engine. It describes what a
board can answer. `Game` is a concrete struct with a concrete `Table`; game
orchestration is not a second trait. The `Table` already holds every shared
ingredient, so a `GameMode` trait would only add a parallel dispatch layer.

*Alternative rejected:* `Table` + `GameMode` trait, or `Game<M>` + `AnyGame`.
Both duplicate the same match, force an associated type, and still need one
match at storage.

### D2. The board holds no rule

A `Rule` value on the board would fix merge behaviour to the stored content
and force a threshold through every call. Instead the tile carries its kind,
so merge behaviour travels with the content. The board answers
`valid_swipes`, `apply`, and `is_terminal` with no rule argument, and the
graph hashes board content alone — kind included — because two boards whose
cells differ in kind are different boards.

### D3. The tile carries its kind

`Tile::Classic(u32) | Threes(u32)` tags every cell. Merge behaviour, and any
future kind-specific behaviour, reads the tag; there is no parallel rule
value, no threshold threading, and no sentinel encoding. A later word game is
a different concrete board with a different tile type, implementing the same
traits.

### D4. Merge derives from the tile kind

Only two kinds exist, and each defines its own merge:

- `Classic`: equal tiles merge. `2 + 2 = 4`, `8 + 8 = 16`.
- `Threes`: below `3`, different tiles merge only when their sum is at most
  `3` -- `1 + 2 = 3`, while `1 + 1` and `2 + 2` do not. At or above `3`,
  equal tiles merge -- `3 + 3 = 6`, `6 + 6 = 12`.

There is no `MergeRule { split }` and no `split = 4` configuration; a
hypothetical intermediate split was never a real game, and the configurability
would leak a rule value into the board and the graph.

### D5. Spawn config is spawn-only and data only

The spawn config answers what is spawned — values, count, score formula — as
an enum of data plus free functions over it. It has no methods, no swipe
method, no `after_swipe`, and no mode knowledge. The slot's `SpawnRule` owns
placement — copied from `GameConfig::placement` at creation — and the game
narrows `spawn_space()` with it and reads the `SwipeTrace`
when a spawn is due.

### D6. Scoring is derived

The board reports no score and `apply` returns no score delta. Classic score is
`Σ t·(log2 t − 1)` minus the spawn credit; Threes score is the rarity sum over
the board. Both formulas are free functions over the spawn config, and the
game computes a score when it needs one. A slot stores only the spawn credit,
which is spawn bookkeeping, not a score.

### D7. Config and spawn config are shared by all modes

`GameConfig` — carrying `SpawnConfig` — is a field on `Game`. A mode adds only
its seat wiring, fairness policy, or target cursors. This prevents dimensions,
weights, deck, and count from being repeated per mode and drifting.

### D8. Table is first-class

`Table` owns slots, seats, obligations, agents, the round, and the acted set.
`Game` owns the table and the mode wiring. No trait sits between them.

### D9. Ids belong to the graph

`BoardId`, `EdgeId`, and `GameId` live in `graph/ids.rs`. The board trait does
not report identity. `BoardId` hashes board content — tile kind included;
`EdgeId` hashes the transition; `GameId` is nonce-derived. The graph node is
the board itself, so identity is recomputable on import with no stored rule.

### D10. Geometry is a trait; Board is concrete

`Geometry` (the renamed grid trait) is the reusable positions/lines/sliding
contract. The external `grid` crate supplies storage; there is no in-repo
`DenseGrid`. `Board` is the concrete board, implementing `Geometry` and
`BoardGame` over `grid::Grid<Option<Tile>>`. There is no `Board<G>`: the graph
needs one concrete board value, and geometry does not vary with the game.

### D11. Public surface is a facade

Only cross-crate needs are `pub`. `Game`, `Table`, `ModeState`, `Deck`,
`GraphStore`, and the wiring helpers are `pub(crate)` or private; `SpawnConfig`
and `BoardGame` are public because callers construct payloads and read boards.
No shallow public aliases.

### D12. One action vocabulary and obligations

`Action` is `Swipe(Direction) | Place(Vec<Cell>)`. The obligation says whether
a swipe or a placement is due and which slot it targets. The seat's scope says
where a shared placement applies. A mode never invents a second move type.

### D13. Placement fairness is structural

A placement seat's candidate set is fixed before an agent chooses: the
intersection of the fillable slots' empty sets, degraded by identical-empty-set
clusters, then independent. The agent chooses within that set; it cannot widen
it. The no-skip ledger records and repays shortfalls and marks divergence.

### D14. Spawn count is configuration

`SpawnCount::{Fixed, ByEmpties}` belongs to the Classic spawn config. A
Threes spawn places one card. A scaled count is `ceil(ln(empties))`, clamped
to the slot's empties and never below one for a fillable slot.

### D15. The engine is the command handler and recorder

`Game` drives automated obligations until a human obligation is pending.
`Engine::handle` runs a `Request`, records the resulting transitions into
the graph, and answers with a `Response` — the recording happens inside the
command, so there is exactly one place where game and graph meet. Agent RNG,
the deck, the spawn credit, and the last swipe all serialize with the game.

### D16. A match opens with a spawn

Creation inserts empty boards and resolves an opening placement. No starting
tile is special-cased. Every tile, including the first, arrives through the
spawn config.

### D17. `Edge::Move` becomes `Edge::Swipe`

"Move" no longer names a game action; the edge carries a board-level swipe.
The serialized kind tag stays `0`, so edge identity for an unchanged
transition is stable.

### D18. The engine API is commands, not object references

`Engine::handle(Request) -> Result<Response, EngineError>` is the only entry
point. `GameState` is gone: it assumed one board per game through
`active_board` and threw the `Table` away, while a game now holds several
slots. Commands mutate inside `handle` — where the game's `TurnReport` is
recorded into the graph — and queries answer with the serialized `Game` or
the graph. Both sides are serializable, so the same surface is the wire
format for the bridge, a network client, and a future database.

## Risks / Trade-offs

- **A tag on every tile.** `Tile::Classic(u32) | Threes(u32)` adds a
  discriminant to each cell and makes the serialized tile an enum instead of a
  bare number. That is the cost of letting merge behaviour travel with the
  content instead of a threshold threaded through every call.
- **Recomputing score is O(cells).** Boards are small, and a score is computed
  only when the UI or an outcome asks. If it ever matters, a cached score can
  be added without changing the formula.
- **Spawn credit is per slot.** A shared spawn config cannot hold one credit
  for several boards. The credit lives on the slot and is passed into the
  free score function.
- **Old exports stop deserializing.** `Engine::version` is bumped with the
  graph-format change, and the version is checked before the graph is parsed.
- **`tui` and `merge-cli` use the old fused API.** They must be ported to
  `Engine::handle` and to the graph's explicit schema.
- **The Threes deck is serialized state.** Import must restore the deck cursor,
  or the next card changes. The export/import test covers it.
- **Crossfire with Threes spawning needs a swipe trace.** The target board's
  last trace is used; if none exists, any empty cell is admissible. The spec
  states this explicitly.

## Migration Plan

1. **Group 2:** the `Tile` enum, the board trait over
   `grid::Grid<Option<Tile>>`, kind-derived merge, graph IDs, and the
   node-is-the-board schema. Route the existing fused `Engine::make_move`
   through these pieces behind the old signature. No external contract change
   yet.
2. **Group 3:** rename `Edge::Move` to `Edge::Swipe`; bump `Engine::version`
   and gate the version before graph deserialization.
3. **Group 4:** agent, seeded RNG, serialized agent state.
4. **Group 5:** first-class `Game`/`Table`, `GameConfig`/`SpawnConfig`,
   `SwipeTrace`, the Single mode, opening spawn, and the single `act` verb.
5. **Group 6:** Threes spawning, deck, opposite-line candidates, rarity score,
   and the kind-derived Threes merge tests.
6. **Group 7:** the fairness policy and spawn-count rules.
7. **Group 8:** Survival Race.
8. **Group 9:** Crossfire.
9. **Group 10:** WASM bridge and frontend.
10. **Group 11:** port `tui` and `merge-cli`.
11. **Group 12:** full verification.

Rollback is per group. Groups 1–4 keep the old external contract; groups 5–9
are internal until the bridge changes; group 10 exposes the new contract.

## Open Questions

- **Persistence behind `handle`.** Commands are designed to survive in-process
  objects: the eventual plan is a database behind `Engine::handle`, with
  `Request`/`Response` as the wire format and `GetGame` reading persisted
  state instead of a live map. Nothing in the surface assumes the engine is a
  long-lived in-memory struct, but the storage split (what is a row, what is
  the graph) is a later change.
- Whether the fairness ledger should cap shortfall records or accumulate for
  the whole match. It does not change the design.
- Whether Crossfire's default target strategy should be rotation or
  first-come-first-served. Rotation ships; the declaration selects the other.
- Which frontend helper owns the variant display (Classic tile values versus
  Threes tile values). The engine returns natural values, so the frontend only
  needs labels, not decoding.
- The later word board's tile type and vocabulary identity. It is a separate
  change and must not change the numeric board contract.
