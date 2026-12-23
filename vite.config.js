import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // works at any address, such as name.github.io/songsheet/
  worker: { format: "es" },
  build: { target: "es2022", assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
});
