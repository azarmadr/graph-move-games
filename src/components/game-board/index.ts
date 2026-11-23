/**
 * Public entry for the portable `<game-board>` element.
 *
 * Importing this module registers the element as a side effect.
 */
export type * from "./view";
export { GameBoardElement } from "./game-board";
export {
  DARK_PALETTE,
  DEFAULT_FALLBACK_TILE_COLOR,
  DEFAULT_TILE_COLORS,
  LIGHT_PALETTE,
  resolvePalette,
} from "./palette";
