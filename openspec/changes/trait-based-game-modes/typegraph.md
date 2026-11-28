# Type graph

The type graph for the trait-based game modes, split by the real module tree
so each Mermaid block stays small and renders reliably.

This file is the source of truth for the types. `design.md` keeps behaviour,
formulas, and rationale, and links back here instead of restating the model.

Each class diagram shows only the types owned by that group. Cross-group
references are listed under the heading as **Depends on**. The module map is
the only diagram that draws module-level dependencies.

## Contents

- [Module map](#module-map)
- [grid](#grid)
- [board](#board)
  - [Board and Geometry](#board-and-geometry)
  - [Rules and State](#rules-and-state)
  - [move_logic](#move_logic)
- [graph](#graph)
  - [State graph](#state-graph)
  - [ids](#ids)
  - [hash](#hash)
- [engine](#engine)
  - [Spawn config](#spawn-config)
  - [Config and Mode](#config-and-mode)
  - [Session and Table](#session-and-table)
  - [Engine API](#engine-api)
  - [Agent](#agent)

## Module map

Arrows point from a module to what it depends on. The nested boxes are the type
groups detailed below.

```mermaid
flowchart TB
    subgraph core["game-core (crates/core)"]
        m_grid["grid<br/>Pos"]

        subgraph m_board["board"]
            direction LR
            bg["Board and Geometry<br/>Direction · Tile · Cell · CellPlacement<br/>Geometry · Board"]
            rs["Rules and State<br/>MoveRule · MergeRule · SpawnRule · BoardRules<br/>SpawnState · BoardState · Action · ActionError<br/>Transition · TurnReport · BoardGame"]
            ml["move_logic<br/>line scan · slide · merge"]
        end

        subgraph m_graph["graph"]
            direction LR
            sg["State graph<br/>Edge · GraphEdge · GraphStore"]
            ids["ids<br/>BoardId · EdgeId · GameId"]
            hash["hash<br/>Fnv1a"]
        end

        subgraph m_engine["engine"]
            direction LR
            sc["Spawn config<br/>SpawnConfig"]
            cm["Config and Mode<br/>TargetStrategy · ModeConfig<br/>ModeState · GameConfig"]
            st["Session and Table<br/>SeatId · SlotId · Seat · Obligation<br/>Table · Candidates · Outcome · Game"]
            api["Engine API<br/>Request · Response · ImportResult · Engine"]
            ag["Agent<br/>Difficulty · AgentConfig · Agent<br/>AgentStore · RngState"]
        end
    end

    m_board --> m_grid
    m_graph --> m_board
    m_engine --> m_board
    m_engine --> m_graph

    wasm["wasm"] --> m_engine
    tui["tui"] --> m_engine
    cli["merge-cli"] --> m_engine
```

## grid

`grid` owns `Pos`, the two-field coordinate type used by every board
signature. It has no relationships to draw, so there is no class diagram for
this module.

## board

The `board` module owns the board content and the board-level rules. Its
`move_logic` submodule is part of the board implementation: it holds the line
scan, slide, and merge functions, not a private helper type.

### Board and Geometry

Depends on `grid::Pos`, which is outside this diagram.

```mermaid
classDiagram
    direction TB

    class Direction {
        <<enum>>
        Up
        Down
        Left
        Right
    }

    class Tile {
        <<enum>>
        Classic(u32)
        Threes(u32)
    }

    class Cell {
        <<enum>>
        Empty
        Occupied(Tile)
        Blocked
    }

    class CellPlacement {
        +pos Pos
        +tile Tile
    }

    class Geometry {
        <<trait>>
        +rows() usize
        +cols() usize
        +axes() Vec~Direction~
        +get(pos: Pos) Cell
        +set(pos: Pos, cell: Cell)
        +positions() Iterator~Pos~
        +empties() Vec~Pos~
        +line(dir: Direction, index: usize) Vec~Vec~Pos~~
        +is_empty() bool
        +is_full() bool
    }

    class Board {
        +grid Grid
    }

    Board ..|> Geometry
    Board "1" *-- "0..*" Cell : grid
    Cell "0..1" *-- "0..1" Tile
    CellPlacement --> Tile
    CellPlacement --> Direction : uses
```

### Rules and State

Depends on Board and Geometry for `Board`, `Direction`, `CellPlacement`, and
`Pos`.

`BoardState` is the only type that implements `BoardGame`; a bare `Board`
does not carry enough information. Each `BoardState` owns exactly one
`SpawnState`, so spawn bookkeeping is per slot.

`SpawnState::Classic { spawned }` counts tiles produced for score
calculation. `SpawnState::Threes { deck }` holds the remaining count per tile
value; counts are decremented as tiles are drawn and reach `0`. Each variant
carries only the bookkeeping it uses, so there is no ignored field.

```mermaid
classDiagram
    direction TB

    class MoveRule {
        <<enum>>
        Slide
        Walk
    }

    class MergeRule {
        <<enum>>
        Equal
        Threes
    }

    class SpawnRule {
        <<enum>>
        AnyEmpty
        OppositeLine(Option~Direction~)
    }

    class BoardRules {
        +movement MoveRule
        +merge MergeRule
        +spawn SpawnRule
    }

    class SpawnState {
        <<enum>>
        Classic(spawned: Map~u32, u32~)
        Threes(deck: Map~u32, u32~)
    }

    class BoardState {
        +board Board
        +rules BoardRules
        +spawn SpawnState
    }

    class Action {
        <<enum>>
        Swipe(Direction)
        Place(Vec~CellPlacement~)
    }

    class ActionError {
        <<enum>>
        InvalidSwipe
        InvalidPlacement
    }

    class Transition {
        <<enum>>
        Moved(from, to)
        Merged(sources, target, result)
        Spawned(pos, tile)
        Cleared(pos)
    }

    class TurnReport {
        +transitions Vec~Transition~
        +score_delta u64
    }

    class BoardGame {
        <<trait>>
        +valid_swipes() Vec~Direction~
        +spawn_space() Vec~Pos~
        +apply(action: Action) Result~BoardState, ActionError~
        +is_terminal() bool
    }

    BoardRules --> MoveRule
    BoardRules --> MergeRule
    BoardRules --> SpawnRule
    BoardState ..|> BoardGame
    BoardState "1" *-- "1" BoardRules
    BoardState "1" *-- "1" SpawnState
    BoardGame ..> Action
    BoardGame ..> ActionError
    BoardGame ..> TurnReport
    TurnReport "1" *-- "0..*" Transition
```

### move_logic

Part of the board implementation. It owns the line scan, slide, and merge
functions, and declares no types, so there is no class diagram.

## graph

The `graph` module owns the content-addressed board graph and its identifiers.
`ids` and `hash` are nested modules.

### State graph

Depends on Board and Geometry for `Board`, `Cell`, `Direction`, and
`CellPlacement`, and on `graph::ids` for `BoardId` and `EdgeId`.

`GraphStore` owns its node and edge maps directly. There is no intermediate
`GraphData` wrapper.

```mermaid
classDiagram
    direction TB

    class Edge {
        <<enum>>
        Swipe(Direction)
        Spawn(Vec~CellPlacement~)
    }

    class GraphEdge~E~ {
        +from BoardId
        +to BoardId
        +kind E
    }

    class GraphStore~N, E~ {
        +nodes HashMap~BoardId, N~
        +edges HashMap~EdgeId, GraphEdge~E~~
    }

    GraphStore "1" *-- "0..*" GraphEdge
    GraphEdge --> Edge : kind
```

### ids

Depends on Board and Geometry for `Board`: `BoardId::from_board` hashes it.
`EdgeId` hashes the two board ids plus the edge payload; `GameId` is a nonce.

```mermaid
classDiagram
    direction TB

    class BoardId {
        <<content-addressed>>
        +value u64
    }

    class EdgeId {
        <<content-addressed>>
        +value u64
    }

    class GameId {
        +value u64
    }
```

### hash

`Fnv1a` and `hash_u64` are internal to `graph`, so there is no class diagram.

## engine

The `engine` module owns spawning configuration, the session table, the
public command surface, and the agent loop.

### Spawn config

No cross-group references.

`SpawnConfig` is type-level configuration only. `draw_count` defaults to `4`
for Threes and is the number of tiles drawn per placement; Classic draws one
tile according to `probabilities`. Runtime bookkeeping lives in
`SpawnState`, not here.

```mermaid
classDiagram
    direction TB

    class SpawnConfig {
        <<enum>>
        Classic(probabilities: Map~u32, f32~)
        Threes(draw_count: u32)
    }
```

### Config and Mode

Depends on Rules and State for `BoardRules` and `SpawnRule`, and on Spawn
config for `SpawnConfig`. `GameConfig` carries no difficulty and no spawner;
difficulty belongs to the agent module.

```mermaid
classDiagram
    direction TB

    class TargetStrategy {
        <<enum>>
        Rotation
        FirstCome
    }

    class ModeConfig {
        <<enum>>
        Single
        Race
        Crossfire(strategy: TargetStrategy)
    }

    class ModeState {
        <<enum>>
        Single
        Race
        Crossfire(targets: Map~SeatId, SlotId~)
    }

    class GameConfig {
        +mode ModeConfig
        +rows u8
        +cols u8
        +players u8
        +rules BoardRules
        +spawn SpawnConfig
    }

    GameConfig --> ModeConfig
    GameConfig --> TargetStrategy : Crossfire
```

### Session and Table

Depends on Board and Geometry for `Board`; Rules and State for `BoardState`,
`Action`, and `TurnReport`; Config and Mode for `GameConfig`, `ModeConfig`,
and `ModeState`; Spawn config for `SpawnConfig`; and `graph::ids` for
`GameId`.

`Table` stores `boards: Map<SlotId, BoardState>` directly. There is no
`BoardSlot` wrapper and no stored score: `Game::score(slot)` is computed from
that slot's `BoardState` and its `SpawnState`.

`Obligation` is one enum, `Swipe | Place`; `Place` carries no target. The
table keys obligations by `(SeatId, SlotId)`, so the slot is part of the key
rather than a field on the value.

`Table` and `Seat` contain no agent fields. Agents use the same public
`Request` / `Response` surface as a human player.

```mermaid
classDiagram
    direction TB

    class SeatId {
        +value u32
    }

    class SlotId {
        +value u32
    }

    class Seat {
        +id SeatId
        +slot SlotId
    }

    class Obligation {
        <<enum>>
        Swipe
        Place
    }

    class Table {
        +boards Map~SlotId, BoardState~
        +seats Vec~Seat~
        +obligations Map~(SeatId, SlotId), Obligation~
        +round u32
        +acted Vec~SeatId~
    }

    class Candidates {
        +positions Vec~Pos~
    }

    class Outcome {
        <<enum>>
        InProgress
        Finished
    }

    class Game {
        +id GameId
        +config GameConfig
        +history Vec~TurnReport~
        -table Table
        -mode ModeState
        +act(seat: SeatId, action: Action) TurnReport
        +seats() Vec~Seat~
        +obligations() Map~(SeatId, SlotId), Obligation~
        +candidates(seat: SeatId, chosen: Option~Pos~) Candidates
        +board(slot: SlotId) BoardState
        +pending() Vec~(SeatId, SlotId)~
        +score(slot: SlotId) u64
        +outcome() Outcome
    }

    Game "1" *-- "1" Table
    Game ..> Candidates : computes
    Game ..> Outcome : evaluates
    Table "1" *-- "1..*" Seat
    Table "1" *-- "0..*" Obligation
    Seat --> SeatId
    Seat --> SlotId
```

### Engine API

Depends on `graph` for `GraphStore` and `Edge`; `graph::ids` for `GameId`;
Session and Table for `Game`, `SeatId`, and `Candidates`; Config and Mode for
`GameConfig`; Rules and State for `Action` and `TurnReport`; and Agent for
`AgentConfig` and `AgentStore`.

`Engine::handle` drives agent seats after a human action: it reads the pending
obligations, asks the agent module for an action, and applies it through the
same `Act` path. `Game::act` remains a single action.

```mermaid
classDiagram
    direction TB

    class Request {
        <<enum>>
        CreateGame(GameConfig, AgentConfig)
        Act(GameId, SeatId, Action)
        Candidates(GameId, SeatId)
        GetGame(GameId)
        GetGraph
        Export
        Import(JSON)
    }

    class Response {
        <<enum>>
        Created(GameId)
        Turn(GameId, TurnReport)
        Candidates(Candidates)
        Game(JSON)
        Graph(GraphStore~Board, Edge~)
        Export(JSON)
        Imported(ImportResult)
    }

    class ImportResult {
        +success bool
        +games u32
    }

    class Engine {
        +version u32
        -graph GraphStore~Board, Edge~
        -games HashMap~GameId, Game~
        -agents AgentStore
        -next_game_nonce u64
        +handle(req: Request) Response
    }

    Engine ..> Request : receives
    Engine ..> Response : returns
    Engine ..> ImportResult : builds
```

### Agent

Depends on `graph::ids` for `GameId`, Session and Table for `SeatId`, and
Rules and State for `Action`.

Agents are their own module and have the same exposure as a player: they read
candidates and obligations and send `Act`. They have no privileged access to
`Table`, and there are no agent fields on `Table`, `Seat`, `ModeConfig`, or
`ModeState`.

```mermaid
classDiagram
    direction TB

    class Difficulty {
        <<enum>>
        Easy
        Normal
        Hard
    }

    class AgentConfig {
        +seats Set~SeatId~
        +difficulty Difficulty
    }

    class RngState {
        +state u64
    }

    class Agent {
        +difficulty Difficulty
        +rng RngState
    }

    class AgentStore {
        +agents Map~(GameId, SeatId), Agent~
    }

    AgentConfig --> Difficulty
    Agent --> Difficulty
    Agent "1" *-- "1" RngState
    AgentStore "1" *-- "0..*" Agent
```
