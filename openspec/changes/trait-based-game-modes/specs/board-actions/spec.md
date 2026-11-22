## Purpose

Defines the per-board contract: a board is a grid of tiles that carry their
own kind, and the board-level actions of swiping and placing. A board reports
what exists, never what is due. It holds no rule value, no game mode, no
seat, no score, and no random source.

## ADDED Requirements

### Requirement: A board is content and geometry only

The system SHALL represent a board as `grid::Grid<Option<Tile>>` where `Tile`
is `Classic(u32) | Threes(u32)`, with no embedded merge rule, no game mode,
no spawn policy, no score, and no random source.

The tile kind SHALL decide merge behaviour; no threshold or rule value is
supplied by the caller. The board SHALL remain a single concrete value that
the graph can store, compare, hash, and serialize.

#### Scenario: The board carries no rule
- **WHEN** a board is inspected
- **THEN** it contains only its dimensions and occupied cells, each cell's tile carrying its kind
- **THEN** it contains no rule, threshold, deck, spawn configuration, score, or mode

#### Scenario: The kind travels with the content
- **WHEN** the same cell values carrying different tile kinds are compared
- **THEN** they are different board contents with different graph addresses
- **THEN** no call site passes a kind or threshold into a board operation

### Requirement: Geometry is a separate contract

The system SHALL provide a `Geometry` trait that owns positions, dimensions,
line iteration, emptiness, and sliding, and SHALL NOT make the board generic
over the storage implementation.

The external `grid` crate supplies the storage; the concrete `Board`
implements `Geometry` over it. There is no in-repo dense grid type.

The geometry trait SHALL consult no merge rule, score, deck, or mode.

#### Scenario: A geometry operation is rule-agnostic
- **WHEN** a geometry operation is invoked
- **THEN** it performs only a positional or structural operation
- **THEN** it consults no tile kind, score table, deck, or mode

#### Scenario: The board uses the external grid storage
- **WHEN** a board is created
- **THEN** it holds `grid::Grid<Option<Tile>>` from the external `grid` crate
- **THEN** the board type is not parameterized by a grid type

#### Scenario: Sliding preserves reading order
- **WHEN** geometry slides tiles toward the right or downward
- **THEN** a pair offered to the merge operation is ordered left-before-right or upper-before-lower
- **THEN** the direction decides where a result lands, not the operand order

### Requirement: The tile kind decides whether two tiles merge

The system SHALL merge two tiles according to their carried kind:

- `Classic`: equal tiles merge;
- `Threes`: below 3, different tiles merge only when their sum is at most 3; at or above 3, equal tiles merge.

#### Scenario: Classic merging
- **WHEN** two Classic 2 tiles meet
- **THEN** they merge into 4
- **THEN** a Classic 1 and any other tile do not merge

#### Scenario: Threes low pairs
- **WHEN** a Threes 1 and a Threes 2 meet
- **THEN** they merge into 3
- **THEN** two Threes 1 tiles do not merge
- **THEN** two Threes 2 tiles do not merge

#### Scenario: Threes equal tiles at or above three merge
- **WHEN** two Threes 3 tiles meet
- **THEN** they merge into 6
- **THEN** two Threes 6 tiles merge into 12

#### Scenario: A tile produced by a merge does not merge again in the same swipe
- **WHEN** a swipe produces a merged tile and an equal tile is adjacent to it
- **THEN** the produced tile does not merge again during that swipe

### Requirement: Board reports exactly the available swipes

The system SHALL report, for a given board, exactly the swipe directions
that would change the board, and no others.

A swipe direction is available if and only if applying it produces a board
with different content.

#### Scenario: Reported swipes are exactly the effective ones
- **WHEN** a board's available swipes are queried
- **THEN** every reported direction produces a different board when applied
- **THEN** every direction that would produce a different board is reported

#### Scenario: A board that can only slide rightward reports Right
- **WHEN** a board's only legal change is a tile sliding toward a higher column index
- **THEN** Right is among the reported swipes
- **THEN** no direction other than Right is reported for that board

