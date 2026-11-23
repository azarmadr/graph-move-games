import type { BoardPalette, TilePalette } from "./view";

export const DEFAULT_TILE_COLORS: Record<number, TilePalette> = {
  0: { bg: "#cdc1b4", fg: "#cdc1b4" },
  2: { bg: "#eee4da", fg: "#776e65" },
  4: { bg: "#ede0c8", fg: "#776e65" },
  8: { bg: "#f2b179", fg: "#f9f6f2" },
  16: { bg: "#f59563", fg: "#f9f6f2" },
  32: { bg: "#f67c5f", fg: "#f9f6f2" },
  64: { bg: "#f65e3b", fg: "#f9f6f2" },
  128: { bg: "#edcf72", fg: "#f9f6f2" },
  256: { bg: "#edcc61", fg: "#f9f6f2" },
  512: { bg: "#edc850", fg: "#f9f6f2" },
  1024: { bg: "#edc53f", fg: "#f9f6f2" },
  2048: { bg: "#edc22e", fg: "#f9f6f2" },
};

export const DEFAULT_FALLBACK_TILE_COLOR: TilePalette = {
  bg: "#3c3a32",
  fg: "#f9f6f2",
};

export const LIGHT_PALETTE: BoardPalette = {
  boardBg: "#bbada0",
  text: "#776e65",
  textMuted: "#9b8f82",
  accent: "#4cc9f0",
  fontFamily: '"Clear Sans", "Helvetica Neue", Arial, sans-serif',
  tiles: DEFAULT_TILE_COLORS,
  fallback: DEFAULT_FALLBACK_TILE_COLOR,
};

export const DARK_PALETTE: BoardPalette = {
  ...LIGHT_PALETTE,
  boardBg: "#2a2a45",
  text: "#e8e6f0",
  textMuted: "#9b8f82",
  tiles: {
    ...DEFAULT_TILE_COLORS,
    0: { bg: "#3a3a55", fg: "#3a3a55" },
  },
};

/** Resolves the default palette for the current color scheme plus overrides. */
export function resolvePalette(
  overrides: Partial<BoardPalette> = {},
): BoardPalette {
  const prefersDark =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-color-scheme: dark)").matches;
  return { ...(prefersDark ? DARK_PALETTE : LIGHT_PALETTE), ...overrides };
}
