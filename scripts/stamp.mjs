// Puts a short hash of each script and stylesheet into its link in index.html,
// so browsers fetch a file again as soon as it changes.
//   node scripts/stamp.mjs
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../", import.meta.url);
export const page = () => readFileSync(new URL("index.html", root), "utf8");
export const stamp = (html) => html.replace(/(href|src)="([\w-]+\.(?:js|css))(?:\?v=\w*)?"/g, (_, attr, file) =>
  `${attr}="${file}?v=${createHash("sha256").update(readFileSync(new URL(file, root))).digest("hex").slice(0, 8)}"`);

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) writeFileSync(new URL("index.html", root), stamp(page()));