#### Scenario: A board that can only slide downward reports Down
- **WHEN** a board's only legal change is a tile sliding toward a higher row index
- **THEN** Down is among the reported swipes
- **THEN** no direction other than Down is reported for that board

#### Scenario: Reported swipes are free of duplicates
- **WHEN** a board's available swipes are queried
- **THEN** each direction appears at most once in the result

### Requirement: Board reports its spawn space

The system SHALL report, for a board, every empty position where a tile could
be placed, in a stable order.

Tile values are not the board's business: the spawn config supplies them.
The reported set is the full empty set; a slot's `SpawnRule` narrows it when
the game config's placement rule is `OppositeLine`.

#### Scenario: Spawn positions are empty cells
- **WHEN** a board's spawn space is queried
- **THEN** every reported position is currently empty
- **THEN** every currently empty position is reported

#### Scenario: Spawn space ordering is stable
- **WHEN** a board's spawn space is queried twice without the board changing
- **THEN** both queries return the same positions in the same order

#### Scenario: A full board reports no spawn positions
- **WHEN** a board has no empty positions
- **THEN** the reported spawn space contains no positions

### Requirement: Action application is pure and random-free

The system SHALL apply an action to a board as a pure function of the board
and the action, drawing no randomness from any source.

Randomness required to choose an action is supplied by the caller, never held
by the board.

#### Scenario: Identical inputs produce identical results
- **WHEN** the same action is applied to two boards with identical content
- **THEN** both produce boards with identical content

#### Scenario: Applying a swipe does not place a tile
- **WHEN** a swipe action is applied to a board
- **THEN** the resulting board reflects only sliding and merging
- **THEN** no tile is added to the resulting board

#### Scenario: Applying a placement places exactly the given cells
- **WHEN** a placement action carrying a set of cells is applied to a board
- **THEN** exactly those cells are set on the resulting board to the given tiles
- **THEN** no other cell changes

#### Scenario: A swipe that changes nothing is rejected
- **WHEN** a swipe direction would not move or merge any tile
- **THEN** applying it reports an invalid action
- **THEN** the board is unchanged

### Requirement: Termination is equivalent to having no available swipe

The system SHALL report a board as terminated if and only if it reports no
available swipes.

#### Scenario: A terminated board reports no swipes
- **WHEN** a board has no available swipes
- **THEN** the board is reported as terminated
- **THEN** the board's available swipe set is empty

#### Scenario: An un-terminated board reports at least one swipe
- **WHEN** a board is not reported as terminated
- **THEN** its available swipe set is non-empty

### Requirement: A terminated board has no spawn space

The system SHALL report no spawn positions for a terminated board.

A board with at least one tile and at least one empty position always admits a
slide, so termination implies the board is full. The converse does not hold: a
full board may still admit a merge.

#### Scenario: Termination implies no empty positions
- **WHEN** a board is reported as terminated
- **THEN** its spawn space contains no positions

#### Scenario: A full board with a merge is not terminated
- **WHEN** a board has no empty positions but two adjacent equal tiles
- **THEN** the board is not reported as terminated
- **THEN** its available swipes is non-empty

#### Scenario: A board with an empty position and a tile is never terminated
- **WHEN** a board has at least one tile and at least one empty position
- **THEN** the board is not reported as terminated

### Requirement: The board reports no score

The system SHALL NOT compute, store, or report a score on a board or as part of
an action application.

Score SHALL be derived by free functions over the spawn config from the
resulting board and the spawn record, so that the board remains a pure content
value.

#### Scenario: Applying an action reports only the resulting board
- **WHEN** a swipe or placement is applied
- **THEN** the result contains the resulting board and no score delta
- **THEN** the caller obtains the score from the spawn config's formula when it needs one

#### Scenario: One board supports two score formulas
- **WHEN** the same board content is scored by the Classic and Threes formulas
- **THEN** the board is not modified or annotated by either formula
- **THEN** each formula returns its own value
