## 1. Fix `valid_swipes` before anything depends on it

- [x] 1.1 Add a property test for `Board::valid_moves`: for every board and every direction, the direction is reported iff applying it produces different content, and no direction appears twice.
- [x] 1.2 Fix `Board::valid_moves` (`board/mod.rs` ~225, ~243): it never reported `Right` or `Down` and could emit duplicates. Also fixed `merge_line`'s swapped row/column length, which panicked on non-square boards, and replaced the broken line helpers with a correct in-place scan (no board clone, no per-line allocation) that detects slide-then-merge.
- [x] 1.3 Add the `is_terminated` equivalence test (`no swipes` ⟺ `terminated`) and confirm it passes before and after 1.2, so the fix is observed rather than assumed.

## 2. Tile kind, Geometry, board trait, concrete board, graph IDs

- [ ] 2.1 Add the `Tile` enum `Classic(u32) | Threes(u32)` and the `Geometry` trait (rows, cols, get, set; provided positions, empties, line, slide, is_empty, is_full). Keep the external `grid` crate for storage and keep the in-repo `grid` module holding `Pos`; there is no `DenseGrid`.
- [ ] 2.2 Implement kind-derived merge: `Classic` merges equal tiles; `Threes` merges different tiles below 3 only when their sum is at most 3 and equal tiles at or above 3. No `MergeRule`, no threshold parameter anywhere. Test both kinds plus no-double-merge in one swipe.
- [ ] 2.3 Define the board trait (`BoardGame`), `Action::{Swipe, Place}`, `SpawnSpace`, and `ActionError`. The trait has only `valid_swipes()`, `spawn_space()`, `apply(action)`, and `is_terminal()` — no rule argument, no `id`, no score, no RNG.
- [ ] 2.4 Replace `Board { tiles: Grid<u32> }` with `Board { grid: grid::Grid<Option<Tile>> }` and implement `Geometry` and `BoardGame` for it. Route slide/merge through `Geometry::slide` and the tile kind, and make `apply` pure: a swipe returns the merged board, a placement sets exactly the given cells.
- [ ] 2.5 Split `Board::sample_spawn` into a board-side placement (`apply(Place(cells))`) and a caller-side sampler. The board draws from no random source. Keep the existing thread-local sampler alive temporarily behind the caller until group 4 replaces it with an agent-owned RNG.
- [ ] 2.6 Add `graph/ids.rs` with `BoardId`, `EdgeId`, and `GameId`; `BoardId` hashes board content with the tile kind included (`impl From<&Board> for BoardId`). The graph node is the board itself — no `BoardNode`, no rule field. Rewrite `GraphStore` as explicit `nodes: HashMap<BoardId, Board>` and `edges: HashMap<EdgeId, GraphEdge>`, with no hidden petgraph index. Port `crates/wasm` and `crates/merge-cli` to the explicit maps.
- [ ] 2.7 Route the fused `Engine::make_move` through the new pieces while keeping its external signature and single-board contract. Stop storing or reporting a score on the board.
- [ ] 2.8 Tests: geometry operations are rule-agnostic; `apply` is pure for identical inputs; `spawn_space` is stable and empty-only; swipe availability and termination agree; a placement changes exactly the named cells; identical cells with different tile kinds yield different `BoardId`s; the graph serializes and restores as explicit node/edge maps.

## 3. Rename `Edge::Move` → `Edge::Swipe`

- [ ] 3.1 Rename the variant and JSON key; keep the serialized kind tag at `0` so edge hashing is unchanged.
- [ ] 3.2 Bump `Engine::version` and stage a version check that reads the version **before** the graph is deserialized, so pre-rename exports are rejected with a clear message.
- [ ] 3.3 Update the WASM payload, `src/utils/wasmBridge.ts`, and the graph edge legend/inspector labels (`Move` → `Swipe`).
- [ ] 3.4 Tests: `EdgeId` is unchanged for the same transition, and an old export is rejected by version rather than failing to parse.

## 4. Agent, seeded randomness, serialized state

- [ ] 4.1 Define `Agent`, `AgentKind`, `Difficulty`, and `RngState` (`seed`, `draws`).
- [ ] 4.2 Replace the remaining thread-local `rand::rng()` in the sampling path with an agent-owned `RngState` passed into the sampler.
- [ ] 4.3 Serialize agent state with the game; add an export/import round-trip test asserting the stream resumes at the same draw.
- [ ] 4.4 Carry agent state through `crates/merge-cli` so merged exports do not silently drop it.

## 5. First-class `Game`, `Table`, config, spawn config, Single mode, command surface

- [ ] 5.1 Define `Game`, `Table`, `Seat`, `SeatId`, `BoardSlot { board, rule }`, `SpawnRule::{AnyEmpty, OppositeLine}`, `Obligation`, `Candidates`, `TurnReport`, and private `ModeState`.
- [ ] 5.2 Define `GameConfig`, `ModeConfig`, `SpawnConfig::{Classic, Threes}`, `SpawnCount`, `SpawnRule`, and `Difficulty` as one creation payload — no `CreateGame` wrapper, no `VariantConfig`, no merge field. `GameConfig::placement` is copied onto each slot as its rule at creation.
- [ ] 5.3 Define the spawn-side free functions over `SpawnConfig` — `spawn_count`, `draw_values`, `spawn_credit`, `score` — plus `Deck` (one per game) and `SwipeTrace`. Spawn config is data only: no methods, no swipe callback, no `after_swipe`; placement narrowing uses the slot's `SpawnRule`.
- [ ] 5.4 Implement `Single` as the scope-1 mode wiring. Creation inserts an empty board and resolves an opening spawn as the first action; no seeded tile.
- [ ] 5.5 Implement obligation resolution with the `Immediate | EndOfRound` option, the round gate, and exclusion of seats whose scope has no live slot.
- [ ] 5.6 Define `Request`/`Response` and `Engine::handle` as the only engine entry point: `CreateGame`, `Act`, `Candidates`, `GetGame`, `GetGraph`, `Export`, `Import`. Commands record each `TurnReport`'s transitions into the graph inside `handle`; there is no `GameState`. Append each action to `history`.
- [ ] 5.7 Tests: single-player equals the composition at one slot; history round-trips; candidates derive from `valid_swipes`/`spawn_space`; last-swipe trace and deck survive export/import; score is derived and never stored; `handle` rejects an invalid swipe without touching the graph.

