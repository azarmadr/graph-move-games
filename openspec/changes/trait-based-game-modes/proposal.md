## Why

Every game mode today is welded into `Engine::make_move`, which fuses the swipe and the spawn into one atomic call on one board. That makes two things structurally impossible: applying a spawn to a board *other* than the one being moved, and running several boards under one turn structure at all. Separately, `Board::sample_spawn` draws from thread-local `rand::rng()` — no seed, no state — so placement randomness lives nowhere in the game state: it cannot be owned by a bot, shared across boards, or saved.

The codebase is already shaped for this. `Edge::Move` and `Edge::Spawn` are distinct transition kinds, and `GraphStore` is a content-addressed DAG of boards and board actions. Only the orchestration layer fuses them. `engine.rs` already documents the property this change promotes into a game mechanic: *"the deterministic merge step converges so the Move edge is shared. Spawn outcomes are intentionally random and may diverge."*

The change keeps one board-level trait and makes the game above it a single first-class structure. Today's single-player 2048 becomes the degenerate composition at one slot, not a special case, and Survival Race becomes a composition of the same parts.

## What Changes

- **One board trait** — reports board facts (`valid_swipes`, `spawn_space`), applies a pure action, and reports termination. It holds no rule value, score, RNG, mode, seat, or identifier. A board never reports which kind of action is due; that is game-level knowledge.
- **`Geometry` is the trait; `Board` is concrete** — geometry (positions, lines, sliding) is a trait; the external `grid` crate supplies storage. The board is one concrete value (`grid::Grid<Option<Tile>>`) that the graph can store, compare, hash, and serialize. There is no in-repo `DenseGrid` and no `Board<G>`.
- **Merge derives from the tile kind** — `Tile::Classic(u32)` and `Tile::Threes(u32)` each define their own merge. There is no `MergeRule`, no `split` configuration, and no threshold on the board or beside it in the graph.
- **The tile carries its kind** — tiles are `Tile::Classic(u32) | Threes(u32)` over `Grid<Option<Tile>>`; empty cells are `None`, with no zero sentinel. A later word board is a different concrete tile type implementing the same traits.
- **Spawn is a spawn-only config** — `SpawnConfig` is data (`Classic { weights, count } | Threes { seed }`) shared by every mode; value drawing and the score formula are free functions over it. It has no swipe callback and no `after_swipe`. Placement policy is `GameConfig::placement` (`AnyEmpty` vs `OppositeLine`), copied onto each slot as its `SpawnRule`; the game narrows `spawn_space()` with it and reads the `SwipeTrace` when a spawn is due.
- **Score is derived, never stored** — free functions over the spawn config compute the score from the board and the recorded spawn credit. Classic uses `Σ t·(log2 t − 1)` minus spawn credit; Threes uses the rarity sum `3^(k+1)` for `3·2^k`. There is no score field, no `ScoreDelta`, and no scoring enum.
- **`Game` and `Table` are first-class** — one concrete `Game` owns one first-class `Table` of slots, seats, obligations, and agents. There is no `GameMode` trait, no `Game<M>`, and no `AnyGame` enum. A mode is private wiring over `ModeState`.
- **Config lives on `Game`** — every mode receives the same `GameConfig`, which carries the `SpawnConfig`; only fairness policy and target cursors remain mode-specific.
- **Swipe and spawn are separate actions under one verb** — a swipe and a spawn are `Action` variants applied through a single `act`; the game then drives every obligation that becomes due and can be resolved by an automated agent. **BREAKING** for the WASM bridge contract.
- **The engine speaks commands, not state** — `Engine::handle(Request) -> Result<Response, EngineError>` is the whole surface: commands (`CreateGame`, `Act`, `Import`) mutate and record into the graph inside `handle`, queries (`GetGame`, `GetGraph`) answer with the serialized game or the graph. There is no `GameState` DTO: `active_board` assumed one board per game and discarded the `Table`. Requests and responses are serializable, so they are also the wire format for a future network client and a database behind `handle`. **BREAKING** for the WASM bridge contract.
- **Seeded, serializable randomness** — randomness lives with the agent that needs it and serializes with the game, so a save restores with its agents intact.
- **Agent abstraction** — a bot and a human fill a seat identically; one agent may hold seats on several boards and acts on each when due.
- **N-way spawn fairness policy** — placement across an arbitrary set of board slots, with a fairness ladder (intersection → cluster → independent), a ledger that never skips a fillable slot, and divergence marking.
- **Spawn count scaling** — a Classic spawn places a fixed count or a count scaled by the natural logarithm of empty cells (ceiling-rounded, never below one for a fillable slot). A Threes spawn places one card.
- **Survival Race mode** — N board slots, one swipe seat per player, and a single bot whose placement seat spans every slot (default), with per-slot same-seed bots as an in-game alternate.
- **Crossfire mode** — N board slots where each player swipes their own board and fires one spawn at a single opponent's board chosen by a declared strategy (rotation by default), with an immediate counterattack.
- **Threes is a spawn config, not a mode** — the Threes tile kind (its merge) plus the Threes spawn config (deck, rarity score) and `placement: OppositeLine` in the game config. It composes with any mode; there is no separate Threes mode or Threes board type.
- **IDs and schema live in the graph** — `BoardId`, `EdgeId`, and `GameId` move into the graph module. `BoardId` hashes board content with the tile kind included, and the node is the board itself — no rule or threshold is stored beside it. `GraphStore` is explicit node and edge maps, so the serialized schema is the storage schema.
- **Fix `Board::valid_moves`** — it never returned `Right` or `Down` and could emit duplicates. `valid_swipes` is load-bearing the moment anything depends on it.
- **Rename `Edge::Move` → `Edge::Swipe`** — "move" no longer names anything in the game model (a turn is an `Action`), while the edge carries a board-level swipe.

