// Tests for the recipe rules and the GitHub save logic (GitHub is simulated).
// Run with: node scripts/test.mjs
import assert from "node:assert/strict";
import { slugify, uniqueId, recipeErrors, listErrors, applyChange } from "../recipe-rules.js";
import { encodeUtf8Base64, decodeUtf8Base64, readRecipes, writeRecipes, GitHubError } from "../github.js";

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const valid = { id: "a", title: "עוגה", ingredients: ["קמח"], steps: ["לאפות"] };

test("slugify keeps Hebrew and makes dashes", () => {
  assert.equal(slugify("  עוגת גבינה של סבתא! "), "עוגת-גבינה-של-סבתא");
  assert.equal(slugify("Mom's Pasta"), "moms-pasta");
  assert.equal(slugify("!!!"), "recipe");
});

test("uniqueId avoids taken ids", () => {
  assert.equal(uniqueId("x", new Set(["x", "x-2"])), "x-3");
  assert.equal(uniqueId("y", new Set(["x"])), "y");
});

test("recipeErrors accepts a valid recipe and rejects missing parts", () => {
  assert.deepEqual(recipeErrors(valid), []);
  assert.equal(recipeErrors({ ...valid, ingredients: [] }).length, 1);
  assert.equal(recipeErrors({ ...valid, steps: ["  "] }).length, 1);
  assert.equal(recipeErrors({ ...valid, id: "a b" }).length, 1);
  assert.equal(recipeErrors({ ...valid, tags: "x" }).length, 1);
});

test("listErrors catches duplicate ids", () => {
  assert.deepEqual(listErrors([valid]), []);
  assert.equal(listErrors([valid, { ...valid }]).length, 1);
  assert.equal(listErrors({}).length, 1);
});

test("applyChange add / edit / delete", () => {
  const add = applyChange([valid], { type: "add", recipe: { title: "עוגה", ingredients: ["x"], steps: ["y"] } });
  assert.equal(add.savedId, "עוגה");
  assert.equal(add.next.length, 2);
  assert.equal(Object.keys(add.next[1])[0], "id"); // id first keeps recipes.json readable
  const withStrayId = applyChange([valid], { type: "add", recipe: { id: undefined, title: "ב", ingredients: ["x"], steps: ["y"] } });
  assert.equal(withStrayId.savedId, "ב");
  assert.deepEqual(listErrors(add.next), []);

  const edit = applyChange(add.next, { type: "edit", id: "a", recipe: { ...valid, title: "חדש" } });
  assert.equal(edit.next.find((r) => r.id === "a").title, "חדש");
  assert.equal(edit.next.length, 2);

  const del = applyChange(edit.next, { type: "delete", id: "a" });
  assert.deepEqual(del.next.map((r) => r.id), ["עוגה"]);
  assert.equal(del.savedId, null);
});

test("base64 round-trips Hebrew text", () => {
  const s = "שקשוקה 🍳 with eggs";
  assert.equal(decodeUtf8Base64(encodeUtf8Base64(s)), s);
});

// --- Simulated GitHub contents API ---
function fakeGitHub(initial) {
  const state = { content: encodeUtf8Base64(JSON.stringify(initial)), sha: "v1", puts: [] };
  globalThis.fetch = async (url, opts = {}) => {
    const reply = (status, body) => ({ ok: status < 300, status, statusText: "", json: async () => body });
    if (opts.headers?.Authorization !== "Bearer good") return reply(401, { message: "Bad credentials" });
    if (!opts.method || opts.method === "GET") return reply(200, { content: state.content, sha: state.sha });
    const body = JSON.parse(opts.body);
    if (body.sha !== state.sha) return reply(409, { message: "conflict" });
    state.puts.push(body);
    state.content = body.content;
    state.sha = `v${state.puts.length + 1}`;
    return reply(200, { content: { sha: state.sha } });
  };
  return state;
}

test("readRecipes / writeRecipes against simulated GitHub", async () => {
  const gh = fakeGitHub([valid]);
  const { recipes, sha } = await readRecipes("good");
  assert.deepEqual(recipes, [valid]);
  const { next, message } = applyChange(recipes, { type: "add", recipe: { title: "פשטידה", ingredients: ["ביצים"], steps: ["לערבב"] } });
  await writeRecipes("good", next, sha, message);
  assert.equal(gh.puts[0].branch, "main");
  assert.equal(gh.puts[0].message, "הוספת מתכון: פשטידה");
  const after = await readRecipes("good");
  assert.equal(after.recipes[1].title, "פשטידה");
  assert.equal(after.sha, "v2");
});

test("stale sha is rejected with status 409; bad token with 401", async () => {
  fakeGitHub([valid]);
  await assert.rejects(writeRecipes("good", [valid], "old", "m"), (e) => e instanceof GitHubError && e.status === 409);
  await assert.rejects(readRecipes("bad"), (e) => e.status === 401);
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