## 6. Threes spawn config and kind-derived Threes merge

- [ ] 6.1 Test the Threes merge through the tile kind: `1+2=3`, `3+3=6`, `6+6=12`, no `1+1`, no `2+2`, and no double merge in one swipe.
- [ ] 6.2 Define the Threes deck shuffling from the creation seed; one deck per game, and the deck and cursor serialize with the game.
- [ ] 6.3 Restrict post-swipe Threes candidates to empty cells on the line opposite the swipe direction, in the lines the swipe changed, via the slot's `OppositeLine` rule narrowing `spawn_space()`. An opening spawn has no trace and admits every empty cell.
- [ ] 6.4 Implement Threes rarity scoring as a free function over the spawn config: `0` for tiles below 3, `3^(k+1)` for `3·2^k`. Nothing stores the score.
- [ ] 6.5 Ensure Threes composes with any mode; exports/imports preserve deck order and cursor.
- [ ] 6.6 Tests: every merge case, deck order survives export/import, line restriction, rarity totals, and the Classic/Threes cross combinations under Single and a multiplayer mode.

## 7. `SpawnPolicy`, fairness ladder, spawn count

- [ ] 7.1 Define `SpawnPolicy`, `Shortfall`, and `Divergence`.
- [ ] 7.2 Implement the fairness ladder over **fillable** slots only (intersection → cluster → independent), starting from each board's `spawn_space()` narrowed by its slot's `SpawnRule`.
- [ ] 7.3 Implement the no-skip ledger: a fillable slot always receives a placement; an unfillable slot is excluded and rejoins when fillable.
- [ ] 7.4 Implement Classic count rules: fixed, and `ceil(ln(empties))`, clamped to the slot's empties and never below one for a fillable slot. A Threes spawn always places one card.
- [ ] 7.5 Tests: the ladder partitions the scope, no fillable slot is skipped, and counts are monotonic in empties.

## 8. Survival Race

- [ ] 8.1 Implement `Race`: N slots, one swipe seat per player on their own slot, one shared placement seat spanning every slot.
- [ ] 8.2 Default the spawn obligation to `EndOfRound`; enforce the round gate and let terminated slots leave both the spawn scope and the gate.
- [ ] 8.3 Implement the per-slot same-seed bot alternate; record divergence rather than absorbing it.
- [ ] 8.4 Tests: N = 1 matches `Single`, identical placement across slots under the shared seat, and divergence is marked under the alternate.

## 9. Crossfire

- [ ] 9.1 Implement `Crossfire`: N slots, one swipe seat per player, one placement seat per player targeting a single opponent.
- [ ] 9.2 Implement the target strategy with rotation as the default; leave first-come-first-served as a documented alternate.
- [ ] 9.3 Default the counterattack to `Immediate`; open the match with every player's placement seat pending, resolved in seat order against the rotation's first target.
- [ ] 9.4 Tests: rotation covers every other slot once per cycle, terminated slots are skipped, the mode requires N ≥ 2, and Threes spawning reads the target board's last swipe.

## 10. WASM bridge and frontend

- [ ] 10.1 Expose `handle(request) -> response` as the single bridge entry point; drop the per-operation gameplay exports (`create_game`, `make_move`, `apply_spawn`, `get_state`).
- [ ] 10.2 `Act` applies the swipe (or spawn) and then drives every automated obligation that becomes due; leave human-held obligations pending in the `TurnReport`.
- [ ] 10.3 Validate a human `Place` against the admitted spawn space; reject positions outside it, reject spawns on a full slot, and do not advance the deck on rejection.
- [ ] 10.4 `CreateGame` takes the single `GameConfig` shape with `mode` and `spawn` defaults for single-player Classic.
- [ ] 10.5 Frontend: render the pending seat explicitly and derive the shown board from the pending seat's slot (no `active_board`); drive input from `Candidates`; key the edge legend/inspector on `Swipe`.
- [ ] 10.6 Tests: bridge contract for valid/invalid swipes and spawns, pending-state rendering, a Threes game created through the bridge, and a derived score in the returned state.

## 11. Port the consumers

- [ ] 11.1 Port `crates/tui`'s game loop from the fused `Engine::make_move` to `Engine::handle` (`Act`, `Candidates`, `GetGame`).
- [ ] 11.2 Update `crates/merge-cli` to carry config, deck, agents, obligations, credit, and last swipe through merge/rebuild.
- [ ] 11.3 Verify no per-game state is dropped from merged exports.

## 12. Verification

- [ ] 12.1 `cargo test --workspace` passes.
- [ ] 12.2 `pnpm test` passes for the frontend tests touched by the bridge change.
- [ ] 12.3 Export → import → continue produces the same next state for a 2048 game, a Threes game, a Race, and a Crossfire.
- [ ] 12.4 `openspec validate "trait-based-game-modes" --no-interactive --strict` passes.
