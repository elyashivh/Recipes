// Checks recipes.json before deploying, so a typo can't break the live site.
// Run locally with: node scripts/validate.mjs
import { readFileSync } from "node:fs";

const errors = [];
let recipes;

try {
  recipes = JSON.parse(readFileSync(new URL("../recipes.json", import.meta.url), "utf8"));
} catch (e) {
  console.error(`recipes.json is not valid JSON: ${e.message}`);
  process.exit(1);
}

if (!Array.isArray(recipes)) {
  console.error("recipes.json must be a list: [ {...}, {...} ]");
  process.exit(1);
}

const isText = (v) => typeof v === "string" && v.trim() !== "";
const isTextList = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);
const seen = new Set();

recipes.forEach((r, i) => {
  const where = `Recipe #${i + 1}${r && isText(r.title) ? ` ("${r.title}")` : ""}`;
  if (typeof r !== "object" || r === null) return errors.push(`${where}: must be an object`);

  if (!isText(r.id) || !/^[\p{L}\p{N}-]+$/u.test(r.id)) {
    errors.push(`${where}: "id" is required and may contain only letters, numbers and dashes`);
  } else if (seen.has(r.id)) {
    errors.push(`${where}: id "${r.id}" is used by another recipe`);
  } else {
    seen.add(r.id);
  }
  if (!isText(r.title)) errors.push(`${where}: "title" is required`);
  if (!isTextList(r.ingredients)) errors.push(`${where}: "ingredients" must be a non-empty list of text`);
  if (!isTextList(r.steps)) errors.push(`${where}: "steps" must be a non-empty list of text`);
  for (const k of ["description", "servings", "time", "from", "notes"]) {
    if (r[k] != null && typeof r[k] !== "string") errors.push(`${where}: "${k}" must be text`);
  }
  if (r.tags != null && !(Array.isArray(r.tags) && r.tags.every(isText))) {
    errors.push(`${where}: "tags" must be a list of text`);
  }
});

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`OK: ${recipes.length} recipe(s) valid.`);
