// Tests for ingredient parsing and recipe rules. Run with: node scripts/test.mjs
import assert from "node:assert/strict";
import {
  parseIngredientLine, formatIngredient, formatQty, parseQty, parseIngredientText, parseStepText,
} from "../ingredients.js";
import {
  draftErrors, allErrors, toOptionalInt, parseTags, formatMinutes, matchesQuery, sortRecipes,
} from "../recipe-rules.js";

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("quantities: whole, decimal, fractions", () => {
  assert.equal(parseQty("2"), 2);
  assert.equal(parseQty("1,5"), 1.5);
  assert.equal(parseQty("½"), 0.5);
  assert.equal(parseQty("1½"), 1.5);
  assert.equal(parseQty("1 1/2"), 1.5);
  assert.equal(parseQty("3/4"), 0.75);
  assert.equal(formatQty(0.5), "½");
  assert.equal(formatQty(1.5), "1½");
  assert.equal(formatQty(1 / 3), "⅓");
  assert.equal(formatQty(2), "2");
  assert.equal(formatQty(0.3), "0.3");
});

test("ingredient lines", () => {
  assert.deepEqual(parseIngredientLine("2 כוסות קמח"), { qty: 2, unit: "כוסות", name: "קמח" });
  assert.deepEqual(parseIngredientLine("1/2 כפית מלח"), { qty: 0.5, unit: "כפית", name: "מלח" });
  assert.deepEqual(parseIngredientLine("3 ביצים"), { qty: 3, name: "ביצים" });
  assert.deepEqual(parseIngredientLine("בצל גדול, קצוץ דק"), { name: "בצל גדול", note: "קצוץ דק" });
  assert.deepEqual(parseIngredientLine("מלח לפי הטעם"), { name: "מלח לפי הטעם" });
  assert.deepEqual(parseIngredientLine("קורטוב מלח"), { unit: "קורטוב", name: "מלח" });
  assert.deepEqual(parseIngredientLine("4 שיני שום"), { qty: 4, unit: "שיני", name: "שום" });
  assert.deepEqual(parseIngredientLine("2-3 עגבניות"), { name: "2-3 עגבניות" });
  assert.deepEqual(parseIngredientLine("לבצק:"), { group: "לבצק" });
  assert.deepEqual(parseIngredientLine("- 200 גרם חמאה"), { qty: 200, unit: "גרם", name: "חמאה" });
  assert.equal(formatIngredient(parseIngredientLine("2 כוסות")), "2 כוסות");
  assert.equal(parseIngredientLine("   "), null);
});

test("ingredient lines survive a round trip", () => {
  for (const line of ["2 כוסות קמח", "½ כפית מלח", "בצל, קצוץ", "לבצק:", "3 ביצים", "1½ כוס סוכר"]) {
    assert.equal(formatIngredient(parseIngredientLine(line)), line);
  }
  assert.equal(formatIngredient(parseIngredientLine("1/2 כוס שמן")), "½ כוס שמן");
});

test("pasting a whole list", () => {
  const items = parseIngredientText("לבצק:\n2 כוסות קמח\n\n1 ביצה\nלמילוי:\n• 500 גרם גבינה");
  assert.equal(items.length, 5);
  assert.deepEqual(items[0], { group: "לבצק" });
  assert.deepEqual(items[4], { qty: 500, unit: "גרם", name: "גבינה" });
  const steps = parseStepText("1. מחממים תנור\n2) מערבבים\n\n- אופים 40 דקות");
  assert.deepEqual(steps.map((s) => s.text), ["מחממים תנור", "מערבבים", "אופים 40 דקות"]);
});

const good = {
  title: "עוגה", category_id: 7, ingredients: [{ name: "קמח" }], steps: [{ text: "לאפות" }],
  prep_minutes: null, cook_minutes: 40, servings: 8,
};

