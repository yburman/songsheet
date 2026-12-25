import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

/** Tells src/sw.js which files belong to this version. The engines (up to 29 MB) are left out: only listening needs them. */
const offline = () => {
  let out;
  return {
    name: "offline", apply: "build",
    configResolved(c) { out = join(c.root, c.build.outDir); },
    closeBundle() {
      const files = ["./", "icon.svg", "manifest.json", ...readdirSync(join(out, "assets")).filter((f) => !/\.(wasm|woff)$/.test(f)).sort().map((f) => `assets/${f}`)];
      const version = createHash("sha256").update(files.join()).update(readFileSync(join(out, "index.html"))).digest("hex").slice(0, 12), empty = 'FILES = [], VERSION = ""';
      const code = readFileSync("src/sw.js", "utf8");
      if (!code.includes(empty)) throw new Error("src/sw.js has no place for its files");
      writeFileSync(join(out, "sw.js"), code.replace(empty, () => `FILES = ${JSON.stringify(files)}, VERSION = "${version}"`));
    },
  };
};

export default defineConfig({
  base: "./", // works at any address, such as name.github.io/songsheet/
  plugins: [offline()],
  worker: { format: "es" },
  build: { target: "es2022", assetsInlineLimit: 0, chunkSizeWarningLimit: 2000 },
});
