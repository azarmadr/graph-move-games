import type { BoardPalette, CellPos } from "./view";

export interface BoardGeometry {
  rows: number;
  cols: number;
  padding: number;
  gap: number;
  cellSize: number;
  width: number;
  height: number;
}

export interface GeometryOptions {
  padding?: number;
  gap?: number;
}

export interface DrawBoardOptions {
  cornerRadius?: number;
  /** Cells to ring with the accent color (spawn candidates). */
  highlight?: ReadonlySet<string>;
  /** Cell to ring with a thicker accent stroke (keyboard focus). */
  focus?: CellPos | null;
}

export function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

export function computeGeometry(
  rows: number,
  cols: number,
  availableWidth: number,
  opts: GeometryOptions = {},
): BoardGeometry {
  const padding = opts.padding ?? 12;
  const gap = opts.gap ?? 8;
  const inner = Math.max(0, availableWidth - padding * 2 - gap * (cols - 1));
  const cellSize = Math.max(2, inner / cols);
  const width = padding * 2 + cols * cellSize + gap * (cols - 1);
  const height = padding * 2 + rows * cellSize + gap * (rows - 1);
  return { rows, cols, padding, gap, cellSize, width, height };
}

export function cellAtPoint(
  geom: BoardGeometry,
  x: number,
  y: number,
): CellPos | null {
  const stride = geom.cellSize + geom.gap;
  const col = Math.floor((x - geom.padding) / stride);
  const row = Math.floor((y - geom.padding) / stride);
  if (row < 0 || col < 0 || row >= geom.rows || col >= geom.cols) return null;
  const innerX = x - geom.padding - col * stride;
  const innerY = y - geom.padding - row * stride;
  if (innerX < 0 || innerY < 0) return null;
  if (innerX > geom.cellSize || innerY > geom.cellSize) return null;
  return { row, col };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

export function drawBoardBackground(
  ctx: CanvasRenderingContext2D,
  geom: BoardGeometry,
  palette: BoardPalette,
  cornerRadius = 8,
): void {
  ctx.fillStyle = palette.boardBg;
  roundRectPath(ctx, 0, 0, geom.width, geom.height, cornerRadius);
  ctx.fill();
}

export function drawBoard(
  ctx: CanvasRenderingContext2D,
  grid: number[][],
  geom: BoardGeometry,
  palette: BoardPalette,
  opts: DrawBoardOptions = {},
): void {
  const radius = opts.cornerRadius ?? 4;
  const stride = geom.cellSize + geom.gap;

  for (let row = 0; row < geom.rows; row++) {
    for (let col = 0; col < geom.cols; col++) {
      const value = grid[row]?.[col] ?? 0;
      const colors = palette.tiles[value] ?? palette.fallback;
      const x = geom.padding + col * stride;
      const y = geom.padding + row * stride;

      ctx.fillStyle = colors.bg;
      roundRectPath(ctx, x, y, geom.cellSize, geom.cellSize, radius);
      ctx.fill();

      if (value > 0) {
        const digits = String(value).length;
        const scale = digits >= 4 ? 0.28 : digits === 3 ? 0.34 : 0.4;
        const fontSize = Math.max(10, Math.min(geom.cellSize * scale, 40));
        ctx.fillStyle = colors.fg;
        ctx.font = `bold ${fontSize}px ${palette.fontFamily}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          String(value),
          x + geom.cellSize / 2,
          y + geom.cellSize / 2,
        );
      }

      const key = cellKey(row, col);
      const isFocused = opts.focus?.row === row && opts.focus?.col === col;
      const isCandidate = opts.highlight?.has(key) ?? false;

      if (isCandidate || isFocused) {
        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = isFocused ? 3 : 2;
        roundRectPath(
          ctx,
          x + 1,
          y + 1,
          geom.cellSize - 2,
          geom.cellSize - 2,
          Math.max(0, radius - 1),
        );
        ctx.stroke();
      }
    }
  }
}

/**
 * Parses `"2,4,0,2/0,8,0,0"` (rows by `/`, cells by `,`) or a JSON array.
 * Returns `null` for malformed input so callers can ignore it.
 */
export function parseGridAttribute(value: string | null): number[][] | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isGrid(parsed) ? parsed.map((row) => row.map(Number)) : null;
    } catch {
      return null;
    }
  }

  const rows = trimmed
    .split("/")
    .map((row) => row.split(",").map((cell) => Number(cell.trim())));
  return isGrid(rows) ? rows : null;
}

function isGrid(value: unknown): value is number[][] {
  if (!Array.isArray(value) || value.length === 0) return false;
  const width = Array.isArray(value[0]) ? value[0].length : 0;
  if (width === 0) return false;
  return value.every(
    (row) =>
      Array.isArray(row) &&
      row.length === width &&
      row.every((cell) => typeof cell === "number" && Number.isFinite(cell)),
  );
}
