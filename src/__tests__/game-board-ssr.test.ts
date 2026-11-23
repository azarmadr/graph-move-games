// @vitest-environment node
import { describe, it, expect } from "vitest";

describe("game-board module without a DOM", () => {
  it("imports during static site generation without throwing", async () => {
    const module = await import("../components/game-board");
    expect(module.GameBoardElement).toBeTypeOf("function");
  }, 30000);
});
