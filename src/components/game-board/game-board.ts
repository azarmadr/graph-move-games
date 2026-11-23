import type {
  BoardPalette,
  BoardView,
  CellPos,
  PendingAction,
  SpawnEventDetail,
  SwipeDirection,
  SwipeEventDetail,
} from "./view";
import { resolvePalette } from "./palette";
import {
  cellAtPoint,
  cellKey,
  computeGeometry,
  drawBoard,
  drawBoardBackground,
  parseGridAttribute,
  type BoardGeometry,
} from "./render";

const TAG = "game-board";
const SWIPE_THRESHOLD = 24;
const TAP_THRESHOLD = 12;

const STYLES = /* css */ `
  :host {
    display: block;
    width: 100%;
    max-width: 420px;
    color: var(--gb-text, #776e65);
    font-family: var(--gb-font, "Clear Sans", "Helvetica Neue", Arial, sans-serif);
    -webkit-tap-highlight-color: transparent;
  }

  :host([hidden]) {
    display: none;
  }

  :host(:focus-visible) {
    outline: 2px solid var(--gb-accent, #4cc9f0);
    outline-offset: 4px;
    border-radius: 10px;
  }

  .board {
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: stretch;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    min-height: 24px;
  }

  .header[hidden] {
    display: none;
  }

  .label {
    color: var(--gb-text, #776e65);
    font-weight: 700;
    font-size: 15px;
  }

  .score {
    background: var(--gb-board-bg, #bbada0);
    color: var(--gb-surface, #f9f6f2);
    font-weight: 700;
    padding: 4px 14px;
    border-radius: 4px;
    font-size: 14px;
  }

  .score[hidden] {
    display: none;
  }

  .canvas-wrap {
    position: relative;
  }

  canvas {
    display: block;
    width: 100%;
    border-radius: 8px;
  }

  :host(.interactive) canvas {
    touch-action: none;
    cursor: pointer;
  }

  :host(.locked) canvas {
    opacity: 0.6;
    cursor: default;
  }

  .controls {
    display: flex;
    gap: 8px;
    justify-content: center;
  }

  .controls[hidden] {
    display: none;
  }

  .arrow-btn {
    width: 44px;
    height: 44px;
    border-radius: 6px;
    border: none;
    background: var(--gb-board-bg, #bbada0);
    color: var(--gb-surface, #f9f6f2);
    font-size: 18px;
    font-weight: 700;
    cursor: pointer;
  }

  .arrow-btn:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .arrow-btn:focus-visible {
    outline: 2px solid var(--gb-accent, #4cc9f0);
    outline-offset: 2px;
  }

  @media (max-width: 480px) {
    .controls {
      display: none;
    }
  }
`;

let sharedSheet: CSSStyleSheet | null | undefined;

function getSharedSheet(): CSSStyleSheet | null {
  if (sharedSheet !== undefined) return sharedSheet;
  try {
    if (typeof CSSStyleSheet === "undefined") {
      sharedSheet = null;
      return sharedSheet;
    }
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLES);
    sharedSheet = sheet;
  } catch {
    sharedSheet = null;
  }
  return sharedSheet;
}

/**
 * `HTMLElement` does not exist when this module is evaluated during static
 * site generation. The placeholder keeps the class declaration importable;
 * the real base is used in every browser.
 */
const HTMLElementBase: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

export class GameBoardElement extends HTMLElementBase {
  static get observedAttributes(): string[] {
    return ["grid", "score", "label", "locked", "show-header"];
  }

  private _view: BoardView | null = null;
  private _attrGrid: number[][] | null = null;
  private _attrScore: number | undefined;
  private _attrLabel: string | undefined;
  private _attrShowHeader = true;
  private _locked = false;

