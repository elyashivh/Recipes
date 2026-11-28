// המתכונים של המשפחה — static recipe site.
// Everyone can read. The owner can add/edit/delete from the site after
// saving a GitHub token on the admin page (#/admin); saves commit
// recipes.json to the repo, which redeploys the site for everyone.

import { readRecipes, writeRecipes, checkToken, GitHubError } from "./github.js";
import { recipeErrors, listErrors, applyChange } from "./recipe-rules.js";

const app = document.getElementById("app");
const headerActions = document.getElementById("header-actions");
const TOKEN_KEY = "recipes.githubToken";

let recipes = [];
let query = "";
let flash = null; // {text, kind} shown once on the next page

const tokenStore = {
  get() {
    try { return localStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
  },
  set(v) {
    try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch {}
  },
};
let token = tokenStore.get();
const isOwner = () => Boolean(token);

// ---------- helpers ----------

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

const enc = encodeURIComponent;
const sortByTitle = (list) => list.slice().sort((a, b) => a.title.localeCompare(b.title, "he"));
const findRecipe = (id) => recipes.find((r) => r.id === id);

function setFlash(text, kind = "ok") { flash = { text, kind }; }
function takeFlash() {
  if (!flash) return null;
  const node = el("p", { class: `flash flash-${flash.kind}`, role: "status", text: flash.text });
  flash = null;
  return node;
}

function errorMessage(err) {
  if (err instanceof GitHubError) {
    if (err.status === 401) return "המפתח לא תקין או שפג תוקפו. עדכנו אותו בעמוד כניסת המנהל.";
    if (err.status === 403 || err.status === 404) return "למפתח אין הרשאה לכתוב למאגר. ודאו שניתנה לו הרשאת Contents: Read and write למאגר Recipes.";
    if (err.status === 409) return "הקובץ השתנה במקביל. נסו לשמור שוב.";
    return `שגיאה מ-GitHub (${err.status}): ${err.message}`;
  }
  if (err instanceof TypeError) return "אין חיבור לאינטרנט. בדקו את החיבור ונסו שוב.";
  return err.message || "משהו השתבש. נסו שוב.";
}

// ---------- data ----------

async function loadPublic() {
  const res = await fetch("recipes.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

// The owner reads straight from GitHub so new recipes show up before the deploy finishes.
async function loadRecipes() {
  if (isOwner()) {
    try {
      recipes = sortByTitle((await readRecipes(token)).recipes);
      return;
    } catch (err) {
      setFlash(errorMessage(err), "error");
    }
  }
  recipes = sortByTitle(await loadPublic());
}

// Read the latest file, apply the change, write it back (retry if someone saved in between).
async function commit(change) {
  for (let attempt = 0; ; attempt++) {
    const { recipes: remote, sha } = await readRecipes(token);
    const { next, savedId, message } = applyChange(remote, change);
    const problems = listErrors(next);
    if (problems.length) throw new Error(problems.join("\n"));
    try {
      await writeRecipes(token, next, sha, message);
      recipes = sortByTitle(next);
      return savedId;
    } catch (err) {
      if (err instanceof GitHubError && err.status === 409 && attempt < 2) continue;
      throw err;
    }
  }
}

// ---------- pages ----------

function renderHeader() {
  if (isOwner()) headerActions.replaceChildren(el("a", { class: "btn btn-primary btn-small", href: "#/new", text: "+ מתכון חדש" }));
  else headerActions.replaceChildren();
}

function matches(r, q) {
  if (!q) return true;
  const hay = [r.title, r.description, r.from, ...(r.tags || []), ...(r.ingredients || [])].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

function renderList() {
  document.title = "המתכונים של המשפחה";
  const list = el("ul", { class: "recipe-list" });

  const fill = () => {
    const shown = recipes.filter((r) => matches(r, query));
    list.replaceChildren(
      ...shown.map((r) =>
        el("li", {},
          el("a", { class: "recipe-card", href: `#/recipe/${enc(r.id)}` },
            el("h2", { dir: "auto", text: r.title }),
            r.description ? el("p", { class: "muted", dir: "auto", text: r.description }) : null,
            r.tags?.length ? el("div", { class: "tags" }, r.tags.map((t) => el("span", { class: "tag", text: t }))) : null
          )
        )
      )
    );
    if (!shown.length) {
      list.append(el("li", { class: "empty muted", text: recipes.length ? "לא נמצאו מתכונים מתאימים." : "עדיין אין מתכונים." }));
    }
  };

  const search = el("input", {
    class: "search",
    type: "search",
    placeholder: recipes.length === 1 ? "חיפוש מתכון…" : `חיפוש מתוך ${recipes.length} מתכונים…`,
    "aria-label": "חיפוש מתכונים",
    value: query,
    oninput: (e) => { query = e.target.value; fill(); },
  });

  fill();
  app.replaceChildren(...[takeFlash(), search, list].filter(Boolean));
}

function renderNotFound() {
  app.replaceChildren(
    el("a", { class: "back", href: "#/", text: "→ לכל המתכונים" }),
    el("p", { class: "empty muted", text: "המתכון לא נמצא." })
  );
}

function renderRecipe(id) {
  const r = findRecipe(id);
  if (!r) return renderNotFound();
  document.title = `${r.title} · המתכונים של המשפחה`;

  const meta = [
    r.servings && `מנות: ${r.servings}`,
    r.time && `זמן הכנה: ${r.time}`,
    r.from && `מאת: ${r.from}`,
  ].filter(Boolean);

  app.replaceChildren(
    ...[
      takeFlash(),
      el("div", { class: "top-row" },
        el("a", { class: "back", href: "#/", text: "→ לכל המתכונים" }),
        isOwner() ? el("a", { class: "btn btn-small", href: `#/edit/${enc(r.id)}`, text: "עריכה" }) : null
      ),
      el("article", { class: "recipe" },
        el("h1", { dir: "auto", text: r.title }),
        r.description ? el("p", { class: "muted", dir: "auto", text: r.description }) : null,
        meta.length ? el("div", { class: "meta muted" }, meta.map((m) => el("span", { text: m }))) : null,
        r.tags?.length ? el("div", { class: "tags" }, r.tags.map((t) => el("span", { class: "tag", text: t }))) : null,

        el("section", { class: "section" },
          el("h2", { text: "מצרכים" }),
          el("ul", { class: "ingredients" },
            r.ingredients.map((item) =>
              el("li", {}, el("label", {}, el("input", { type: "checkbox" }), el("span", { dir: "auto", text: item })))
            )
          )
        ),

        el("section", { class: "section" },
          el("h2", { text: "אופן ההכנה" }),
          el("ol", { class: "steps" }, r.steps.map((s) => el("li", { dir: "auto", text: s })))
        ),

        r.notes
          ? el("section", { class: "section" }, el("h2", { text: "הערות" }), el("p", { class: "notes", dir: "auto", text: r.notes }))
          : null
      ),
    ].filter(Boolean)
  );
  window.scrollTo(0, 0);
}

function field(name, label, { value = "", multiline = false, rows = 4, hint, required, dir = "auto", type = "text" } = {}) {
  const id = `f-${name}`;
  const input = multiline
    ? el("textarea", { id, name, rows, dir })
    : el("input", { id, name, type, dir, autocomplete: "off" });
  input.value = value || "";
  return el("div", { class: "field" },
    el("label", { for: id, text: required ? `${label} *` : label }),
    hint ? el("p", { class: "hint muted", id: `${id}-hint`, text: hint }) : null,
    input
  );
}

function renderForm(existing) {
  if (!isOwner()) {
    setFlash("כדי להוסיף מתכונים צריך קודם להיכנס כמנהל.", "error");
    location.hash = "#/admin";
    return;
  }
  const r = existing || {};
  document.title = existing ? `עריכת ${r.title}` : "מתכון חדש";

  const form = el("form", { class: "recipe-form", novalidate: true },
    field("title", "שם המתכון", { value: r.title, required: true }),
    field("description", "תיאור קצר", { value: r.description }),
    el("div", { class: "field-row" },
      field("servings", "מנות", { value: r.servings }),
      field("time", "זמן הכנה", { value: r.time })
    ),
    field("from", "מאת (ממי המתכון)", { value: r.from }),
    field("ingredients", "מצרכים", { value: (r.ingredients || []).join("\n"), multiline: true, rows: 8, hint: "מצרך אחד בכל שורה", required: true }),
    field("steps", "אופן ההכנה", { value: (r.steps || []).join("\n"), multiline: true, rows: 10, hint: "שלב אחד בכל שורה", required: true }),
    field("tags", "תגיות", { value: (r.tags || []).join(", "), hint: "מופרדות בפסיק, למשל: קינוח, חלבי" }),
    field("notes", "הערות", { value: r.notes, multiline: true, rows: 3 })
  );

  const errorBox = el("p", { class: "flash flash-error", role: "alert", hidden: true });
  const saveBtn = el("button", { class: "btn btn-primary", type: "submit", text: existing ? "שמירת שינויים" : "הוספת המתכון" });
  const cancel = el("a", { class: "btn", href: existing ? `#/recipe/${enc(r.id)}` : "#/", text: "ביטול" });
  const actions = el("div", { class: "form-actions" }, saveBtn, cancel);
  const buttons = [saveBtn];

  const showError = (msg) => { errorBox.textContent = msg; errorBox.hidden = false; errorBox.scrollIntoView({ block: "center", behavior: "smooth" }); };

  async function run(change, btn, busyText) {
    const label = btn.textContent;
    buttons.forEach((b) => (b.disabled = true));
    btn.textContent = busyText;
    errorBox.hidden = true;
    try {
      const savedId = await commit(change);
      setFlash(
        change.type === "delete"
          ? "המתכון נמחק. השינוי יגיע לכל המשפחה תוך דקה-שתיים."
          : "המתכון נשמר! הוא יופיע אצל כל המשפחה תוך דקה-שתיים."
      );
      location.hash = savedId ? `#/recipe/${enc(savedId)}` : "#/";
    } catch (err) {
      showError(errorMessage(err));
      buttons.forEach((b) => (b.disabled = false));
      btn.textContent = label;
    }
  }

  if (existing) {
    let armed = false;
    const delBtn = el("button", { class: "btn btn-danger", type: "button", text: "מחיקת המתכון" });
    delBtn.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        delBtn.textContent = "בטוח? לחצו שוב כדי למחוק";
        return;
      }
      run({ type: "delete", id: r.id }, delBtn, "מוחק…");
    });
    buttons.push(delBtn);
    actions.append(delBtn);
  }

  const lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  const val = (n) => form.elements[n].value.trim();

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const recipe = { title: val("title"), ingredients: lines(val("ingredients")), steps: lines(val("steps")) };
    for (const k of ["description", "servings", "time", "from", "notes"]) if (val(k)) recipe[k] = val(k);
    const tags = val("tags").split(/[,،]/).map((t) => t.trim()).filter(Boolean);
    if (tags.length) recipe.tags = tags;

    const problems = recipeErrors({ id: "check", ...recipe });
    if (problems.length) return showError(problems.join(" · "));
    run(existing ? { type: "edit", id: r.id, recipe } : { type: "add", recipe }, saveBtn, "שומר…");
  });

  form.append(errorBox, actions);
  app.replaceChildren(
    el("a", { class: "back", href: existing ? `#/recipe/${enc(r.id)}` : "#/", text: "→ חזרה" }),
    el("h1", { class: "page-title", text: existing ? "עריכת מתכון" : "מתכון חדש" }),
    form
  );
  window.scrollTo(0, 0);
  form.elements.title.focus({ preventScroll: true });
}

