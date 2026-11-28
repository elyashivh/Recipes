// Recipe rules used by the add/edit wizard. The database enforces the same limits.

export const DIFFICULTY = { easy: "קל", medium: "בינוני", hard: "מאתגר" };
export const ROLE = { admin: "מנהל/ת", member: "חבר/ת משפחה", viewer: "צופה" };
export const LIMITS = { title: 80, description: 1000, source: 80, tips: 4000, tags: 20, ingredients: 200, steps: 100 };

const optInt = (v, min, max) => v == null || (Number.isInteger(v) && v >= min && v <= max);

// Errors for each wizard step: {details: [...], ingredients: [...], steps: [...]}
export function draftErrors(r) {
  const details = [];
  const title = (r.title || "").trim();
  if (!title) details.push("חסר שם למתכון");
  else if (title.length > LIMITS.title) details.push(`שם המתכון ארוך מדי (עד ${LIMITS.title} תווים)`);
  if (!r.category_id) details.push("בחרו קטגוריה");
  if (r.secondary_category_id && r.secondary_category_id === r.category_id) details.push("הקטגוריה הנוספת זהה לראשית");
  if ((r.description || "").length > LIMITS.description) details.push("התיאור ארוך מדי");
  if ((r.source || "").length > LIMITS.source) details.push("המקור ארוך מדי");
  if (!optInt(r.prep_minutes, 0, 100000)) details.push("זמן ההכנה צריך להיות מספר דקות");
  if (!optInt(r.cook_minutes, 0, 100000)) details.push("זמן הבישול צריך להיות מספר דקות");
  if (!optInt(r.servings, 1, 1000)) details.push("מספר המנות צריך להיות מספר שלם");
  if ((r.tags || []).length > LIMITS.tags) details.push(`עד ${LIMITS.tags} תגיות`);
  if ((r.tips || "").length > LIMITS.tips) details.push("הטיפים ארוכים מדי");

  const ingredients = [];
  const items = (r.ingredients || []).filter((i) => i.group == null);
  if (!items.length) ingredients.push("צריך לפחות מצרך אחד");
  if ((r.ingredients || []).length > LIMITS.ingredients) ingredients.push("יותר מדי שורות מצרכים");

  const steps = [];
  if (!(r.steps || []).some((s) => (s.text || "").trim())) steps.push("צריך לפחות שלב הכנה אחד");
  if ((r.steps || []).length > LIMITS.steps) steps.push("יותר מדי שלבים");

  return { details, ingredients, steps };
}

export const allErrors = (r) => Object.values(draftErrors(r)).flat();

// "40" -> 40, "" -> null, "abc" -> NaN (caught by draftErrors)
export function toOptionalInt(v) {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) ? n : NaN;
}

export function parseTags(text) {
  return [...new Set(String(text).split(/[,،]/).map((t) => t.trim().replace(/^#/, "")).filter(Boolean))];
}

export function totalMinutes(r) {
  const t = (r.prep_minutes || 0) + (r.cook_minutes || 0);
  return t || null;
}

export function formatMinutes(m) {
  if (m == null) return "";
  if (m < 60) return `${m} דק׳`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const hours = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  return rest ? `${hours} ו-${rest} דק׳` : hours;
}

// Free-text search over title, ingredients, author, source, tags and description.
export function matchesQuery(r, q, authorName = "") {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [
    r.title, r.description, r.source, authorName, ...(r.tags || []),
    ...(r.ingredients || []).map((i) => i.name || i.group || ""),
  ].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function sortRecipes(list, how) {
  const out = list.slice();
  if (how === "name") out.sort((a, b) => a.title.localeCompare(b.title, "he"));
  else if (how === "popular") out.sort((a, b) => (b.view_count || 0) - (a.view_count || 0) || b.created_at.localeCompare(a.created_at));
  else out.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return out;
}
