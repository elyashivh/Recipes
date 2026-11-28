// Recipe rules shared by the website (add/edit form) and the deploy check
// (scripts/validate.mjs), so anything the site saves is guaranteed to deploy.

const TEXT_FIELDS = ["description", "servings", "time", "from", "notes"];
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isTextList = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);

export const ID_PATTERN = /^[\p{L}\p{N}-]+$/u;

// "עוגת גבינה של סבתא" -> "עוגת-גבינה-של-סבתא"
export function slugify(title) {
  return (
    String(title)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}-]/gu, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "recipe"
  );
}

export function uniqueId(base, taken) {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

// Problems with a single recipe (empty list = valid).
export function recipeErrors(r) {
  if (typeof r !== "object" || r === null || Array.isArray(r)) return ["מתכון חייב להיות אובייקט { ... }"];
  const e = [];
  if (!isText(r.id) || !ID_PATTERN.test(r.id)) e.push('השדה "id" חסר או לא תקין (אותיות, מספרים ומקפים בלבד)');
  if (!isText(r.title)) e.push("חסר שם למתכון");
  if (!isTextList(r.ingredients)) e.push("צריך לפחות מצרך אחד");
  if (!isTextList(r.steps)) e.push("צריך לפחות שלב הכנה אחד");
  for (const k of TEXT_FIELDS) {
    if (r[k] != null && typeof r[k] !== "string") e.push(`השדה "${k}" חייב להיות טקסט`);
  }
  if (r.tags != null && !(Array.isArray(r.tags) && r.tags.every(isText))) e.push('השדה "tags" חייב להיות רשימה של טקסטים');
  return e;
}

// Problems with the whole recipes.json list.
export function listErrors(recipes) {
  if (!Array.isArray(recipes)) return ["הקובץ חייב להכיל רשימה של מתכונים: [ {...}, {...} ]"];
  const out = [];
  const seen = new Set();
  recipes.forEach((r, i) => {
    const name = `מתכון ${i + 1}${r && isText(r.title) ? ` ("${r.title}")` : ""}`;
    for (const msg of recipeErrors(r)) out.push(`${name}: ${msg}`);
    if (r && isText(r.id)) {
      if (seen.has(r.id)) out.push(`${name}: המזהה "${r.id}" כבר בשימוש במתכון אחר`);
      seen.add(r.id);
    }
  });
  return out;
}

// Apply an add/edit/delete to a recipe list without mutating it.
// change: {type:"add", recipe} | {type:"edit", id, recipe} | {type:"delete", id}
export function applyChange(list, change) {
  const next = list.slice();
  const { id: _ignored, ...fields } = change.recipe || {};
  if (change.type === "add") {
    const taken = new Set(next.map((r) => r.id));
    const recipe = { id: uniqueId(slugify(fields.title), taken), ...fields };
    next.push(recipe);
    return { next, savedId: recipe.id, message: `הוספת מתכון: ${recipe.title}` };
  }
  if (change.type === "edit") {
    const recipe = { id: change.id, ...fields };
    const i = next.findIndex((r) => r.id === change.id);
    if (i === -1) next.push(recipe);
    else next[i] = recipe;
    return { next, savedId: recipe.id, message: `עדכון מתכון: ${recipe.title}` };
  }
  if (change.type === "delete") {
    const gone = next.find((r) => r.id === change.id);
    return {
      next: next.filter((r) => r.id !== change.id),
      savedId: null,
      message: `מחיקת מתכון: ${gone?.title || change.id}`,
    };
  }
  throw new Error(`Unknown change type: ${change.type}`);
}
