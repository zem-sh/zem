import esbuild from "esbuild";
import { stat } from "node:fs/promises";
import { relative, resolve } from "node:path";

type BundleEntry = {
  input: string;
  outputName: string;
};

const entries: BundleEntry[] = [
  { input: "./src/index.ts", outputName: "terminal.esm.js" },
  { input: "./src/internal.ts", outputName: "internal.esm.js" },
  { input: "./src/xterm.ts", outputName: "xterm.esm.js" },
];

const distDir = resolve("dist");

const formatBytes = (value: number) => {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(2)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
};

console.log("Building standalone ESM bundles...\n");

let hasErrors = false;

for (const entry of entries) {
  try {
    const result = await esbuild.build({
      entryPoints: [entry.input],
      outfile: resolve(distDir, entry.outputName),
      bundle: true,
      minify: true,
      target: "es2022",
      format: "esm",
      sourcemap: true,
    });

    const outputPath = resolve(distDir, entry.outputName);
    const info = await stat(outputPath);
    console.log(`  ${relative(distDir, outputPath)} (${formatBytes(info.size)})`);
  } catch (e) {
    hasErrors = true;
    console.error(`FAIL  ${entry.outputName}`);
    console.error(e);
  }
}

if (hasErrors) {
  process.exit(1);
}

console.log("\nStandalone ESM bundles ready in dist/");
