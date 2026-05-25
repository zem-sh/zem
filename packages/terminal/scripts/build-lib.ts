import esbuild from "esbuild";
import { rename, rm, stat } from "node:fs/promises";
import { relative, resolve } from "node:path";

const entrypoints = [
  "./src/index.ts",
  "./src/internal.ts",
  "./src/xterm.ts",
];

await esbuild.build({
  entryPoints: entrypoints,
  outdir: "./dist",
  bundle: true,
  target: "es2022",
  format: "esm",
  splitting: true,
  sourcemap: true,
  tsconfig: "./tsconfig.build.json",
});

const distRoot = resolve("dist");
const rootIndexPath = resolve("dist/index.js");
const terminalOutputPath = resolve("dist/terminal.js");
await rm(terminalOutputPath, { force: true });
await rename(rootIndexPath, terminalOutputPath);

const emittedPaths = [
  terminalOutputPath,
  resolve("dist/internal.js"),
  resolve("dist/xterm.js"),
];

const entries = await Promise.all(
  emittedPaths.map(async (outputPath) => {
    const info = await stat(outputPath);
    return {
      path: relative(distRoot, outputPath),
      size: info.size,
    };
  }),
);

entries.sort((a, b) => a.path.localeCompare(b.path));

const formatBytes = (value: number) => {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(2)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
};

for (const entry of entries) {
  console.log(`${entry.path} (${formatBytes(entry.size)})`);
}