test("draft rules per wizard step", () => {
  assert.deepEqual(allErrors(good), []);
  const e = draftErrors({ ...good, title: "", category_id: null, servings: 2.5, ingredients: [{ group: "לבצק" }], steps: [{ text: " " }] });
  assert.equal(e.details.length, 3);
  assert.equal(e.ingredients.length, 1);
  assert.equal(e.steps.length, 1);
  assert.equal(draftErrors({ ...good, title: "א".repeat(81) }).details.length, 1);
  assert.equal(draftErrors({ ...good, secondary_category_id: 7 }).details.length, 1);
  assert.equal(draftErrors({ ...good, prep_minutes: NaN }).details.length, 1);
});

test("form helpers", () => {
  assert.equal(toOptionalInt(""), null);
  assert.equal(toOptionalInt(" 40 "), 40);
  assert.ok(Number.isNaN(toOptionalInt("abc")));
  assert.deepEqual(parseTags("לשבת, #פסח,לשבת , "), ["לשבת", "פסח"]);
  assert.equal(formatMinutes(45), "45 דק׳");
  assert.equal(formatMinutes(60), "שעה");
  assert.equal(formatMinutes(150), "שעתיים ו-30 דק׳");
});

test("search and sort", () => {
  const r = { ...good, title: "עוגת גבינה", ingredients: [{ name: "גבינה לבנה" }], tags: ["שבועות"], created_at: "2026-01-01" };
  assert.ok(matchesQuery(r, "גבינה"));
  assert.ok(matchesQuery(r, "סבתא", "סבתא רחל"));
  assert.ok(matchesQuery(r, "שבועות גבינה"));
  assert.ok(!matchesQuery(r, "שוקולד"));
  const list = [
    { title: "ב", created_at: "2026-01-02", view_count: 1 },
    { title: "א", created_at: "2026-01-01", view_count: 5 },
    { title: "ג", created_at: "2026-01-03", view_count: 0 },
  ];
  assert.deepEqual(sortRecipes(list, "new").map((x) => x.title), ["ג", "ב", "א"]);
  assert.deepEqual(sortRecipes(list, "name").map((x) => x.title), ["א", "ב", "ג"]);
  assert.deepEqual(sortRecipes(list, "popular").map((x) => x.title), ["א", "ב", "ג"]);
});

test("email link parsing", async () => {
  const { parseEmailLink } = await import("../data.js");
  assert.deepEqual(
    parseEmailLink(" https://abc.supabase.co/auth/v1/verify?token=pkce_123&type=magiclink&redirect_to=https://e.x/ "),
    { tokenHash: "pkce_123", type: "magiclink" }
  );
  assert.equal(parseEmailLink("Confirm your mail: https://abc.supabase.co/auth/v1/verify?token=t1&type=signup").type, "signup");
  assert.throws(() => parseEmailLink("hello"));
  assert.throws(() => parseEmailLink("https://abc.supabase.co/auth/v1/verify?type=magiclink"));
  assert.throws(() => parseEmailLink("https://abc.supabase.co/auth/v1/verify?token=t&type=recovery"));
});

test("family link parsing", async () => {
  const { parseFamilyLink } = await import("../data.js");
  assert.equal(parseFamilyLink("https://elyashivh.github.io/Recipes/?join=abc234"), "ABC234");
  assert.equal(parseFamilyLink("הקישור: https://elyashivh.github.io/Recipes/?join=ABC234 תודה"), "ABC234");
  assert.equal(parseFamilyLink("https://x.y/?a=1&join=Q2W3E4#/home"), "Q2W3E4");
  assert.equal(parseFamilyLink(" abc234 "), "ABC234");
  assert.equal(parseFamilyLink("https://x.y/?join=ABC2345"), null);
  assert.equal(parseFamilyLink("hello"), null);
  assert.equal(parseFamilyLink(""), null);
});

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${name}\n  ${e.message}`);
  }
}
if (failed) process.exit(1);
console.log(`All ${tests.length} tests passed.`);
