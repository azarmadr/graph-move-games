/**
 * App-facing theme aliases.
 *
 * The palette defaults now live with the portable `<game-board>` element so it
 * can render standalone; this module keeps the app's existing import names.
 */
export {
  DEFAULT_TILE_COLORS as TILE_COLORS,
  DEFAULT_FALLBACK_TILE_COLOR as FALLBACK_TILE_COLOR,
} from "../components/game-board/palette";

export const COLORS = {
  selected: "#4cc9f0",
  current: "#f72585",
  boardBg: "#bbada0",
  boardOuter: "#8f7a66",
} as const;
