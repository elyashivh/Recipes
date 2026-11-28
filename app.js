// Family Recipes — a static, read-only recipe site.
// Recipes live in recipes.json; see README.md for how to add one.

const app = document.getElementById("app");
let recipes = [];
let query = "";

// Build DOM nodes safely (all recipe text goes in via textContent).
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

// Hebrew/Arabic text gets right-to-left layout automatically.
const isRtl = (s) => /[֐-ࣿ]/.test(s || "");

function matches(r, q) {
  if (!q) return true;
  const hay = [r.title, r.description, ...(r.tags || []), ...(r.ingredients || [])]
    .join(" ")
    .toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function renderList() {
  document.title = "Family Recipes";
  const list = el("ul", { class: "recipe-list" });

  const fill = () => {
    list.replaceChildren();
    const shown = recipes.filter((r) => matches(r, query));
    for (const r of shown) {
      list.append(
        el("li", {},
          el("a", { class: "recipe-card", href: `#/recipe/${encodeURIComponent(r.id)}`, dir: isRtl(r.title) ? "rtl" : null },
            el("h2", { text: r.title }),
            r.description ? el("p", { class: "muted", text: r.description }) : null,
            r.tags?.length ? el("div", { class: "tags" }, r.tags.map((t) => el("span", { class: "tag", text: t }))) : null
          )
        )
      );
    }
    if (!shown.length) {
      list.append(el("li", { class: "empty muted", text: recipes.length ? "No recipes match your search." : "No recipes yet." }));
    }
  };

  const search = el("input", {
    class: "search",
    type: "search",
    placeholder: `Search ${recipes.length} recipe${recipes.length === 1 ? "" : "s"}…`,
    "aria-label": "Search recipes",
    value: query,
    oninput: (e) => { query = e.target.value; fill(); },
  });

  fill();
  app.replaceChildren(search, list);
}

function renderRecipe(id) {
  const r = recipes.find((x) => x.id === id);
  if (!r) {
    app.replaceChildren(
      el("a", { class: "back", href: "#/", text: "← All recipes" }),
      el("p", { class: "empty muted", text: "That recipe wasn't found." })
    );
    return;
  }
  document.title = `${r.title} · Family Recipes`;
  const rtl = isRtl(r.title);

  const meta = [
    r.servings && `Serves ${r.servings}`,
    r.time && `Time: ${r.time}`,
    r.from && `From ${r.from}`,
  ].filter(Boolean);

  app.replaceChildren(
    el("a", { class: "back", href: "#/", text: "← All recipes" }),
    el("article", { class: "recipe", dir: rtl ? "rtl" : null },
      el("h1", { text: r.title }),
      r.description ? el("p", { class: "muted", text: r.description }) : null,
      meta.length ? el("div", { class: "meta muted" }, meta.map((m) => el("span", { text: m }))) : null,

      el("section", { class: "section" },
        el("h2", { text: rtl ? "מצרכים" : "Ingredients" }),
        el("ul", { class: "ingredients" },
          r.ingredients.map((item) =>
            el("li", {}, el("label", {}, el("input", { type: "checkbox" }), el("span", { text: item })))
          )
        )
      ),

      el("section", { class: "section" },
        el("h2", { text: rtl ? "אופן ההכנה" : "Preparation" }),
        el("ol", { class: "steps", dir: rtl ? "rtl" : null }, r.steps.map((s) => el("li", { text: s })))
      ),

      r.notes
        ? el("section", { class: "section" },
            el("h2", { text: rtl ? "הערות" : "Notes" }),
            el("p", { class: "notes", text: r.notes })
          )
        : null
    )
  );
  window.scrollTo(0, 0);
}

function route() {
  const m = location.hash.match(/^#\/recipe\/(.+)$/);
  if (m) renderRecipe(decodeURIComponent(m[1]));
  else renderList();
}

async function start() {
  try {
    const res = await fetch("recipes.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    recipes = await res.json();
    recipes.sort((a, b) => a.title.localeCompare(b.title));
  } catch (err) {
    app.replaceChildren(el("p", { class: "empty muted", text: "Couldn't load recipes. Please refresh the page." }));
    return;
  }
  window.addEventListener("hashchange", route);
  route();
}

start();