  private _awaiting = false;
  private _focusIndex = 0;
  private _geom: BoardGeometry | null = null;
  private _pointer: { id: number; x: number; y: number } | null = null;
  private _inputEnabled = false;
  private _shellBuilt = false;
  private _stylesReady = false;
  private _hasSlottedLabel = false;
  private _hasSlottedScore = false;
  private _resizeObserver: ResizeObserver | null = null;
  private _colorScheme: MediaQueryList | null = null;

  private _header!: HTMLElement;
  private _labelFallback!: HTMLElement;
  private _score!: HTMLElement;
  private _scoreFallback!: HTMLElement;
  private _controls!: HTMLElement;
  private _canvas!: HTMLCanvasElement;
  private _buttons: HTMLButtonElement[] = [];

  /** The render state. Setting it clears the one-action latch. */
  get view(): BoardView | null {
    if (this._view) return this._view;
    if (!this._attrGrid) return null;
    return {
      grid: this._attrGrid,
      score: this._attrScore,
      label: this._attrLabel,
      showHeader: this._attrShowHeader,
    };
  }

  set view(value: BoardView | null) {
    this._view = value;
    this._awaiting = false;
    this._focusIndex = 0;
    this.sync();
  }

  get locked(): boolean {
    return this._locked;
  }

  set locked(value: boolean) {
    this._locked = value;
    if (value) {
      if (!this.hasAttribute("locked")) this.setAttribute("locked", "");
    } else if (this.hasAttribute("locked")) {
      this.removeAttribute("locked");
    }
    this.sync();
  }

  get score(): number | undefined {
    return this.view?.score;
  }

  set score(value: number | undefined) {
    if (this._view) this._view = { ...this._view, score: value };
    else this._attrScore = value;
    this._awaiting = false;
    this.sync();
  }

  get label(): string | undefined {
    return this.view?.label;
  }

  set label(value: string | undefined) {
    if (this._view) this._view = { ...this._view, label: value };
    else this._attrLabel = value;
    this.sync();
  }

  connectedCallback(): void {
    this.upgradeProperty("view");
    this.upgradeProperty("locked");
    this.upgradeProperty("score");
    this.upgradeProperty("label");

    const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    this.ensureStyles(root);
    this.buildShell(root);
    this.observeSize();
    this.observeColorScheme();
    this.sync();
  }

  disconnectedCallback(): void {
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._colorScheme?.removeEventListener?.(
      "change",
      this.onColorSchemeChange,
    );
    this._colorScheme = null;
    this.setInputEnabled(false);
    this._pointer = null;
  }

  attributeChangedCallback(
    name: string,
    _oldValue: string | null,
    value: string | null,
  ): void {
    switch (name) {
      case "grid":
        this._attrGrid = parseGridAttribute(value);
        break;
      case "score": {
        const parsed = value === null ? undefined : Number(value);
        this._attrScore =
          parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
        break;
      }
      case "label":
        this._attrLabel = value ?? undefined;
        break;
      case "locked":
        this._locked = value !== null;
        break;
      case "show-header":
        this._attrShowHeader = value !== "false";
        break;
    }
    this._awaiting = false;
    this.sync();
  }

  private upgradeProperty(name: string): void {
    if (!Object.prototype.hasOwnProperty.call(this, name)) return;
    const record = this as unknown as Record<string, unknown>;
    const value = record[name];
    delete record[name];
    record[name] = value;
  }

  private ensureStyles(root: ShadowRoot): void {
    if (this._stylesReady) return;
    this._stylesReady = true;

    const sheet = getSharedSheet();
    if (sheet) {
      try {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        return;
      } catch {
        // Fall through to a <style> element.
      }
    }

    const style = document.createElement("style");
    style.textContent = STYLES;
    root.append(style);
  }

