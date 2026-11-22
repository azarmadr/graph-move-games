## MODIFIED Requirements

### Requirement: create_game_with_config

The system SHALL create a new game instance from a single `GameConfig` (mode, rows, cols, players, spawn config, placement rule, difficulty) sent as a `Request::CreateGame` over the WASM bridge.

#### Scenario: Creating a game with a config
- **WHEN** `handle({CreateGame: {mode, rows, cols, players, spawn, placement, difficulty}})` is called
- **THEN** the engine creates a game of the requested mode whose boards start empty and resolves the opening spawn as its first action
- **THEN** the response is `Response::Created(gameId)` serialized as a JSON string

#### Scenario: The config defaults to single-player Classic
- **WHEN** `CreateGame` is called with default fields
- **THEN** the engine creates a single-player game with the Classic spawn config, Classic tiles, and the `AnyEmpty` placement rule

#### Scenario: Opening spawn values follow the configured weights
- **WHEN** a Classic game is created with weights over several tile values
- **THEN** the opening spawn's tile values are drawn according to those weights

#### Scenario: Creating a Threes game
- **WHEN** `CreateGame` is called with `spawn: {Threes: {seed}}`
- **THEN** the engine creates a game whose tiles carry the Threes kind and whose deck is shuffled from the seed
- **THEN** the opening card is drawn from the deck

#### Scenario: Mixing a mode and a spawn config
- **WHEN** `CreateGame` is called with mode = Single and `spawn: {Threes: {seed}}`
- **THEN** the engine creates a single-player game with Threes tiles and Threes spawning

### Requirement: make_move

The system SHALL apply an action on behalf of a seat through `Request::Act` and drive every obligation that becomes due and can be resolved without external input.

#### Scenario: A valid swipe
- **WHEN** `Act { game, seat, action: {Swipe: direction} }` is called with a direction that changes the board
- **THEN** the engine applies the swipe — merge derived from the tile kinds, no threshold argument — records the resulting board node and Swipe edge in the DAG, and updates the slot's last swipe trace
- **THEN** the engine resolves every obligation that is now due and held by an automated agent — placements included — until a human obligation is pending
- **THEN** the response is `Response::Turn { game, turn }` as a JSON string

#### Scenario: A valid spawn placement
- **WHEN** `Act { game, seat, action: {Place: cells} }` is called with positions the target slot's `SpawnRule` admits for the pending seat
- **THEN** the engine sets exactly those cells, records the resulting board nodes and Spawn edges in the DAG, and updates the slot's spawn credit
- **THEN** the response is `Response::Turn { game, turn }`

#### Scenario: The returned score is derived
- **WHEN** a turn changes a board
- **THEN** the score is computed from the board and its spawn credit by free functions over the spawn config
- **THEN** no score delta is stored on the board or the slot

#### Scenario: A human-held obligation is left pending
- **WHEN** the next due obligation is held by a human seat
- **THEN** the turn report reports that seat as pending
- **THEN** no placement is made on that seat's behalf

#### Scenario: An invalid swipe
- **WHEN** `Act` is called with a swipe that would not change the board
- **THEN** no node and no edge are created
- **THEN** the game's boards, pending seats, and termination state are unchanged

#### Scenario: A placement outside the admitted set is rejected
- **WHEN** `Act` is called with a position outside the target slot's admitted spawn space
- **THEN** the call is rejected, no node and no edge are created
- **THEN** a Threes deck cursor does not advance

#### Scenario: A spawn on a full slot is rejected
- **WHEN** `Act` is called to place on a slot with no empty positions
- **THEN** the call is rejected
- **THEN** no node and no edge are created

### Requirement: get_graph

The system SHALL return the full canonical graph as `GraphData` (nodes: `BoardId` → `Board`, edges: `EdgeId` → `GraphEdge`) in response to `Request::GetGraph`.

#### Scenario: Requesting the graph
- **WHEN** `handle({GetGraph})` is called
- **THEN** the engine returns `Response::Graph` carrying all boards and edges as a JSON string

### Requirement: export_graph

The system SHALL export the entire engine state — graph, games, and every piece of live game state — in response to `Request::Export`, for persistence or import.

#### Scenario: Exporting engine state
- **WHEN** `handle({Export})` is called
- **THEN** the engine returns `Response::Export` with its version, graph, games, and next_game_nonce as a JSON string
- **THEN** each game carries its config, deck cursor, spawn credit, agent state, obligations, and last swipe trace
- **THEN** each graph node carries the board itself — no rule or threshold field

### Requirement: import_graph

The system SHALL replace the current engine state with imported engine data in response to `Request::Import`, rejecting payloads written by an incompatible engine version.

#### Scenario: Importing a compatible payload
- **WHEN** `handle({Import: data})` is called with a valid engine JSON string carrying a supported version
- **THEN** the engine deserializes the JSON, replaces the graph and games, and returns `Response::Imported` with success=true and the number of games imported
- **THEN** graph addressing is recomputed from each board's content, tile kind included

#### Scenario: Importing an incompatible payload
- **WHEN** `Import` is called with a JSON string carrying an unsupported engine version
- **THEN** the engine rejects the import before deserializing the graph
- **THEN** the existing engine state is left unchanged

#### Scenario: Importing a malformed payload
- **WHEN** `Import` is called with a string that does not deserialize as engine state
- **THEN** the engine rejects the import
- **THEN** the existing engine state is left unchanged

## ADDED Requirements

### Requirement: command surface

The system SHALL expose a single entry point `handle(request)` that accepts serializable `Request` values and returns `Response` values, and SHALL NOT expose per-operation gameplay functions (`create_game`, `make_move`, `apply_spawn`, `get_state`) alongside it.

#### Scenario: Every operation is a request
- **WHEN** the bridge is called for creation, action, candidates, state, graph, export, or import
- **THEN** the call is expressed as one of `CreateGame`, `Act`, `Candidates`, `GetGame`, `GetGraph`, `Export`, `Import`
- **THEN** the response is the matching `Response` variant, serialized as a JSON string

#### Scenario: There is no GameState
- **WHEN** `handle({GetGame: gameId})` is called
- **THEN** the response carries the serialized `Game` — config, table with every slot and board, mode, and history
- **THEN** the payload contains no `active_board` and no single-board assumption

### Requirement: candidates

The system SHALL report the choices a pending seat may make next, in response to `Request::Candidates { game, seat }`.

#### Scenario: Querying candidates for a swipe seat
- **WHEN** `Candidates` is called for a seat that owes a swipe
- **THEN** the reported choices are the valid swipe directions of the board in that seat's scope, derived from the tiles

#### Scenario: Querying candidates for a placement seat
- **WHEN** `Candidates` is called for a seat that owes a placement
- **THEN** the reported positions are the target slot's `spawn_space()` narrowed by its `SpawnRule`
- **THEN** an `OppositeLine` rule admits only empty cells on the line opposite the last swipe; an `AnyEmpty` rule admits every empty cell

#### Scenario: A seat with no pending obligation reports no candidates
- **WHEN** `Candidates` is called for a seat with no unresolved obligation
- **THEN** the reported choice set is empty
