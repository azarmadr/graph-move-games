## Purpose

Defines the Threes tile kind and the Threes spawn config, and how they
compose with every game mode. Threes is not a board type, a rule value, or a
separate mode: it is the board whose tiles carry the Threes kind, the
seeded-deck Threes spawn config, and the rarity score formula.

## ADDED Requirements

### Requirement: Threes merging is decided by the tile kind

The system SHALL play Threes on tiles carrying the Threes kind, whose merge
rule is: a 1 with a 2 into a 3, and two equal tiles of value 3 or greater
into their sum. It SHALL NOT merge 1 with 1, 2 with 2, or a tile produced by
a merge in that same swipe.

#### Scenario: A one and a two become a three
- **WHEN** a swipe brings a Threes 1 and a Threes 2 together
- **THEN** the resulting tile is 3, still carrying the Threes kind

#### Scenario: Equal threes become a six
- **WHEN** a swipe brings two Threes 3 tiles together
- **THEN** the resulting tile is 6

#### Scenario: Equal sixes become a twelve
- **WHEN** a swipe brings two Threes 6 tiles together
- **THEN** the resulting tile is 12

#### Scenario: Ones do not merge with ones
- **WHEN** a swipe brings two Threes 1 tiles together
- **THEN** no merge occurs and both tiles remain 1

#### Scenario: Twos do not merge with twos
- **WHEN** a swipe brings two Threes 2 tiles together
- **THEN** no merge occurs and both tiles remain 2

#### Scenario: A merged tile does not merge again
- **WHEN** a swipe produces a merged tile and another equal tile is adjacent to it
- **THEN** the produced tile does not merge again during that swipe

### Requirement: Threes values come from the deck

The system SHALL draw the next Threes tile's value from a deck of 1, 2, and
3 cards shuffled from the creation seed, and SHALL place exactly the cells the
caller supplies.

One deck SHALL exist per game. The board SHALL NOT hold or draw from the
deck. The deck and its cursor SHALL be part of the serialized game state, so
a restored save continues the same sequence.

#### Scenario: The deck supplies the value
- **WHEN** a Threes spawn draws its next card
- **THEN** the tile value is the deck's next card
- **THEN** the board receives that value in the supplied cells and draws nothing itself

#### Scenario: The deck survives export and import
- **WHEN** a Threes game is exported and imported
- **THEN** the deck's remaining cards and cursor are restored
- **THEN** the next placement continues the same sequence

#### Scenario: One card per spawn
- **WHEN** a Threes spawn count is determined
- **THEN** the count is one card

### Requirement: Threes placement enters from the opposite line

The system SHALL, after a swipe, restrict the spawn candidate set to empty
cells on the line opposite the swipe direction, in the lines the swipe
actually changed, whenever the game's placement rule is `OppositeLine` — the
rule a Threes game is created with.

The board SHALL still report every empty position. The restriction is the
target slot's `SpawnRule` (`GameConfig::placement`, copied onto the slot at
creation) narrowing `spawn_space()` with the game's swipe trace; neither the
board nor the spawn config records swipe state.

#### Scenario: Only the opposite line is offered
- **WHEN** a game with `placement: OppositeLine` swipes left and the candidate set is queried
- **THEN** every offered position lies on the right edge
- **THEN** every offered position lies in a row the swipe changed

#### Scenario: The board still reports all empties
- **WHEN** the board's spawn space is queried directly
- **THEN** it reports every empty position, including those the rule will not offer

#### Scenario: The opening card is not line-constrained
- **WHEN** a Threes game is created and its opening card is placed
- **THEN** the candidate set is every empty cell, because no swipe has happened yet

#### Scenario: A swipe that changes nothing is rejected
- **WHEN** a Threes swipe would not move or merge any tile
- **THEN** the swipe is not in the board's available swipes
- **THEN** no placement follows

### Requirement: Threes scores by tile rarity

The system SHALL report a Threes score as the sum of the rarity values of the
tiles on the board.

The rarity SHALL be zero for 1 and 2, and SHALL be `3^(k + 1)` for a tile
`3 * 2^k`: 3 → 3, 6 → 9, 12 → 27, 24 → 81.

The score SHALL be computed by a free function over the spawn config from the
board, not stored on the board and not reported as an action delta.

#### Scenario: A merge raises the rarity total
- **WHEN** two 3 tiles merge into a 6
- **THEN** a 6 contributes 9 to the score, not its face value
- **THEN** the slot's score is the rarity total of the resulting board

#### Scenario: Color tiles score nothing
- **WHEN** a board holds 1 and 2 tiles
- **THEN** those tiles contribute nothing to the rarity score

#### Scenario: The formula is pure
- **WHEN** two games reach boards with identical content
- **THEN** the Threes formula returns the same score for both
- **THEN** no history beyond the board is required

### Requirement: Threes is a spawn config, not a mode

The system SHALL select Threes as a spawn config on any game mode, and SHALL
NOT create a separate Threes game mode or a separate Threes board type.

The spawn config SHALL supply the seed for the deck and the rarity formula;
its tiles carry the Threes kind. The placement rule comes from the game
config's `placement` field. The mode SHALL supply only its seating,
obligations, and spawn scope.

#### Scenario: A Threes single-player game
- **WHEN** a single-player game is created with the Threes spawn config and `placement: OppositeLine`
- **THEN** its tiles carry the Threes kind, so merges follow the Threes rule
- **THEN** its deck is shuffled from the seed and placements follow the opposite-line rule
- **THEN** its seating and opening spawn are the single-player mode's

#### Scenario: A Threes Survival Race
- **WHEN** Survival Race is created with the Threes spawn config
- **THEN** every slot's tiles carry the Threes kind and share one deck per game
- **THEN** the race seating and fairness policy are unchanged

#### Scenario: A Classic Crossfire
- **WHEN** Crossfire is created with the Classic spawn config
- **THEN** every slot's tiles carry the Classic kind
- **THEN** the Crossfire target strategy is unchanged
