// Takes each faction's colours from aos-trackers, so the two sites match.
//   node scripts/build-themes.mjs [aos-trackers folder] [output file]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [from = "../aos-trackers", out = "themes.css"] = process.argv.slice(2);
// Trackers that cover more than one of the list builder's armies.
const ALSO = { "Orruk Warclans": ["Ironjawz", "Kruleboyz", "Bonesplitterz"] };
const USED = ["bg", "panel", "panel-2", "border", "text", "muted", "accent", "on-accent", "strong", "strong-bright", "feature", "selected"];

const colours = (file) => {
  const all = Object.fromEntries([...readFileSync(join(from, file), "utf8").split(":root {")[1].split("}")[0].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v]));
  return USED.filter((k) => all[k]).map((k) => `--${k}:${all[k]}`).join(";");
};
// app.js makes the same class from an army's name.
const slug = (name) => `.t-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`;
const factions = [...readFileSync(join(from, "index.html"), "utf8").matchAll(/href="factions\/(\w+)\/index\.html".*?card-name">([^<]+)</g)];
if (!factions.length) throw new Error("No factions found in the trackers' index.html");

writeFileSync(out, `/* Made by scripts/build-themes.mjs from aos-trackers. Change the colours there. */
:root{${colours("core/tracker.css")}}
${factions.map(([, folder, name]) => `${(ALSO[name] || [name]).map(slug).join(",")}{${colours(`factions/${folder}/theme.css`)}}`).join("\n")}
`);
console.log(`${factions.length} factions`);