## Capabilities

### New Capabilities

- `board-actions`: the board trait, the `Geometry` contract, the `Tile` kind with kind-derived merge, pure action application, spawn space, and termination. A board is content and geometry only: no rule value, score, RNG, mode, or identifier.
- `game-mode`: the first-class `Game` and `Table` — slots, seats, obligations, agents, candidates derived from board reports, obligation timing, pending seats, and outcome. Config and spawn config are shared by every mode.
- `agent`: the agent abstraction — bots interchangeable with humans, agents holding seats on several boards, agent-owned seeds, serializable agent state, per-seat handicaps.
- `spawn-fairness`: N-way placement policy over a seat's slot scope, the fairness ladder, spawn count rules, the no-skip ledger, and divergence marking.
- `survival-race`: N-player mode composed of one swipe seat per player and a single bot whose placement seat spans every board slot, with per-slot same-seed bots as an in-game alternate.
- `crossfire`: N-player mode composed of one swipe seat per player on their own slot and one placement seat per player firing at a target chosen by a declared strategy, with immediate counterattack.
- `threes-board`: the Threes tile kind and the Threes spawn config — deck-driven values, opposite-line placement, rarity scoring, and composition with any mode. The artifact path is kept from the earlier draft; its content is now kind- and config-based.

### Modified Capabilities

- `wasm-bridge`: the bridge speaks commands — `handle(Request) -> Response` instead of `make_move`/`get_state`/`create_game`; creation takes one `GameConfig`; swipes and spawns are `Action`s in `Request::Act`; `candidates` reports the next choice; `GetGame` returns the serialized game (all slots) because there is no `GameState`; returned scores are derived; exported state includes the deck, spawn credit, last swipe, and agent state.
- `graph-model`: `BoardId` hashes board content with the tile kind included; IDs live in the graph module; the node is the board itself; `GraphStore` is explicit node and edge maps; the graph records boards and board actions only, never games, seats, slots, scores, or spawn configs.
- `graph-rendering`: edge kind names in the graph payload change (`Move` → `Swipe`); colors, arrow markers, and inspector labels keyed on the renamed kind.
- `instance-management`: game creation takes one config (mode, dimensions, players, spawn config, placement rule, difficulty), starts from empty boards, and resolves an opening spawn as the game's first action; termination and score are derived; state is read back as the serialized game, not a `GameState`.

## Impact

**Crates**

- `crates/core` — largest change. `grid` holds `Pos`; `board` holds `Geometry`, the `Tile` kind, the concrete `Board`, and the board trait; `graph` holds IDs, the hasher, and the explicit node/edge store; `engine.rs` holds the command surface (`Request`/`Response`), the first-class `Game`, `Table`, config, spawn config, and private mode wiring, and joins a game to the graph inside `handle`. `spawn.rs` splits into a board-side placement and a caller-side sampler. `types.rs` loses its IDs and its score field.
- `crates/wasm` — the bridge contract becomes `handle(Request) -> Response`: creation, act (swipe and spawn through one command vocabulary), candidates, `GetGame`, export/import; `createGameWithConfig` takes the single-config shape; `export_graph`/`import_graph` payloads grow deck, credit, last-swipe, and agent state.
- `crates/tui`, `crates/merge-cli` — the `tui` game loop must move to the command surface; `merge-cli` must carry config, deck, agents, and obligations through merge/rebuild or silently drop them from merged exports.

**Frontend**

- `src/utils/wasmBridge.ts` — the command contract (`Request`/`Response`) and the graph payload edge kinds.
- `src/components/GameApp.ts`, `GameBoard.ts` — input handling asks for the seat's candidates (one placement at a time); the rendered board is derived from the pending seat's slot instead of `active_board`; the graph inspector and edge legend key off `Swipe`.
- `src/__tests__/` — tests that drive moves through the old fused call.

**Backward compatibility**

- Exported engine JSON changes shape and gains fields. `Engine::version` is bumped and checked **before** the graph is deserialized, so old exports are rejected with a clear message rather than failing mid-parse.

**Out of scope**

- Difficulty levels beyond `RandomBot`.
- Networked or asynchronous multiplayer. Survival Race and Crossfire are local.
- Changing the content-addressing scheme beyond hashing the tile kind with the content.
- A word tile or word board. Tiles carry a numeric kind today; a word board is a later concrete type implementing the same traits.
