/**
 * Public contract of `<game-board>`.
 *
 * This module is types-only and imports nothing. It is the boundary between
 * the element and its hosts: the app adapts engine state into `BoardView`,
 * never the other way around.
 */

export type SwipeDirection = "up" | "down" | "left" | "right";

export interface CellPos {
  row: number;
  col: number;
}

/**
 * The single action currently acceptable for this board.
 *
 * An actor performs exactly one action, so the board is either waiting for a
 * swipe (with the possible directions) or a spawn placement (with the
 * acceptable cells) — never both.
 */
export type PendingAction =
  | { kind: "swipe"; options: readonly SwipeDirection[] }
  | { kind: "spawn"; options: readonly CellPos[] };

export interface TilePalette {
  bg: string;
  fg: string;
}

export interface BoardPalette {
  boardBg: string;
  text: string;
  textMuted: string;
  accent: string;
  fontFamily: string;
  tiles: Record<number, TilePalette>;
  fallback: TilePalette;
}

/**
 * Everything the element needs to render one board.
 *
 * `score` is per-board: in single-board modes it doubles as the game outcome,
 * but in multi-board modes each board carries its own score and the outcome is
 * decided elsewhere. The element never renders an outcome.
 */
export interface BoardView {
  /** Dense, row-major grid. `grid[row][col]`; `0` is empty. */
  grid: number[][];
  /** This board's score. Omit to hide the score chip. */
  score?: number;
  /** Heading for this board, e.g. "You", "Opponent", "Final position". */
  label?: string;
  /** Omit for a display-only board. */
  action?: PendingAction;
  /** Hard override: wins over `action`. */
  locked?: boolean;
  /** Set to `false` to hide the header even when label/score exist. */
  showHeader?: boolean;
}

export interface SwipeEventDetail {
  direction: SwipeDirection;
}

export interface SpawnEventDetail {
  row: number;
  col: number;
}