  private buildShell(root: ShadowRoot): void {
    if (this._shellBuilt) return;
    this._shellBuilt = true;

    root.innerHTML = /* html */ `
      <div class="board" part="board">
        <div class="header" part="header" hidden>
          <span class="label" part="label">
            <span class="label-fallback"></span>
            <slot name="label"></slot>
          </span>
          <span class="score" part="score" hidden>
            <span class="score-fallback"></span>
            <slot name="score"></slot>
          </span>
        </div>
        <div class="canvas-wrap">
          <canvas part="canvas"></canvas>
        </div>
        <div class="controls" part="controls" hidden>
          <button type="button" class="arrow-btn" data-dir="up" aria-label="Swipe up">↑</button>
          <button type="button" class="arrow-btn" data-dir="down" aria-label="Swipe down">↓</button>
          <button type="button" class="arrow-btn" data-dir="left" aria-label="Swipe left">←</button>
          <button type="button" class="arrow-btn" data-dir="right" aria-label="Swipe right">→</button>
        </div>
      </div>
    `;

    this._header = root.querySelector<HTMLElement>(".header")!;
    this._labelFallback = root.querySelector<HTMLElement>(".label-fallback")!;
    this._score = root.querySelector<HTMLElement>(".score")!;
    this._scoreFallback = root.querySelector<HTMLElement>(".score-fallback")!;
    this._controls = root.querySelector<HTMLElement>(".controls")!;
    this._canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
    this._buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-dir]")];