function renderAdmin() {
  document.title = "כניסת מנהל";
  const header = [takeFlash(), el("a", { class: "back", href: "#/", text: "→ לכל המתכונים" }), el("h1", { class: "page-title", text: "כניסת מנהל" })];

  if (isOwner()) {
    const status = el("p", { class: "muted", text: "בודק את המפתח…" });
    checkToken(token).then(
      () => { status.textContent = "✓ המפתח תקין. אפשר להוסיף, לערוך ולמחוק מתכונים."; },
      (err) => { status.textContent = errorMessage(err); status.className = "flash flash-error"; }
    );
    const logout = el("button", { class: "btn", type: "button", text: "יציאה ממצב מנהל" });
    logout.addEventListener("click", async () => {
      token = "";
      tokenStore.set("");
      try { await loadRecipes(); } catch {}
      setFlash("יצאת ממצב מנהל.");
      location.hash = "#/";
    });
    app.replaceChildren(...header.filter(Boolean),
      el("p", { text: "את/ה במצב מנהל בדפדפן הזה." }), status,
      el("div", { class: "form-actions" }, el("a", { class: "btn btn-primary", href: "#/new", text: "+ מתכון חדש" }), logout)
    );
    return;
  }

  const form = el("form", { class: "recipe-form", novalidate: true },
    field("token", "מפתח GitHub", { type: "password", dir: "ltr", required: true })
  );
  const errorBox = el("p", { class: "flash flash-error", role: "alert", hidden: true });
  const submit = el("button", { class: "btn btn-primary", type: "submit", text: "כניסה" });
  form.append(errorBox, el("div", { class: "form-actions" }, submit));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const value = form.elements.token.value.trim();
    if (!value) { errorBox.textContent = "הדביקו את המפתח."; errorBox.hidden = false; return; }
    submit.disabled = true;
    submit.textContent = "בודק…";
    errorBox.hidden = true;
    try {
      await checkToken(value);
      token = value;
      tokenStore.set(value);
      await loadRecipes();
      setFlash("נכנסת במצב מנהל. עכשיו אפשר להוסיף מתכונים.");
      location.hash = "#/";
    } catch (err) {
      errorBox.textContent = errorMessage(err);
      errorBox.hidden = false;
      submit.disabled = false;
      submit.textContent = "כניסה";
    }
  });

  const tokenLink = el("a", { href: "https://github.com/settings/personal-access-tokens/new", target: "_blank", rel: "noopener", text: "יצירת מפתח ב-GitHub" });
  app.replaceChildren(...header.filter(Boolean),
    el("p", { text: "רק בעל/ת האתר יכול/ה להוסיף ולערוך מתכונים. הכניסה דורשת מפתח GitHub אישי, שנשמר רק בדפדפן הזה (צריך לעשות את זה פעם אחת בכל מכשיר)." }),
    el("ol", { class: "how-to" },
      el("li", {}, "פתחו את ", tokenLink, "."),
      el("li", { text: "תנו לו שם (למשל \"אתר מתכונים\") ובחרו תוקף." }),
      el("li", {}, "תחת ", el("b", { dir: "ltr", text: "Repository access" }), " בחרו ", el("b", { dir: "ltr", text: "Only select repositories" }), " ואז ", el("b", { dir: "ltr", text: "Recipes" }), "."),
      el("li", {}, "תחת ", el("b", { dir: "ltr", text: "Permissions" }), " הוסיפו ", el("b", { dir: "ltr", text: "Contents" }), " ובחרו ", el("b", { dir: "ltr", text: "Read and write" }), "."),
      el("li", {}, "לחצו ", el("b", { dir: "ltr", text: "Generate token" }), ", העתיקו את המפתח והדביקו אותו כאן.")
    ),
    form
  );
}

// ---------- router ----------

function route() {
  renderHeader();
  const h = location.hash;
  let m;
  try {
    if ((m = h.match(/^#\/recipe\/(.+)$/))) return renderRecipe(decodeURIComponent(m[1]));
    if ((m = h.match(/^#\/edit\/(.+)$/))) {
      const r = findRecipe(decodeURIComponent(m[1]));
      return r ? renderForm(r) : renderNotFound();
    }
  } catch {
    return renderNotFound();
  }
  if (h === "#/new") return renderForm(null);
  if (h === "#/admin") return renderAdmin();
  renderList();
}

async function start() {
  try {
    await loadRecipes();
  } catch {
    app.replaceChildren(el("p", { class: "empty muted", text: "לא הצלחנו לטעון את המתכונים. נסו לרענן את הדף." }));
    return;
  }
  window.addEventListener("hashchange", route);
  route();
}

start();
