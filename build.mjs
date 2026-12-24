#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
execFileSync(
  "npx",
  [
    "--yes",
    "esbuild@0.25.0",
    path.join(here, "src/main.ts"),
    "--bundle",
    "--platform=browser",
    "--format=cjs",
    "--target=es2020",
    "--external:obsidian",
    "--external:electron",
    "--external:@codemirror/autocomplete",
    "--external:@codemirror/collab",
    "--external:@codemirror/commands",
    "--external:@codemirror/language",
    "--external:@codemirror/lint",
    "--external:@codemirror/search",
    "--external:@codemirror/state",
    "--external:@codemirror/view",
    "--external:@lezer/common",
    "--external:@lezer/highlight",
    "--external:@lezer/lr",
    `--outfile=${path.join(here, "main.js")}`,
  ],
  { stdio: "inherit" }
);
const mainJs = fs.readFileSync(path.join(here, "main.js"), "utf8");
for (const banned of [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\beval\s*\(/, /\bconsole\.log\s*\(/]) {
  if (banned.test(mainJs)) throw new Error(`Banned pattern matched: ${banned}`);
}
console.log(`Built main.js (${Buffer.byteLength(mainJs)} bytes)`);
