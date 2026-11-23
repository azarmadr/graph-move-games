import { describe, it, expect, afterEach } from "vitest";
import { GameBoardElement } from "../components/game-board";
import type { BoardView } from "../components/game-board";
import { parseGridAttribute } from "../components/game-board/render";

function mount(attributes: Record<string, string> = {}): GameBoardElement {
  const el = document.createElement("game-board") as GameBoardElement;
  for (const [name, value] of Object.entries(attributes)) {
    el.setAttribute(name, value);
  }
  document.body.appendChild(el);
  return el;
}

function swipeView(): BoardView {
  return {
    grid: [
      [2, 0],
      [0, 0],
    ],
    action: { kind: "swipe", options: ["up", "left"] },
  };
}

function key(el: GameBoardElement, name: string): void {
  el.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
}

describe("game-board registration", () => {
  it("registers itself as a custom element", () => {
    expect(customElements.get("game-board")).toBe(GameBoardElement);
  });
});

describe("game-board attributes", () => {
  let el: GameBoardElement | null = null;

  afterEach(() => {
    el?.remove();
    el = null;
  });

  it("parses the grid and score attributes into a view", () => {
    el = mount({ grid: "2,4,0,2/0,8,0,0", score: "128" });
    expect(el.view?.grid).toEqual([
      [2, 4, 0, 2],
      [0, 8, 0, 0],
    ]);
    expect(el.view?.score).toBe(128);
  });

  it("renders a canvas and hides the header when there is nothing to show", () => {
    el = mount();
    expect(el.shadowRoot?.querySelector("canvas")).toBeTruthy();
    expect(el.shadowRoot?.querySelector<HTMLElement>(".header")?.hidden).toBe(
      true,
    );
  });

  it("shows the score chip from the attribute", () => {
    el = mount({ grid: "2,0/0,0", score: "42" });
    const header = el.shadowRoot?.querySelector<HTMLElement>(".header");
    const score = el.shadowRoot?.querySelector<HTMLElement>(".score-fallback");
    expect(header?.hidden).toBe(false);
    expect(score?.textContent).toBe("42");
  });

  it("accepts JSON grid attributes", () => {
    el = mount({ grid: "[[2,0],[0,4]]" });
    expect(el.view?.grid).toEqual([
      [2, 0],
      [0, 4],
    ]);
  });
});

describe("game-board interaction", () => {
  let el: GameBoardElement | null = null;

  afterEach(() => {
    el?.remove();
    el = null;
  });

  it("is inert without a pending action", () => {
    el = mount({ grid: "2,0/0,0" });
    let swipes = 0;
    el.addEventListener("swipe", () => swipes++);
    key(el, "ArrowUp");
    expect(swipes).toBe(0);
    expect(el.hasAttribute("tabindex")).toBe(false);
  });

  it("emits swipe for an allowed direction", () => {
    el = mount();
    el.view = swipeView();
    const seen: string[] = [];
    el.addEventListener("swipe", (e) => {
      seen.push((e as CustomEvent<{ direction: string }>).detail.direction);
    });
    key(el, "ArrowUp");
    expect(seen).toEqual(["up"]);
  });

  it("ignores directions that are not in the pending action", () => {
    el = mount();
    el.view = swipeView();
    let swipes = 0;
    el.addEventListener("swipe", () => swipes++);
    key(el, "ArrowDown");
    expect(swipes).toBe(0);
  });

  it("latches after one action until a new view arrives", () => {
    el = mount();
    el.view = swipeView();
    let swipes = 0;
    el.addEventListener("swipe", () => swipes++);

    key(el, "ArrowUp");
    key(el, "ArrowUp");
    expect(swipes).toBe(1);

    el.view = swipeView();
    key(el, "ArrowUp");
    expect(swipes).toBe(2);
  });

  it("suppresses input when locked", () => {
    el = mount();
    el.view = { ...swipeView(), locked: true };
    let swipes = 0;
    el.addEventListener("swipe", () => swipes++);
    key(el, "ArrowUp");
    expect(swipes).toBe(0);
    expect(el.getAttribute("aria-disabled")).toBe("true");
  });

  it("emits spawn for the focused candidate cell", () => {
    el = mount();
    el.view = {
      grid: [
        [0, 0],
        [0, 0],
      ],
      action: { kind: "spawn", options: [{ row: 1, col: 1 }] },
    };
    const seen: Array<{ row: number; col: number }> = [];
    el.addEventListener("spawn", (e) => {
      seen.push((e as CustomEvent<{ row: number; col: number }>).detail);
    });
    key(el, "Enter");
    expect(seen).toEqual([{ row: 1, col: 1 }]);
  });

  it("keeps a view assigned before connection", () => {
    const el2 = document.createElement("game-board") as GameBoardElement;
    el2.view = { grid: [[2]] };
    document.body.appendChild(el2);
    expect(el2.view?.grid).toEqual([[2]]);
    expect(el2.shadowRoot?.querySelector("canvas")).toBeTruthy();
    el2.remove();
  });
});

describe("parseGridAttribute", () => {
  it("parses the slash/comma format", () => {
    expect(parseGridAttribute("2,4/0,8")).toEqual([
      [2, 4],
      [0, 8],
    ]);
  });

  it("parses JSON", () => {
    expect(parseGridAttribute("[[1,2],[3,4]]")).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it("rejects ragged, empty, and malformed input", () => {
    expect(parseGridAttribute("1,2/3")).toBeNull();
    expect(parseGridAttribute("")).toBeNull();
    expect(parseGridAttribute("a,b")).toBeNull();
    expect(parseGridAttribute("[[1,2],[3]]")).toBeNull();
  });
});
