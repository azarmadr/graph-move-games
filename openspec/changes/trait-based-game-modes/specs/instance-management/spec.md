## MODIFIED Requirements

### Requirement: create_game_with_config

The system SHALL create a new game instance from a single `GameConfig` covering board dimensions, mode, players, spawn config, placement rule, and difficulty.

#### Scenario: Starting a new game
- **WHEN** a `CreateGame` request is accepted with valid dimensions
- **THEN** a new GameId is generated via GameId::from_nonce
- **THEN** a new game instance is created whose initial slots are empty
- **THEN** the opening spawn obligation is created and resolved as the game's first action
- **THEN** the game's score is derived from the resulting boards and spawn credit rather than stored as a delta
- **THEN** termination is determined by a valid-swipe check on each slot's tiles
- **THEN** the game instance is stored in the engine's games map
- **THEN** the new game's id is returned in `Response::Created` and the frontend renders and autosaves it

#### Scenario: The mode and spawn config are part of the creation config
- **WHEN** `CreateGame` is called with a mode and a spawn config
- **THEN** the new game uses that mode's seating and spawn scope
- **THEN** its spawn config supplies values, count, and score formula
- **THEN** omitting them creates a single-player Classic game with the `AnyEmpty` placement rule

#### Scenario: The opening spawn follows the spawn config
- **WHEN** `CreateGame` is called repeatedly with the same dimensions and spawn config
- **THEN** the opening spawn's positions vary across the board's cells rather than repeating at a fixed coordinate
- **THEN** a Classic spawn draws its tile values according to the configured weights
- **THEN** a Threes spawn draws its tile value from the deck's first card

### Requirement: game state restoration

The system SHALL restore a previously saved engine state from localStorage.

#### Scenario: Restoring from a saved export
- **WHEN** connectedCallback loads saved exportData and activeGameId from localStorage
- **THEN** an `Import` request restores the engine state, then a `GetGame` request fetches the active game — table and all slots — and setStateAndRender restores the UI state
- **WHEN** the restore fails (invalid JSON or import fails)
- **THEN** the error is caught and logged, and a new game is created with the default config

### Requirement: termination detection

The system SHALL accurately detect when a slot is terminated (no valid swipe remains) and when the match ends.

#### Scenario: Detecting termination
- **WHEN** a game state is created or a turn completes
- **THEN** each slot's termination is derived from its board's `valid_swipes` — the same check that drives the board trait
- **WHEN** every live slot is terminated
- **THEN** the match outcome is computed from the derived scores

#### Scenario: A terminated slot leaves the turn structure
- **WHEN** a slot has no valid swipe
- **THEN** it leaves the placement scope and the round gate
- **THEN** input for that slot's swipe seat is blocked and the UI reports the slot as terminated

### Requirement: score tracking

The system SHALL derive and display each slot's score rather than tracking a running total.

#### Scenario: A score is computed on demand
- **WHEN** a turn changes a board or the UI asks for a score
- **THEN** the score is computed from the slot's board and spawn credit by free functions over the spawn config
- **THEN** no score field is updated by the turn itself

#### Scenario: An invalid action changes nothing
- **WHEN** an action is rejected (no board change or outside the admitted set)
- **THEN** the boards and the derived scores are unchanged
- **WHEN** the score is displayed in the UI
- **THEN** it shows "SCORE: {score}" in the play area header, using the derived value

### Requirement: instance switching

The system SHALL allow switching between multiple game instances.

#### Scenario: Starting a replacement game
- **WHEN** a board size button is clicked (3×3, 4×4, 5×5)
- **THEN** a `CreateGame` request with the new dimensions replaces the current game state
- **WHEN** the graph tab is opened
- **THEN** visualizationGames are set from the `Export`/`GetGraph` response, and visualizationActiveGameId tracks the active game

## ADDED Requirements

### Requirement: Creation opens with a spawn rather than a seeded tile

The system SHALL create a game with empty boards and resolve an opening spawn as the game's first action.

No cell is pre-seeded, and no starting tile is special-cased: every tile, including the first, arrives through the spawn config.

#### Scenario: Boards start empty
- **WHEN** a game is created
- **THEN** every board slot starts with no tiles
- **THEN** the first board node in the graph is the empty board

#### Scenario: The opening spawn is an ordinary spawn
- **WHEN** the opening spawn resolves
- **THEN** it uses the same spawn config, count, and placement rules as a later spawn
- **THEN** the board after the opening spawn is recorded as a Spawn transition from the empty board

#### Scenario: The opening spawn has no swipe trace
- **WHEN** the opening spawn resolves before any swipe
- **THEN** its placement is not constrained by a previous swipe

### Requirement: A creation payload is one config with explicit enum variants

The system SHALL accept creation input as a single `GameConfig` whose mode and spawn config are serialized enum variants and whose `placement` names a `SpawnRule`, so a mode, a spawn config, and a placement rule are chosen independently within one payload.

#### Scenario: A Classic single-player payload
- **WHEN** a payload names `"mode": "Single"`, `"spawn": {"Classic": {"weights": {...}, "count": {"Fixed": 1}}}`, and `"placement": "AnyEmpty"`
- **THEN** the engine builds a single-player game with weighted Classic spawning

#### Scenario: A Threes single-player payload
- **WHEN** a payload names `"mode": "Single"`, `"spawn": {"Threes": {"seed": 42}}`, and `"placement": "OppositeLine"`
- **THEN** the engine builds a single-player game with a shuffled Threes deck
- **THEN** every slot's rule is `OppositeLine`, copied from the payload

#### Scenario: A multiplayer payload
- **WHEN** a payload names `"mode": {"Race": {"shared_spawner": true}}` with players = 3
- **THEN** the engine builds a three-slot game with one shared placement seat
