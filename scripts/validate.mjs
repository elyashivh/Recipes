// Checks recipes.json before deploying, so a mistake can't break the live site.
// Run locally with: node scripts/validate.mjs
import { readFileSync } from "node:fs";
import { listErrors } from "../recipe-rules.js";

let recipes;
try {
  recipes = JSON.parse(readFileSync(new URL("../recipes.json", import.meta.url), "utf8"));
} catch (e) {
  console.error(`recipes.json is not valid JSON: ${e.message}`);
  process.exit(1);
}

const errors = listErrors(recipes);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`OK: ${recipes.length} recipe(s) valid.`);