    this.watchSlot(root, "label", this._labelFallback);
    this.watchSlot(root, "score", this._scoreFallback);
  }

  private watchSlot(
    root: ShadowRoot,
    name: "label" | "score",
    fallback: HTMLElement,
  ): void {
    const slot = root.querySelector<HTMLSlotElement>(`slot[name="${name}"]`);
    const update = (): void => {
      const assigned = slot?.assignedNodes({ flatten: true }) ?? [];
      const has = assigned.some(
        (node) =>
          node.nodeType === 1 || (node.textContent ?? "").trim().length > 0,
      );
      fallback.hidden = has;
      if (name === "label") this._hasSlottedLabel = has;
      else this._hasSlottedScore = has;
      this.sync();
    };
    slot?.addEventListener("slotchange", update);
    update();
  }

  private observeSize(): void {
    if (typeof ResizeObserver === "undefined" || this._resizeObserver) return;
    this._resizeObserver = new ResizeObserver(() => this.redraw());
    this._resizeObserver.observe(this);
  }

  private observeColorScheme(): void {
    if (typeof matchMedia !== "function" || this._colorScheme) return;
    this._colorScheme = matchMedia("(prefers-color-scheme: dark)");
    this._colorScheme.addEventListener?.("change", this.onColorSchemeChange);
  }

  private sync(): void {
    if (!this._shellBuilt || !this.shadowRoot) return;

    const view = this.view;
    const action = view?.action;
    const locked = this._locked || view?.locked === true;
    const interactive = !!action && !locked;
    const canInput = interactive && !this._awaiting;

    const showHeader =
      view?.showHeader !== false &&
      (!!view?.label ||
        view?.score !== undefined ||
        this._hasSlottedLabel ||
        this._hasSlottedScore);
    this._header.hidden = !showHeader;
    this._labelFallback.textContent = view?.label ?? "";
    this._score.hidden = view?.score === undefined && !this._hasSlottedScore;
    this._scoreFallback.textContent =
      view?.score === undefined ? "" : String(view.score);

    const swipe = action?.kind === "swipe" ? action : null;
    this._controls.hidden = !canInput || !swipe;
    for (const button of this._buttons) {
      const direction = button.dataset.dir as SwipeDirection;
      button.disabled =
        !swipe || !swipe.options.includes(direction) || this._awaiting;
    }

    const focusCell = this.focusCell();
    this.resizeAndDraw(action, focusCell);

    this.setAttribute("role", interactive ? "group" : "img");
    this.setAttribute("aria-label", this.describe(view, locked));
    if (interactive) this.setAttribute("tabindex", "0");
    else this.removeAttribute("tabindex");
    if (locked) this.setAttribute("aria-disabled", "true");
    else this.removeAttribute("aria-disabled");
    this.classList.toggle("locked", locked);

    this.setInputEnabled(canInput);
  }

  private focusCell(): CellPos | null {
    const action = this.view?.action;
    if (action?.kind !== "spawn" || action.options.length === 0) return null;
    if (this._focusIndex >= action.options.length) this._focusIndex = 0;
    return action.options[this._focusIndex];
  }

  private describe(view: BoardView | null, locked: boolean): string {
    if (!view) return "Empty board";
    const rows = view.grid.length;
    const cols = view.grid[0]?.length ?? 0;
    const parts: string[] = [];
    if (view.label) parts.push(view.label);
    parts.push(`${rows} by ${cols} board`);
    if (view.score !== undefined) parts.push(`score ${view.score}`);
    if (locked) parts.push("locked");
    else if (this._awaiting) parts.push("waiting for move to apply");
    else if (view.action?.kind === "swipe")
      parts.push("swipe or use arrow keys");
    else if (view.action?.kind === "spawn") {
      parts.push("choose a highlighted cell");
    }
    return parts.join(", ");
  }

  private canAct(): boolean {
    const view = this.view;
    return (
      !!view?.action && !this._awaiting && !this._locked && view.locked !== true
    );
  }

  private emitSwipe(direction: SwipeDirection): void {
    if (!this.canAct()) return;
    const action = this.view?.action;
    if (action?.kind !== "swipe" || !action.options.includes(direction)) return;
    this._awaiting = true;
    this.dispatchEvent(
      new CustomEvent<SwipeEventDetail>("swipe", {
        detail: { direction },
        bubbles: true,
        composed: true,
      }),
    );
    this.sync();
  }

  private emitSpawn(row: number, col: number): void {
    if (!this.canAct()) return;
    const action = this.view?.action;
    if (action?.kind !== "spawn") return;
    if (!action.options.some((cell) => cell.row === row && cell.col === col)) {
      return;
    }
    this._awaiting = true;
    this.dispatchEvent(
      new CustomEvent<SpawnEventDetail>("spawn", {
        detail: { row, col },
        bubbles: true,
        composed: true,
      }),
    );
    this.sync();
  }

  private setInputEnabled(enabled: boolean): void {
    if (enabled === this._inputEnabled) return;
    this._inputEnabled = enabled;

    if (enabled) {
      this.addEventListener("keydown", this.onKeyDown);
      this.shadowRoot?.addEventListener("click", this.onShadowClick);
      this._canvas?.addEventListener("pointerdown", this.onPointerDown);
      this._canvas?.addEventListener("pointerup", this.onPointerUp);
      this._canvas?.addEventListener("pointercancel", this.onPointerCancel);
      this.classList.add("interactive");
      return;
    }

    this.removeEventListener("keydown", this.onKeyDown);
    this.shadowRoot?.removeEventListener("click", this.onShadowClick);
    this._canvas?.removeEventListener("pointerdown", this.onPointerDown);
    this._canvas?.removeEventListener("pointerup", this.onPointerUp);
    this._canvas?.removeEventListener("pointercancel", this.onPointerCancel);
    this.classList.remove("interactive");
    this._pointer = null;
  }

  private onShadowClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>("[data-dir]");
    if (!button || button.disabled) return;
    this.emitSwipe(button.dataset.dir as SwipeDirection);
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!this.canAct()) return;
    const action = this.view?.action;
    if (!action) return;

    if (action.kind === "swipe") {
      const map: Record<string, SwipeDirection> = {
        ArrowUp: "up",
        ArrowDown: "down",
        ArrowLeft: "left",
        ArrowRight: "right",
      };
      const direction = map[event.key];
      if (!direction || !action.options.includes(direction)) return;
      event.preventDefault();
      event.stopPropagation();
      this.emitSwipe(direction);
      return;
    }

    const options = action.options;
    if (options.length === 0) return;

    if (
      event.key === "Enter" ||
      event.key === " " ||
      event.key === "Spacebar"
    ) {
      event.preventDefault();
      event.stopPropagation();
      const cell = options[Math.min(this._focusIndex, options.length - 1)];
      this.emitSpawn(cell.row, cell.col);
      return;
    }

    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      event.stopPropagation();
      const delta =
        event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      this._focusIndex =
        (this._focusIndex + delta + options.length) % options.length;
      this.sync();
    }
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (!this.canAct()) return;
    this._pointer = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    try {
      this._canvas?.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
  };

  private onPointerUp = (event: PointerEvent): void => {
    const start = this._pointer;
    this._pointer = null;
    if (!start || start.id !== event.pointerId || !this.canAct()) return;

    const action = this.view?.action;
    if (!action) return;

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (action.kind === "swipe") {
      if (Math.max(absX, absY) < SWIPE_THRESHOLD) return;
      const direction: SwipeDirection =
        absX > absY ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
      this.emitSwipe(direction);
      return;
    }

    if (Math.max(absX, absY) > TAP_THRESHOLD) return;
    if (!this._geom || !this._canvas) return;
    const rect = this._canvas.getBoundingClientRect();
    const cell = cellAtPoint(
      this._geom,
      event.clientX - rect.left,
      event.clientY - rect.top,
    );
    if (!cell) return;
    if (action.options.some((o) => o.row === cell.row && o.col === cell.col)) {
      this.emitSpawn(cell.row, cell.col);
    }
  };

  private onPointerCancel = (): void => {
    this._pointer = null;
  };

  private onColorSchemeChange = (): void => {
    this.redraw();
  };

  private redraw(): void {
    this.resizeAndDraw(this.view?.action, this.focusCell());
  }

  private resizeAndDraw(
    action: PendingAction | undefined,
    focusCell: CellPos | null,
  ): void {
    const canvas = this._canvas;
    if (!canvas) return;

    const grid = this.view?.grid;
    if (!grid || grid.length === 0 || !grid[0] || grid[0].length === 0) {
      this._geom = null;
      canvas.width = 1;
      canvas.height = 1;
      canvas.style.height = "";
      return;
    }

    const rows = grid.length;
    const cols = grid[0].length;
    const measured =
      this.getBoundingClientRect().width || this.clientWidth || 0;
    const width = measured > 0 ? measured : 360;
    const geom = computeGeometry(rows, cols, width);
    this._geom = geom;

    const dpr =
      typeof window !== "undefined" && window.devicePixelRatio
        ? window.devicePixelRatio
        : 1;
    canvas.width = Math.max(1, Math.round(geom.width * dpr));
    canvas.height = Math.max(1, Math.round(geom.height * dpr));
    canvas.style.height = `${Math.round(geom.height)}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, geom.width, geom.height);

    const palette = this.readPalette();
    drawBoardBackground(ctx, geom, palette);

    const highlight =
      action?.kind === "spawn"
        ? new Set(action.options.map((cell) => cellKey(cell.row, cell.col)))
        : undefined;
    drawBoard(ctx, grid, geom, palette, {
      highlight,
      focus: focusCell,
    });
  }

  private readPalette(): BoardPalette {
    const overrides: Partial<BoardPalette> = {};
    if (typeof getComputedStyle === "function") {
      const style = getComputedStyle(this);
      const mapping: Array<[string, keyof BoardPalette]> = [
        ["--gb-board-bg", "boardBg"],
        ["--gb-text", "text"],
        ["--gb-text-muted", "textMuted"],
        ["--gb-accent", "accent"],
        ["--gb-font", "fontFamily"],
      ];
      for (const [cssVar, key] of mapping) {
        const value = style.getPropertyValue(cssVar).trim();
        if (value) {
          (overrides as Record<string, string>)[key] = value;
        }
      }
    }
    return resolvePalette(overrides);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "game-board": GameBoardElement;
  }
}

if (typeof customElements !== "undefined" && !customElements.get(TAG)) {
  customElements.define(TAG, GameBoardElement);
}
