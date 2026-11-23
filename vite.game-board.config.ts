import { defineConfig } from "vite";
import path from "node:path";

/**
 * Standalone build for the portable `<game-board>` element.
 *
 * Produces `dist/game-board/game-board.js` (ESM) plus type declarations, with
 * no dependency on the app bundle, the WASM bridge, or `src/index.css`.
 */
export default defineConfig({
  publicDir: false,
  build: {
    lib: {
      entry: path.resolve(
        import.meta.dirname,
        "src/components/game-board/index.ts",
      ),
      formats: ["es"],
      fileName: () => "game-board.js",
    },
    outDir: path.resolve(import.meta.dirname, "dist/game-board"),
    emptyOutDir: true,
    target: "es2022",
    minify: true,
    sourcemap: true,
  },
});
