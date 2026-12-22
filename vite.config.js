import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // works at any address, such as name.github.io/songsheet/
  worker: { format: "es" },
  build: { target: "es2022", assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
  // One copy of the model runtime, the plain CPU build, serves both AI models.
  resolve: { alias: [{ find: /^onnxruntime-web\/webgpu$/, replacement: "onnxruntime-web/wasm" }] },
});
