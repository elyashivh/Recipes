// ספר המתכונים המשפחתי — the app's screens.
// start({data, config}) is called by main.js (real Supabase) or by tests (in-memory fake).

import { formatIngredient, parseIngredientLine, parseIngredientText, parseStepText, splitLines } from "./ingredients.js";
import {
  DIFFICULTY, ROLE, LIMITS, draftErrors, toOptionalInt, parseTags, totalMinutes, formatMinutes, matchesQuery, sortRecipes,
} from "./recipe-rules.js";
import { OfflineError, parseFamilyLink } from "./data.js";

const app = document.getElementById("app");
const nav = document.getElementById("nav");
const banner = document.getElementById("banner");
const toastBox = document.getElementById("toast");

const S = {
  data: null, config: {}, user: null, me: null,
  family: { name: "" }, members: [], categories: [], recipes: [],
  offline: false, booted: false,
  viewed: new Set(), checked: {}, tab: "ingredients",
  search: { q: "", category: "", author: "", tag: "" },
  wiz: null,
};

// ================= helpers =================

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "style" && typeof v === "object") for (const [p, val] of Object.entries(v)) node.style.setProperty(p, val);
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "value") node.value = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) node.append(c);
  return node;
}

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

let toastTimer;
function toast(text, kind = "ok") {
  toastBox.textContent = text;
  toastBox.className = `toast toast-${kind}`;
  toastBox.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastBox.hidden = true), kind === "error" ? 6000 : 3500);
}

// Run an action from a button: disable it while working, report errors.
async function act(btn, busyText, fn) {
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; if (busyText) btn.textContent = busyText; }
  try {
    return await fn();
  } catch (e) {
    toast(e.message || "משהו השתבש. נסו שוב.", "error");
    return undefined;
  } finally {
    if (btn?.isConnected) { btn.disabled = false; btn.textContent = label; }
  }
}

const go = (hash) => { location.hash = hash; };
const canWrite = () => S.me && (S.me.role === "admin" || S.me.role === "member");
const isAdmin = () => S.me?.role === "admin";
const memberName = (id) => S.members.find((m) => m.user_id === id)?.display_name || "חבר/ה לשעבר";
const catById = (id) => S.categories.find((c) => c.id === id);
const visibleCategories = () => S.categories.filter((c) => !c.hidden).sort((a, b) => a.sort - b.sort || a.id - b.id);
const inCategory = (r, id) => r.category_id === id || r.secondary_category_id === id;
const recipeById = (id) => S.recipes.find((r) => r.id === id);
const formatDate = (iso) => new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });

function pageHeader(title, { back, actions } = {}) {
  return el("div", { class: "page-head" },
    back ? el("a", { class: "back", href: back.href, text: `→ ${back.text}` }) : null,
    el("div", { class: "page-title-row" }, el("h1", { class: "page-title", dir: "auto", text: title }), actions || null)
  );
}

function setScreen(...nodes) {
  app.replaceChildren(...nodes.flat().filter(Boolean));
}

// ================= start / sign-in =================

export async function start({ data, config }) {
  S.data = data;
  S.config = config || {};
  captureJoinCode();
  if (!data) return renderNotConfigured();

  const authError = readAuthErrorFromUrl();
  let user = null;
  try {
    user = await data.getUser();
  } catch {}
  cleanAuthHash();
  if (authError) toast(authError, "error");
  if (!user) {
    const code = store.get("recipes.joinCode");
    return code ? renderLinkJoin(code) : renderLogin();
  }
  S.user = user;
  data.onSignOut(() => location.reload());
  await enterFamily();
}

function captureJoinCode() {
  const params = new URLSearchParams(location.search);
  const code = params.get("join");
  if (code) {
    store.set("recipes.joinCode", code.toUpperCase());
    params.delete("join");
    const qs = params.toString();
    history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
  }
}

function readAuthErrorFromUrl() {
  const h = new URLSearchParams(location.hash.slice(1));
  const q = new URLSearchParams(location.search);
  const desc = h.get("error_description") || q.get("error_description");
  if (!desc) return null;
  return /expired|invalid/i.test(desc) ? "קישור הכניסה פג תוקף או כבר נוצל. בקשו קישור חדש." : desc.replace(/\+/g, " ");
}

function cleanAuthHash() {
  if (/access_token|error_description|refresh_token/.test(location.hash) || /error_description/.test(location.search)) {
    history.replaceState(null, "", location.pathname + "#/");
  }
}

function renderNotConfigured() {
  nav.hidden = true;
  setScreen(
    el("div", { class: "welcome" },
      el("div", { class: "welcome-icon", text: "🍲" }),
      el("h1", { text: "ספר המתכונים המשפחתי" }),
      el("p", { text: "האתר בהקמה ועדיין לא חובר למסד הנתונים." }),
      el("p", { class: "muted", text: "למנהל/ת האתר: מלאו את פרטי Supabase בקובץ config.js (ההוראות ב-README)." })
    )
  );
}

// Opened from the family link: the name the admin set, no email or password. The browser remembers them afterwards.
function renderLinkJoin(code) {
  nav.hidden = true;
  const form = el("form", { class: "stack", novalidate: true },
    el("label", { class: "field" },
      el("span", { text: "השם שקיבלת ממנהל/ת המשפחה *" }),
      el("span", { class: "hint", text: "כותבים אותו בדיוק כמו שקיבלתם, למשל \"סבתא רחל\"" }),
      el("input", { name: "name", maxlength: "40", autocomplete: "off", required: true })),
    el("button", { class: "btn btn-primary btn-block", type: "submit", text: "כניסה לספר המתכונים" })
  );
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) return toast("כתבו את השם שקיבלתם.", "error");
    act(form.querySelector("button"), "נכנס…", async () => {
      // One sign-in per browser: a second try with another name reuses it (and its count of wrong tries).
      if (!S.user) {
        await S.data.signInWithFamilyLink();
        S.user = await S.data.getUser();
        if (!S.user) throw new Error("הכניסה לא הצליחה. נסו שוב.");
        S.data.onSignOut(() => location.reload());
      }
      try {
        await S.data.joinFamily(code, name);
      } catch (err) {
        if (err.reason !== "name") {
          store.set("recipes.joinCode", null);
          renderJoin(true);
        }
        throw err;
      }
      store.set("recipes.joinCode", null);
      await enterFamily();
    });
  });
  const other = el("button", { class: "btn btn-link", type: "button", text: "יש לי שם וסיסמה / כניסה עם מייל" });
  other.addEventListener("click", () => renderLogin({ step: "email", showPassword: true }));
  setScreen(el("div", { class: "welcome welcome-form link-join" },
    el("div", { class: "welcome-icon", text: "🍲" }),
    el("h1", { text: "הוזמנת לספר המתכונים!" }),
    el("p", { text: "כתבו את השם שמנהל/ת המשפחה הגדיר/ה לך, וזהו. אין צורך במייל או בסיסמה." }),
    form,
    el("p", { class: "muted small", text: "בפעם הבאה הטלפון כבר יזכור אותך. אם תתנתקו, בקשו ממנהל/ת המשפחה \"כניסה מחדש\"." }),
    other));
  form.elements.name.focus();
}

function renderLogin(stage = { step: "email" }) {
  nav.hidden = true;
  const box = el("div", { class: "welcome" },
    el("div", { class: "welcome-icon", text: "🍲" }),
    el("h1", { text: "ספר המתכונים המשפחתי" }),
    el("p", { class: "muted", text: "הכניסה לבני המשפחה בלבד." })
  );

  if (stage.step === "email") {
    // Main way in: the family link the admin sent (by email or WhatsApp). Pasting it here helps in the
    // home-screen app, which doesn't share the browser's sign-in.
    const linkInput = el("input", { name: "familylink", dir: "ltr", inputmode: "url", autocomplete: "off", placeholder: "https://…?join=…" });
    const linkForm = el("form", { class: "stack family-link-form", novalidate: true },
      el("p", { text: "נכנסים עם הקישור שמנהל/ת המשפחה שולח/ת במייל. פשוט לוחצים עליו." }),
      el("label", { class: "field" },
        el("span", { text: "או מדביקים כאן את הקישור (או את קוד המשפחה)" }), linkInput),
      el("button", { class: "btn btn-primary btn-block", type: "submit", text: "כניסה עם הקישור" })
    );
    linkForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const code = parseFamilyLink(linkInput.value);
      if (!code) return toast("זה לא נראה כמו קישור המשפחה. העתיקו את כל הקישור מהמייל.", "error");
      store.set("recipes.joinCode", code);
      renderLinkJoin(code);
    });
    box.append(linkForm);

    // Older ways in: the name and password the admin created, or email. Kept for people who already use them.
    const pw = el("form", { class: "stack login-form", novalidate: true },
      el("label", { class: "field" },
        el("span", { text: "שם" }),
        el("input", { name: "login", dir: "auto", autocomplete: "username", autocapitalize: "off", required: true })),
      el("label", { class: "field" },
        el("span", { text: "סיסמה" }),
        el("input", { name: "password", type: "password", dir: "ltr", autocomplete: "current-password", required: true })),
      el("button", { class: "btn btn-primary btn-block", type: "submit", text: "כניסה" })
    );
    pw.addEventListener("submit", (e) => {
      e.preventDefault();
      const login = pw.elements.login.value.trim();
      const password = pw.elements.password.value;
      if (!login || !password) return toast("כתבו שם וסיסמה.", "error");
      act(pw.querySelector("button"), "נכנס…", async () => {
        await S.data.signInWithPassword(login, password);
        S.user = await S.data.getUser();
        S.data.onSignOut(() => location.reload());
        await enterFamily();
      });
    });
    box.append(el("details", { class: "paste password-login", open: stage.showPassword || null },
      el("summary", { text: "כניסה עם שם וסיסמה" }),
      pw, el("p", { class: "muted small", text: "את השם והסיסמה מקבלים ממנהל/ת המשפחה." })));

    // Email sign-in (used by the admin), tucked away.
    const emailBox = el("details", { class: "paste email-login", open: stage.showEmail || null },
      el("summary", { text: "כניסה עם מייל" }));
    box.append(emailBox);
    if (S.config.googleSignIn) {
      const g = el("button", { class: "btn btn-block btn-google", type: "button", text: "כניסה עם Google" });
      g.addEventListener("click", () => act(g, "מעביר…", () => S.data.signInWithGoogle(location.origin + location.pathname)));
      emailBox.append(g, el("div", { class: "divider", text: "או" }));
    }
    const form = el("form", { class: "stack", novalidate: true },
      el("label", { class: "field" },
        el("span", { text: "כתובת המייל שלך" }),
        el("input", { type: "email", name: "email", dir: "ltr", autocomplete: "email", inputmode: "email", required: true, value: stage.email || "" })
      ),
      el("button", { class: "btn btn-primary btn-block", type: "submit", text: S.config.emailCodes ? "שלחו לי קוד כניסה" : "שלחו לי קישור כניסה" })
    );
    const paste = S.config.emailCodes ? null : pasteLinkForm(isInstalledApp());
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = form.elements.email.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) return toast("כתבו כתובת מייל תקינה.", "error");
      act(form.querySelector("button"), "שולח…", async () => {
        try {
          await S.data.sendEmailCode(email, location.origin + location.pathname);
        } catch (err) {
          // Free email allows only a few emails an hour: a link from an earlier email still works.
          if (paste && /יותר מדי/.test(err.message)) {
            paste.open = true;
            throw new Error("נשלחו יותר מדי מיילים בשעה האחרונה. אם יש לך קישור ממייל קודם — הדביקו אותו למטה. אחרת נסו שוב בעוד שעה.");
          }
          throw err;
        }
        renderLogin({ step: "code", email });
      });
    });
    emailBox.append(form, el("p", { class: "muted small", text: S.config.emailCodes ? "נשלח אליך מייל עם קישור וקוד כניסה." : "נשלח אליך מייל עם קישור כניסה." }));
    if (paste) emailBox.append(paste);
  } else if (!S.config.emailCodes) {
    const again = el("button", { class: "btn btn-link", type: "button", text: "לא קיבלתי מייל / מייל אחר" });
    again.addEventListener("click", () => renderLogin({ step: "email", email: stage.email, showEmail: true }));
    box.append(
      el("div", { class: "stack" },
        el("div", { class: "welcome-icon", text: "📧" }),
        el("p", {}, "שלחנו מייל אל ", el("b", { dir: "ltr", text: stage.email }), "."),
        isInstalledApp()
          ? el("p", { text: "כדי להתחבר כאן באפליקציה: במייל, לחצו לחיצה ארוכה על הקישור (Sign in / Confirm), בחרו \"העתקה\", והדביקו אותו למטה." })
          : el("p", { text: "פתחו אותו ולחצו על הקישור (Sign in / Confirm) — הוא יחזיר אותך לכאן, מחובר/ת." }),
        el("p", { class: "muted small", text: "המייל באנגלית ומגיע מ-Supabase. לא מוצאים? בדקו בתיקיית הספאם." })
      ),
      pasteLinkForm(isInstalledApp()),
      again
    );
  } else {
    const form = el("form", { class: "stack", novalidate: true },
      el("p", {}, "שלחנו מייל אל ", el("b", { dir: "ltr", text: stage.email }), "."),
      el("p", { text: "לחצו על הקישור במייל, או הקלידו כאן את הקוד שבו:" }),
      el("label", { class: "field" },
        el("span", { text: "קוד מהמייל" }),
        el("input", { name: "code", dir: "ltr", inputmode: "numeric", autocomplete: "one-time-code", class: "code-input", maxlength: "10" })
      ),
      el("button", { class: "btn btn-primary btn-block", type: "submit", text: "כניסה" })
    );
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const code = form.elements.code.value.replace(/\s/g, "");
      if (!/^\d{6,10}$/.test(code)) return toast("הקוד הוא מספר בן 6 ספרות לפחות.", "error");
      act(form.querySelector("button"), "נכנס…", async () => {
        await S.data.verifyEmailCode(stage.email, code);
        S.user = await S.data.getUser();
        await enterFamily();
      });
    });
    const again = el("button", { class: "btn btn-link", type: "button", text: "לא קיבלתי מייל / מייל אחר" });
    again.addEventListener("click", () => renderLogin({ step: "email", email: stage.email, showEmail: true }));
    box.append(form, again);
  }
  setScreen(box);
  box.querySelector("input")?.focus();
}

// Opened from the phone's home screen (its sign-in is separate from the regular browser's).
function isInstalledApp() {
  return Boolean(navigator.standalone || window.matchMedia?.("(display-mode: standalone)").matches);
}

// Sign in by pasting the link from the email, so the sign-in lands in this app/browser.
function pasteLinkForm(open) {
  const input = el("input", { name: "link", dir: "ltr", inputmode: "url", autocomplete: "off", placeholder: "https://…supabase.co/auth/v1/verify?…" });
  const btn = el("button", { class: "btn btn-primary btn-block", type: "submit", text: "כניסה עם הקישור" });
  const form = el("form", { class: "stack", novalidate: true },
    el("label", { class: "field" }, el("span", { text: "הדביקו כאן את הקישור מהמייל" }), input), btn);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!input.value.trim()) return toast("הדביקו את הקישור מהמייל.", "error");
    act(btn, "נכנס…", async () => {
      await S.data.verifyEmailLink(input.value);
      S.user = await S.data.getUser();
      if (!S.user) throw new Error("הכניסה לא הצליחה. בקשו קישור חדש.");
      S.data.onSignOut(() => location.reload());
      await enterFamily();
    });
  });
  return el("details", { class: "paste paste-link", open: open || null },
    el("summary", { text: "יש לך כבר קישור כניסה מהמייל? הדביקו אותו כאן" }), form);
}

async function enterFamily() {
  let status;
  try {
    status = await S.data.familyStatus();
  } catch (e) {
    if (e instanceof OfflineError && loadCache()) {
      S.offline = true;
      return boot();
    }
    return renderFatal(e);
  }
  if (!status.role) return renderJoin(status.family_exists);
  try {
    await refresh();
  } catch (e) {
    return renderFatal(e);
  }
  boot();
}

function renderFatal(e) {
  nav.hidden = true;
  const retry = el("button", { class: "btn btn-primary", type: "button", text: "נסו שוב", onclick: () => location.reload() });
  setScreen(el("div", { class: "welcome" }, el("h1", { text: "משהו השתבש" }), el("p", { text: e.message }), retry));
}

function renderJoin(familyExists) {
  nav.hidden = true;
  const savedCode = store.get("recipes.joinCode") || "";
  const signOut = el("button", { class: "btn btn-link", type: "button", text: "זה לא החשבון שלי — יציאה" });
  signOut.addEventListener("click", () => S.data.signOut().then(() => location.reload()));

  const nameField = familyExists
    ? el("label", { class: "field" },
        el("span", { text: "השם שקיבלת ממנהל/ת המשפחה *" }),
        el("span", { class: "hint", text: "כותבים אותו בדיוק כמו שקיבלתם, למשל \"סבתא רחל\"" }),
        el("input", { name: "name", maxlength: "40", autocomplete: "off", required: true }))
    : el("label", { class: "field" },
        el("span", { text: "איך לקרוא לך? *" }),
        el("span", { class: "hint", text: "השם שבני המשפחה יראו, למשל \"סבתא רחל\"" }),
        el("input", { name: "name", maxlength: "40", autocomplete: "name", required: true }));

  let form;
  if (!familyExists) {
    form = el("form", { class: "stack", novalidate: true },
      el("h1", { text: "ברוכים הבאים!" }),
      el("p", { text: "את/ה הראשון/ה כאן. בואו ניצור את ספר המתכונים של המשפחה — תהיו המנהלים שלו ותוכלו להזמין את כולם." }),
      nameField,
      el("label", { class: "field" },
        el("span", { text: "שם המשפחה" }),
        el("input", { name: "family", maxlength: "60", placeholder: "למשל: משפחת כהן" })
      ),
      el("button", { class: "btn btn-primary btn-block", type: "submit", text: "יצירת ספר המתכונים" })
    );
  } else {
    form = el("form", { class: "stack", novalidate: true },
      el("h1", { text: "הצטרפות למשפחה" }),
      el("p", { text: "כמעט סיימנו. כתבו את השם ואת קוד המשפחה שקיבלתם ממנהל/ת המשפחה." }),
      nameField,
      el("label", { class: "field" },
        el("span", { text: "קוד המשפחה *" }),
        el("span", { class: "hint", text: "6 תווים, נמצא בהזמנה שקיבלתם" }),
        el("input", { name: "code", dir: "ltr", class: "code-input", maxlength: "6", autocapitalize: "characters", value: savedCode })
      ),
      el("button", { class: "btn btn-primary btn-block", type: "submit", text: "הצטרפות" })
    );
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) return toast(familyExists ? "כתבו את השם שקיבלתם." : "כתבו איך לקרוא לך.", "error");
    act(form.querySelector("button[type=submit]"), "רגע…", async () => {
      if (familyExists) {
        const code = form.elements.code.value.trim().toUpperCase();
        if (code.length !== 6) throw new Error("קוד המשפחה הוא 6 תווים.");
        await S.data.joinFamily(code, name);
      } else {
        await S.data.createFamily(name, form.elements.family.value.trim());
      }
      store.set("recipes.joinCode", null);
      await enterFamily();
    });
  });
  setScreen(el("div", { class: "welcome welcome-form" }, form, signOut));
  form.elements.name.focus();
}

// ================= data & live updates =================

const cacheKey = () => `recipes.cache.${S.user?.id}`;

function apply(all) {
  S.family = all.family || { name: "" };
  S.members = all.members || [];
  S.categories = all.categories || [];
  S.recipes = all.recipes || [];
  S.me = S.members.find((m) => m.user_id === S.user?.id) || null;
}

function loadCache() {
  const c = store.get(cacheKey());
  if (!c) return false;
  apply(c);
  return Boolean(S.me);
}

async function refresh() {
  try {
    const all = await S.data.loadAll();
    apply(all);
    S.offline = false;
    store.set(cacheKey(), all);
  } catch (e) {
    if (e instanceof OfflineError && loadCache()) S.offline = true;
    else throw e;
  }
}

function boot() {
  if (S.booted) return route();
  S.booted = true;
  window.addEventListener("hashchange", () => route());

  let pending;
  const liveRefresh = () => {
    clearTimeout(pending);
    pending = setTimeout(async () => {
      try {
        await refresh();
      } catch {
        return;
      }
      if (!S.me) return renderJoin(true); // removed from the family
      if (!isEditing()) route({ keepScroll: true });
    }, 400);
  };
  try {
    S.data.subscribe(liveRefresh);
  } catch {}
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") liveRefresh(); });
  window.addEventListener("online", liveRefresh);
  window.addEventListener("offline", () => { S.offline = true; renderBanner(); });
  route();
}

const isEditing = () => /^#\/(new|edit)\b/.test(location.hash) || /^#\/profile/.test(location.hash) && document.activeElement?.matches?.("input, textarea, select");

function renderBanner() {
  banner.hidden = !S.offline;
  banner.textContent = S.offline ? "אין חיבור לאינטרנט — מוצגים המתכונים שנשמרו במכשיר." : "";
}

// ================= router =================

function route({ keepScroll = false } = {}) {
  const y = window.scrollY;
  const [path, qs] = location.hash.replace(/^#/, "").split("?");
  let parts;
  try {
    parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    parts = [];
  }
  const params = new URLSearchParams(qs || "");
  const page = parts[0] || "home";

  renderBanner();
  renderNav(page);
  if (!S.me) return renderJoin(true);

  if (page === "c") renderCategory(Number(parts[1]), params);
  else if (page === "r") renderRecipe(parts[1]);
  else if (page === "search") renderSearch(params);
  else if (page === "new") renderWizard(null);
  else if (page === "edit") renderWizard(recipeById(parts[1]) || "missing");
  else if (page === "profile") renderProfile();
  else renderHome();

  window.scrollTo(0, keepScroll ? y : 0);
}

function renderNav(page) {
  nav.hidden = false;
  const item = (key, href, icon, label, extra = "") =>
    el("a", { href, class: `nav-item ${extra} ${page === key ? "active" : ""}`, "aria-current": page === key ? "page" : null },
      el("span", { class: "nav-icon", "aria-hidden": "true", text: icon }), el("span", { text: label }));
  nav.replaceChildren(
    ...[
      item("home", "#/", "🏠", "בית"),
      item("search", "#/search", "🔍", "חיפוש"),
      canWrite() ? item("new", "#/new", "＋", "הוספה", "nav-add") : null,
      item("profile", "#/profile", "👤", "פרופיל"),
    ].filter(Boolean)
  );
}

// ================= home =================

function renderHome() {
  document.title = "ספר המתכונים המשפחתי";
  const cats = visibleCategories();
  const tiles = el("div", { class: "cat-grid" },
    cats.map((c) => {
      const n = S.recipes.filter((r) => inCategory(r, c.id)).length;
      return el("a", { class: "cat-tile", href: `#/c/${c.id}`, style: { "--cat": c.color } },
        el("span", { class: "cat-icon", "aria-hidden": "true", text: c.icon }),
        el("span", { class: "cat-name", text: c.name }),
        el("span", { class: "cat-count", text: n === 0 ? "אין עדיין" : n === 1 ? "מתכון אחד" : `${n} מתכונים` })
      );
    })
  );
  const recent = sortRecipes(S.recipes, "new").slice(0, 8);

  setScreen(
    el("div", { class: "home-head" },
      el("h1", { class: "page-title", text: S.family.name || "ספר המתכונים" }),
      el("p", { class: "muted", text: `שלום, ${S.me.display_name}` })
    ),
    !S.recipes.length && canWrite()
      ? el("div", { class: "empty-card" },
          el("p", { text: "עדיין אין מתכונים בספר." }),
          el("a", { class: "btn btn-primary", href: "#/new", text: "+ הוספת המתכון הראשון" }))
      : null,
    recent.length
      ? el("section", { class: "recent" },
          el("h2", { class: "section-title", text: "נוספו לאחרונה" }),
          el("div", { class: "recent-row" }, recent.map((r) => recipeCard(r, { compact: true }))))
      : null,
    el("h2", { class: "section-title", text: "קטגוריות" }),
    tiles
  );
}

function recipeCard(r, { compact = false } = {}) {
  const cat = catById(r.category_id);
  const time = totalMinutes(r);
  return el("a", { class: `card ${compact ? "card-compact" : ""}`, href: `#/r/${encodeURIComponent(r.id)}`, style: { "--cat": cat?.color || "var(--accent)" } },
    el("span", { class: "card-icon", "aria-hidden": "true", text: cat?.icon || "🍽️" }),
    el("span", { class: "card-body" },
      el("span", { class: "card-title", dir: "auto", text: r.title }),
      el("span", { class: "card-meta" }, [memberName(r.created_by), time ? formatMinutes(time) : null].filter(Boolean).join(" · "))
    )
  );
}

// ================= category list =================

function renderCategory(id, params) {
  const cat = catById(id);
  if (!cat) return notFound("הקטגוריה לא נמצאה.");
  document.title = cat.name;
  const sort = params.get("sort") || "new";
  const tag = params.get("tag") || "";
  const view = store.get("recipes.view") || "list";

  const all = S.recipes.filter((r) => inCategory(r, id));
  const tags = [...new Set(all.flatMap((r) => r.tags || []))].sort((a, b) => a.localeCompare(b, "he"));
  const shown = sortRecipes(tag ? all.filter((r) => (r.tags || []).includes(tag)) : all, sort);
  const link = (p) => {
    const q = new URLSearchParams({ sort, ...(tag ? { tag } : {}), ...p });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    return `#/c/${id}?${q}`;
  };

  const sortSelect = el("select", { class: "select", "aria-label": "מיון" },
    [["new", "חדש ביותר"], ["name", "שם (א–ת)"], ["popular", "פופולרי"]].map(([v, t]) => el("option", { value: v, text: t, selected: v === sort }))
  );
  sortSelect.addEventListener("change", () => go(link({ sort: sortSelect.value })));

  const viewBtn = el("button", { class: "btn btn-small", type: "button", text: view === "list" ? "▦ רשת" : "☰ רשימה", "aria-label": "החלפת תצוגה" });
  viewBtn.addEventListener("click", () => { store.set("recipes.view", view === "list" ? "grid" : "list"); route({ keepScroll: true }); });

  setScreen(
    pageHeader(`${cat.icon} ${cat.name}`, { back: { href: "#/", text: "בית" } }),
    el("div", { class: "toolbar" },
      el("span", { class: "muted", text: shown.length === 1 ? "מתכון אחד" : `${shown.length} מתכונים` }),
      el("div", { class: "toolbar-actions" }, sortSelect, viewBtn)
    ),
    tags.length
      ? el("div", { class: "chips", role: "list" },
          el("a", { class: `chip ${!tag ? "chip-on" : ""}`, href: link({ tag: "" }), text: "הכול" }),
          tags.map((t) => el("a", { class: `chip ${t === tag ? "chip-on" : ""}`, href: link({ tag: t === tag ? "" : t }), text: t })))
      : null,
    shown.length
      ? el("div", { class: view === "grid" ? "card-grid" : "card-list" }, shown.map((r) => recipeCard(r)))
      : el("p", { class: "empty muted", text: all.length ? "אין מתכונים עם התגית הזו." : "אין עדיין מתכונים בקטגוריה הזו." })
  );
}

function notFound(text) {
  setScreen(pageHeader("לא נמצא", { back: { href: "#/", text: "בית" } }), el("p", { class: "empty muted", text }));
}

// ================= recipe =================

function renderRecipe(id) {
  const r = recipeById(id);
  if (!r) return notFound("המתכון לא נמצא. ייתכן שנמחק.");
  document.title = r.title;
  if (!S.viewed.has(r.id) && !S.offline) {
    S.viewed.add(r.id);
    S.data.bumpView(r.id).catch(() => {});
  }
  const cat = catById(r.category_id);
  const mine = r.created_by === S.user.id && canWrite();

  let actions = null;
  if (mine) {
    const confirmBox = el("div", { class: "confirm", hidden: true },
      el("span", { text: "למחוק את המתכון?" }),
      el("button", { class: "btn btn-danger btn-small", type: "button", text: "מחיקה" }),
      el("button", { class: "btn btn-small", type: "button", text: "ביטול" })
    );
    const [yes, no] = confirmBox.querySelectorAll("button");
    no.addEventListener("click", () => (confirmBox.hidden = true));
    yes.addEventListener("click", () =>
      act(yes, "מוחק…", async () => {
        await S.data.deleteRecipe(r.id);
        S.recipes = S.recipes.filter((x) => x.id !== r.id);
        toast("המתכון נמחק.");
        go(cat ? `#/c/${cat.id}` : "#/");
      })
    );
    actions = el("div", { class: "recipe-actions" },
      el("a", { class: "btn btn-small", href: `#/edit/${encodeURIComponent(r.id)}`, text: "✏️ עריכה" }),
      el("button", { class: "btn btn-small btn-danger-outline", type: "button", text: "🗑 מחיקה", onclick: () => (confirmBox.hidden = false) }),
      confirmBox
    );
  }

  setScreen(
    el("a", { class: "back", href: cat ? `#/c/${cat.id}` : "#/", text: `→ ${cat ? cat.name : "בית"}` }),
    recipeBody(r, { actions })
  );
}

// The recipe itself; also used for the wizard's preview.
function recipeBody(r, { actions = null, preview = false } = {}) {
  const cats = [catById(r.category_id), catById(r.secondary_category_id)].filter(Boolean);
  const meta = [
    r.prep_minutes != null && ["זמן הכנה", formatMinutes(r.prep_minutes)],
    r.cook_minutes != null && ["זמן בישול", formatMinutes(r.cook_minutes)],
    r.servings != null && ["מנות", String(r.servings)],
    r.difficulty && ["רמת קושי", DIFFICULTY[r.difficulty]],
  ].filter(Boolean);
  const key = r.id || "preview";
  const checked = (S.checked[key] ||= new Set());
  const ingredients = r.ingredients || [];
  const steps = (r.steps || []).filter((s) => s.text?.trim());

  const tabs = el("div", { class: "tabs", role: "tablist" });
  const panels = el("div", { class: `panels show-${S.tab}` });
  for (const [k, label, count] of [["ingredients", "מצרכים", ingredients.filter((i) => i.group == null).length], ["steps", "אופן ההכנה", steps.length]]) {
    const b = el("button", { class: "tab", type: "button", role: "tab", "aria-selected": String(S.tab === k), text: `${label} (${count})` });
    b.addEventListener("click", () => {
      S.tab = k;
      panels.className = `panels show-${k}`;
      tabs.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", String(t === b)));
    });
    tabs.append(b);
  }

  let n = 0;
  panels.append(
    el("section", { class: "panel panel-ingredients" },
      el("h2", { class: "panel-title", text: "מצרכים" }),
      el("ul", { class: "ingredients" },
        ingredients.map((i) => {
          if (i.group != null) return el("li", { class: "ing-group", dir: "auto", text: i.group });
          const idx = n++;
          const box = el("input", { type: "checkbox", checked: checked.has(idx) });
          box.addEventListener("change", () => (box.checked ? checked.add(idx) : checked.delete(idx)));
          return el("li", {}, el("label", {}, box, el("span", { dir: "auto", text: formatIngredient(i) })));
        })
      )
    ),
    el("section", { class: "panel panel-steps" },
      el("h2", { class: "panel-title", text: "אופן ההכנה" }),
      el("ol", { class: "steps" }, steps.map((s) => el("li", { dir: "auto", text: s.text })))
    )
  );

  return el("article", { class: "recipe" },
    el("div", { class: "page-title-row" }, el("h1", { class: "page-title", dir: "auto", text: r.title || "(ללא שם)" }), actions),
    cats.length ? el("div", { class: "chips" }, cats.map((c) => el(preview ? "span" : "a", { class: "chip", href: preview ? null : `#/c/${c.id}`, text: `${c.icon} ${c.name}` }))) : null,
    r.description ? el("p", { class: "description", dir: "auto", text: r.description }) : null,
    meta.length ? el("dl", { class: "meta" }, meta.map(([k, v]) => el("div", {}, el("dt", { text: k }), el("dd", { text: v })))) : null,
    el("p", { class: "byline muted" },
      [r.source ? `מקור: ${r.source}` : null,
       preview ? `הועלה על ידי ${S.me.display_name}` : `הועלה על ידי ${memberName(r.created_by)} · ${formatDate(r.created_at)}`]
        .filter(Boolean).join(" · ")
    ),
    r.tags?.length ? el("div", { class: "chips" }, r.tags.map((t) => el(preview ? "span" : "a", { class: "chip chip-tag", href: preview ? null : `#/search?tag=${encodeURIComponent(t)}`, text: `#${t}` }))) : null,
    tabs,
    panels,
    r.tips ? el("section", { class: "tips" }, el("h2", { class: "panel-title", text: "טיפים והערות" }), el("p", { dir: "auto", text: r.tips })) : null
  );
}

// ================= search =================

function renderSearch(params) {
  document.title = "חיפוש";
  if (params.has("tag")) S.search = { q: "", category: "", author: "", tag: params.get("tag") };
  if (params.has("author")) S.search = { q: "", category: "", tag: "", author: params.get("author") };
  if (params.toString()) history.replaceState(null, "", "#/search");
  const f = S.search;

  const results = el("div", { class: "card-list" });
  const count = el("p", { class: "muted", "aria-live": "polite" });
  const fill = () => {
    const shown = sortRecipes(
      S.recipes.filter((r) =>
        (!f.category || inCategory(r, Number(f.category))) &&
        (!f.author || r.created_by === f.author) &&
        (!f.tag || (r.tags || []).includes(f.tag)) &&
        matchesQuery(r, f.q, memberName(r.created_by))
      ),
      f.q ? "name" : "new"
    );
    count.textContent = shown.length ? (shown.length === 1 ? "נמצא מתכון אחד" : `נמצאו ${shown.length} מתכונים`) : "לא נמצאו מתכונים.";
    results.replaceChildren(...shown.map((r) => recipeCard(r)));
  };

  const input = el("input", { class: "search-input", type: "search", placeholder: "שם מתכון, מצרך או שם הכותב…", "aria-label": "חיפוש", value: f.q, enterkeyhint: "search" });
  input.addEventListener("input", () => { f.q = input.value; fill(); });

  const select = (key, label, options) => {
    const s = el("select", { class: "select", "aria-label": label },
      el("option", { value: "", text: label }),
      options.map(([v, t]) => el("option", { value: v, text: t, selected: String(f[key]) === String(v) })));
    s.addEventListener("change", () => { f[key] = s.value; fill(); });
    return s;
  };
  const authors = [...new Set(S.recipes.map((r) => r.created_by))].map((id) => [id, memberName(id)]).sort((a, b) => a[1].localeCompare(b[1], "he"));
  const tags = [...new Set(S.recipes.flatMap((r) => r.tags || []))].sort((a, b) => a.localeCompare(b, "he"));
  const tagChips = el("div", { class: "chips" });
  const drawTags = () =>
    tagChips.replaceChildren(...tags.map((t) => {
      const c = el("button", { type: "button", class: `chip ${f.tag === t ? "chip-on" : ""}`, "aria-pressed": String(f.tag === t), text: `#${t}` });
      c.addEventListener("click", () => { f.tag = f.tag === t ? "" : t; drawTags(); fill(); });
      return c;
    }));
  drawTags();

  setScreen(
    el("h1", { class: "page-title", text: "חיפוש" }),
    input,
    el("div", { class: "filters" },
      select("category", "כל הקטגוריות", visibleCategories().map((c) => [c.id, `${c.icon} ${c.name}`])),
      select("author", "כל הכותבים", authors)
    ),
    tags.length ? tagChips : null,
    count,
    results
  );
  fill();
  if (!f.tag && !f.author) input.focus({ preventScroll: true });
}

// ================= add / edit wizard =================

const WIZ_STEPS = ["פרטים", "מצרכים", "הוראות", "תצוגה מקדימה"];
const STEP_KEYS = ["details", "ingredients", "steps"];
const DRAFT_KEY = "recipes.draft.new";

function draftFrom(r) {
  return {
    title: r?.title || "", category_id: r?.category_id || null, secondary_category_id: r?.secondary_category_id || null,
    description: r?.description || "", source: r?.source || "",
    prep_minutes: r?.prep_minutes ?? "", cook_minutes: r?.cook_minutes ?? "", servings: r?.servings ?? "",
    difficulty: r?.difficulty || "", tagsText: (r?.tags || []).join(", "), tips: r?.tips || "",
    ingRows: (r?.ingredients || []).map((i) => (i.group != null ? { type: "group", text: i.group } : { type: "item", text: formatIngredient(i) })),
    stepRows: (r?.steps || []).map((s) => ({ text: s.text, timer: s.timer })),
  };
}

function recipeFromDraft(d) {
  const text = (v) => (String(v || "").trim() || null);
  return {
    title: d.title.trim(),
    category_id: d.category_id ? Number(d.category_id) : null,
    secondary_category_id: d.secondary_category_id ? Number(d.secondary_category_id) : null,
    description: text(d.description), source: text(d.source), tips: text(d.tips),
    prep_minutes: toOptionalInt(d.prep_minutes), cook_minutes: toOptionalInt(d.cook_minutes), servings: toOptionalInt(d.servings),
    difficulty: d.difficulty || null,
    tags: parseTags(d.tagsText),
    ingredients: d.ingRows
      .map((row) => (row.type === "group" ? (row.text.trim() ? { group: row.text.trim().replace(/:$/, "") } : null) : parseIngredientLine(row.text)))
      .filter(Boolean),
    steps: d.stepRows.filter((s) => s.text.trim()).map((s) => (s.timer ? { text: s.text.trim(), timer: s.timer } : { text: s.text.trim() })),
  };
}

function renderWizard(existing) {
  if (!canWrite()) return notFound("אין לך הרשאה להוסיף מתכונים.");
  if (existing === "missing") return notFound("המתכון לא נמצא.");
  if (existing && existing.created_by !== S.user.id) return notFound("אפשר לערוך רק מתכונים שהעליתם. מצאתם טעות? ספרו לכותב/ת.");

  const key = existing ? existing.id : "new";
  if (!S.wiz || S.wiz.key !== key) {
    const saved = !existing && store.get(DRAFT_KEY);
    S.wiz = { key, step: 0, d: saved || draftFrom(existing), restored: Boolean(saved) };
    if (!S.wiz.d.ingRows.length) S.wiz.d.ingRows.push({ type: "item", text: "" });
    if (!S.wiz.d.stepRows.length) S.wiz.d.stepRows.push({ text: "" });
  }
  const w = S.wiz;
  const d = w.d;
  const save = () => { if (!existing) store.set(DRAFT_KEY, d); };
  document.title = existing ? `עריכת ${existing.title}` : "מתכון חדש";

  const errorsBox = el("div", { class: "form-errors", role: "alert", hidden: true });
  const showErrors = (list) => {
    errorsBox.replaceChildren(...list.map((t) => el("p", { text: t })));
    errorsBox.hidden = !list.length;
    if (list.length) errorsBox.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const stepOk = (i) => i >= 3 || !draftErrors(recipeFromDraft(d))[STEP_KEYS[i]].length;
  const goStep = (i) => {
    for (let s = 0; s < Math.min(i, 3); s++) {
      if (!stepOk(s)) {
        w.step = s;
        w.errors = draftErrors(recipeFromDraft(d))[STEP_KEYS[s]];
        return renderWizard(existing);
      }
    }
    w.step = i;
    renderWizard(existing);
    window.scrollTo(0, 0);
  };

  const progress = el("ol", { class: "wiz-steps" },
    WIZ_STEPS.map((label, i) =>
      el("li", { class: i === w.step ? "current" : i < w.step ? "done" : "" },
        el("button", { type: "button", text: `${i + 1}. ${label}`, onclick: () => goStep(i), "aria-current": i === w.step ? "step" : null })))
  );

  let body;
  if (w.step === 0) body = wizardDetails(d, save);
  else if (w.step === 1) body = wizardIngredients(d, save);
  else if (w.step === 2) body = wizardSteps(d, save);
  else body = el("div", { class: "preview" }, el("p", { class: "muted", text: "כך המתכון ייראה לבני המשפחה:" }), recipeBody({ ...recipeFromDraft(d), id: null }, { preview: true }));

  const prev = w.step > 0 ? el("button", { class: "btn", type: "button", text: "→ הקודם", onclick: () => goStep(w.step - 1) }) : null;
  const next = w.step < 3
    ? el("button", { class: "btn btn-primary", type: "button", text: "הבא ←", onclick: () => goStep(w.step + 1) })
    : el("button", { class: "btn btn-primary", type: "button", text: existing ? "שמירת השינויים" : "פרסום המתכון" });
  if (w.step === 3) {
    next.addEventListener("click", () => {
      const recipe = recipeFromDraft(d);
      const errs = draftErrors(recipe);
      const bad = STEP_KEYS.findIndex((k) => errs[k].length);
      if (bad >= 0) return goStep(bad + 1);
      act(next, "שומר…", async () => {
        const saved = await S.data.saveRecipe(existing ? { ...recipe, id: existing.id } : recipe);
        S.recipes = [saved, ...S.recipes.filter((x) => x.id !== saved.id)];
        store.set(cacheKey(), { family: S.family, members: S.members, categories: S.categories, recipes: S.recipes });
        if (!existing) store.set(DRAFT_KEY, null);
        S.wiz = null;
        toast(existing ? "השינויים נשמרו." : "המתכון פורסם! כל המשפחה כבר יכולה לראות אותו.");
        go(`#/r/${encodeURIComponent(saved.id)}`);
      });
    });
  }

  let restoreNote = null;
  if (w.restored) {
    const fresh = el("button", { class: "btn btn-link", type: "button", text: "להתחיל מחדש" });
    fresh.addEventListener("click", () => { store.set(DRAFT_KEY, null); S.wiz = null; renderWizard(null); });
    restoreNote = el("p", { class: "note" }, "המשכנו מהטיוטה שלא נשמרה. ", fresh);
  }

  const cancelHref = existing ? `#/r/${encodeURIComponent(existing.id)}` : "#/";
  setScreen(
    pageHeader(existing ? "עריכת מתכון" : "מתכון חדש", { back: { href: cancelHref, text: "ביטול" } }),
    restoreNote,
    progress,
    errorsBox,
    body,
    el("div", { class: "wiz-nav" }, prev, next)
  );
  if (w.errors?.length) {
    showErrors(w.errors);
    w.errors = null;
  }
}

function field(label, input, { hint, required } = {}) {
  return el("label", { class: "field" },
    el("span", { text: required ? `${label} *` : label }),
    hint ? el("span", { class: "hint", text: hint }) : null,
    input);
}

function bound(d, key, tag, attrs, save) {
  const input = el(tag, { ...attrs, value: d[key] ?? "" });
  input.addEventListener("input", () => { d[key] = input.value; save(); });
  return input;
}

function wizardDetails(d, save) {
  const catOptions = (placeholder) => [el("option", { value: "", text: placeholder }), ...visibleCategories().map((c) => el("option", { value: c.id, text: `${c.icon} ${c.name}` }))];
  const cat = el("select", { class: "select" }, catOptions("בחרו קטגוריה"));
  cat.value = d.category_id || "";
  cat.addEventListener("change", () => { d.category_id = cat.value ? Number(cat.value) : null; save(); });
  const cat2 = el("select", { class: "select" }, catOptions("ללא"));
  cat2.value = d.secondary_category_id || "";
  cat2.addEventListener("change", () => { d.secondary_category_id = cat2.value ? Number(cat2.value) : null; save(); });

  const diff = el("div", { class: "segmented", role: "radiogroup", "aria-label": "רמת קושי" },
    [["", "לא צוין"], ...Object.entries(DIFFICULTY)].map(([v, t]) => {
      const b = el("button", { type: "button", role: "radio", "aria-checked": String((d.difficulty || "") === v), text: t });
      b.addEventListener("click", () => {
        d.difficulty = v;
        save();
        diff.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      });
      return b;
    })
  );

  const sourceList = el("datalist", { id: "source-names" }, S.members.map((m) => el("option", { value: m.display_name })));
  return el("div", { class: "stack" },
    field("שם המתכון", bound(d, "title", "input", { maxlength: String(LIMITS.title), dir: "auto", placeholder: "למשל: עוגת הגבינה של סבתא" }, save), { required: true }),
    el("div", { class: "row-2" },
      field("קטגוריה", cat, { required: true }),
      field("קטגוריה נוספת", cat2)),
    field("תיאור קצר / סיפור", bound(d, "description", "textarea", { rows: "2", dir: "auto", placeholder: "למשל: העוגה של דודה מכל יום הולדת" }, save)),
    field("מקור המתכון", bound(d, "source", "input", { list: "source-names", maxlength: String(LIMITS.source), dir: "auto", placeholder: "ממי המתכון? למשל: סבתא רחל" }, save)),
    sourceList,
    el("div", { class: "row-3" },
      field("זמן הכנה (דקות)", bound(d, "prep_minutes", "input", { inputmode: "numeric", dir: "ltr" }, save)),
      field("זמן בישול (דקות)", bound(d, "cook_minutes", "input", { inputmode: "numeric", dir: "ltr" }, save)),
      field("מספר מנות", bound(d, "servings", "input", { inputmode: "numeric", dir: "ltr" }, save))),
    el("div", { class: "field" }, el("span", { text: "רמת קושי" }), diff),
    field("תגיות", bound(d, "tagsText", "input", { dir: "auto", placeholder: "לשבת, לפסח, טבעוני" }, save), { hint: "מופרדות בפסיק" })
  );
}

// A list of editable rows with move up/down/delete, plus "paste a whole list".
function rowsEditor({ rows, multiline, placeholder, addLabel, groupLabel, pasteParse, save }) {
  const wrap = el("div", { class: "rows-editor" });
  const draw = (focusIndex) => {
    const list = el("ol", { class: "rows" });
    let num = 0;
    rows.forEach((row, i) => {
      const isGroup = row.type === "group";
      const input = el(multiline && !isGroup ? "textarea" : "input", {
        class: isGroup ? "row-input row-group-input" : "row-input",
        rows: multiline ? "2" : null, dir: "auto", value: row.text,
        placeholder: isGroup ? "כותרת קבוצה, למשל: לבצק" : placeholder,
        "aria-label": isGroup ? "כותרת קבוצה" : `שורה ${num + 1}`,
      });
      input.addEventListener("input", () => { row.text = input.value; save(); });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !multiline) { e.preventDefault(); rows.splice(i + 1, 0, { type: "item", text: "" }); save(); draw(i + 1); }
      });
      const move = (delta) => {
        const j = i + delta;
        if (j < 0 || j >= rows.length) return;
        [rows[i], rows[j]] = [rows[j], rows[i]];
        save();
        draw(j);
      };
      list.append(el("li", { class: isGroup ? "row row-group" : "row" },
        el("span", { class: "row-num", "aria-hidden": "true", text: isGroup ? "§" : String(++num) }),
        input,
        el("span", { class: "row-tools" },
          el("button", { type: "button", class: "icon-btn", "aria-label": "הזזה למעלה", text: "▲", disabled: i === 0, onclick: () => move(-1) }),
          el("button", { type: "button", class: "icon-btn", "aria-label": "הזזה למטה", text: "▼", disabled: i === rows.length - 1, onclick: () => move(1) }),
          el("button", { type: "button", class: "icon-btn icon-del", "aria-label": "מחיקת שורה", text: "✕", onclick: () => { rows.splice(i, 1); save(); draw(Math.min(i, rows.length - 1)); } })
        )
      ));
    });

    const add = el("button", { type: "button", class: "btn btn-small", text: `+ ${addLabel}` });
    add.addEventListener("click", () => { rows.push({ type: "item", text: "" }); save(); draw(rows.length - 1); });
    const addGroup = groupLabel ? el("button", { type: "button", class: "btn btn-small", text: `+ ${groupLabel}` }) : null;
    addGroup?.addEventListener("click", () => { rows.push({ type: "group", text: "" }); save(); draw(rows.length - 1); });

    const pasteArea = el("textarea", { rows: "6", dir: "auto", placeholder: "הדביקו כאן רשימה — כל שורה תהפוך לשורה נפרדת" });
    const pasteBtn = el("button", { type: "button", class: "btn btn-small btn-primary", text: "הוספה לרשימה" });
    const paste = el("details", { class: "paste" }, el("summary", { text: "📋 הדבקת רשימה שלמה" }), pasteArea, pasteBtn);
    pasteBtn.addEventListener("click", () => {
      const added = pasteParse(pasteArea.value);
      if (!added.length) return;
      for (let k = rows.length - 1; k >= 0; k--) if (!rows[k].text.trim()) rows.splice(k, 1);
      rows.push(...added);
      save();
      draw(null);
      toast(`נוספו ${added.length} שורות.`);
    });

    wrap.replaceChildren(list, el("div", { class: "row-actions" }, add, addGroup), paste);
    if (focusIndex != null) list.querySelectorAll(".row-input")[focusIndex]?.focus();
  };
  draw(null);
  return wrap;
}

function wizardIngredients(d, save) {
  return el("div", { class: "stack" },
    el("p", { class: "muted", text: "כל מצרך בשורה, למשל \"2 כוסות קמח\" או \"מלח לפי הטעם\". אפשר לחלק לקבוצות כמו \"לבצק\" ו\"למילוי\"." }),
    rowsEditor({
      rows: d.ingRows, multiline: false, placeholder: "למשל: 2 כוסות קמח", addLabel: "מצרך", groupLabel: "כותרת קבוצה", save,
      pasteParse: (text) => splitLines(text).map((line) => {
        const p = parseIngredientLine(line);
        return p?.group != null ? { type: "group", text: p.group } : { type: "item", text: line.replace(/^\s*(?:[-•*·▪●])\s+/, "") };
      }),
    })
  );
}

function wizardSteps(d, save) {
  return el("div", { class: "stack" },
    el("p", { class: "muted", text: "כל שלב בשורה נפרדת. אפשר לשנות סדר עם החיצים." }),
    rowsEditor({
      rows: d.stepRows, multiline: true, placeholder: "למשל: מחממים תנור ל-180 מעלות", addLabel: "שלב", save,
      pasteParse: (text) => parseStepText(text).map((s) => ({ type: "item", text: s.text })),
    }),
    field("טיפים והערות", bound(d, "tips", "textarea", { rows: "3", dir: "auto", placeholder: "למשל: אפשר להקפיא" }, save))
  );
}

// ================= profile & family =================

function renderProfile() {
  document.title = "פרופיל ומשפחה";
  const mine = sortRecipes(S.recipes.filter((r) => r.created_by === S.user.id), "new");

  const nameInput = el("input", { value: S.me.display_name, maxlength: "40", "aria-label": "השם שלי" });
  const nameBtn = el("button", { class: "btn btn-small", type: "button", text: "שמירה" });
  nameBtn.addEventListener("click", () => act(nameBtn, "שומר…", async () => {
    const v = nameInput.value.trim();
    if (!v) throw new Error("השם לא יכול להיות ריק.");
    await S.data.updateMyName(S.user.id, v);
    S.me.display_name = v;
    toast("השם עודכן.");
  }));

  const doSignOut = async () => {
    store.set(cacheKey(), null);
    await S.data.signOut();
    location.hash = "";
    location.reload();
  };
  const signOut = el("button", { class: "btn btn-block", type: "button", text: "יציאה מהחשבון" });
  // Someone who came in with the family link has no password: signing out means coming back as someone new.
  const linkSignOutBox = el("div", { class: "confirm confirm-block", hidden: true },
    el("p", { text: "אחרי היציאה תוכלו לחזור רק אם מנהל/ת המשפחה ילחץ/תלחץ אצלו/ה על \"כניסה מחדש\" ליד השם שלכם. אז פותחים שוב את הקישור, כותבים את השם, והמתכונים שלכם חוזרים אליכם. לצאת בכל זאת?" }),
    el("button", { class: "btn btn-danger btn-small", type: "button", text: "יציאה" }),
    el("button", { class: "btn btn-small", type: "button", text: "ביטול" }));
  const [outYes, outNo] = linkSignOutBox.querySelectorAll("button");
  outNo.addEventListener("click", () => (linkSignOutBox.hidden = true));
  outYes.addEventListener("click", () => act(outYes, "יוצא…", doSignOut));
  signOut.addEventListener("click", () => {
    if (S.user.anonymous) linkSignOutBox.hidden = false;
    else act(signOut, "יוצא…", doSignOut);
  });

  setScreen(
    el("h1", { class: "page-title", text: "פרופיל ומשפחה" }),
    el("section", { class: "panel-box" },
      el("h2", { class: "section-title", text: "הפרטים שלי" }),
      el("div", { class: "inline-form" }, nameInput, nameBtn),
      el("p", { class: "muted small" },
        S.me.login_name ? `שם כניסה: ${S.me.login_name}`
          : S.user.anonymous ? "נכנסת עם קישור המשפחה"
          : el("span", { dir: "ltr", text: S.user.email || "" }),
        ` · ${ROLE[S.me.role]}`),
      S.user.anonymous ? null : myPasswordForm()
    ),
    el("section", { class: "panel-box" },
      el("h2", { class: "section-title", text: `המתכונים שלי (${mine.length})` }),
      mine.length ? el("div", { class: "card-list" }, mine.map((r) => recipeCard(r))) : el("p", { class: "muted", text: "עדיין לא העליתם מתכונים." })
    ),
    isAdmin() ? reservedNamesSection() : null,
    isAdmin() ? addMemberSection() : null,
    membersSection(),
    isAdmin() ? inviteSection() : null,
    isAdmin() ? familyNameSection() : null,
    isAdmin() ? categoriesSection() : null,
    isAdmin() ? backupSection() : null,
    signOut,
    linkSignOutBox
  );
}

const siteLink = () => location.origin + location.pathname;

// Easy-to-type password: 8 lowercase letters/digits without look-alikes.
function makePassword() {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}

function loginDetailsText(name, password) {
  return `כניסה לספר המתכונים של ${S.family.name || "המשפחה"} 🍲\n${siteLink()}\nשם: ${name}\nסיסמה: ${password}`;
}

// Shows a member's sign-in details once, with WhatsApp / copy buttons.
function loginDetailsCard(name, password) {
  const wa = el("button", { class: "btn btn-small btn-whatsapp", type: "button", text: "שליחה בוואטסאפ" });
  wa.addEventListener("click", () => window.open(`https://wa.me/?text=${encodeURIComponent(loginDetailsText(name, password))}`, "_blank", "noopener"));
  const copy = el("button", { class: "btn btn-small", type: "button", text: "📋 העתקה" });
  copy.addEventListener("click", () => act(copy, null, async () => {
    await navigator.clipboard.writeText(loginDetailsText(name, password));
    toast("הפרטים הועתקו.");
  }));
  return el("div", { class: "login-card", role: "status" },
    el("p", { class: "login-card-title", text: `פרטי הכניסה של ${name}:` }),
    el("dl", { class: "login-card-details" },
      el("div", {}, el("dt", { text: "שם" }), el("dd", { dir: "auto", text: name })),
      el("div", {}, el("dt", { text: "סיסמה" }), el("dd", { dir: "ltr", class: "mono", text: password }))),
    el("p", { class: "muted small", text: "שלחו לו/לה את הפרטים. הסיסמה לא תוצג שוב (אפשר לקבוע חדשה בכל זמן)." }),
    el("div", { class: "row-actions" }, wa, copy));
}

function myPasswordForm() {
  const input = el("input", { type: "password", autocomplete: "new-password", dir: "ltr", "aria-label": "סיסמה חדשה", placeholder: "סיסמה חדשה (6 תווים לפחות)" });
  const btn = el("button", { class: "btn btn-small", type: "button", text: "שמירה" });
  btn.addEventListener("click", () => act(btn, "שומר…", async () => {
    if (input.value.length < 6) throw new Error("הסיסמה צריכה להיות לפחות 6 תווים.");
    await S.data.setMyPassword(input.value);
    input.value = "";
    toast(S.me.login_name ? "הסיסמה הוחלפה." : "הסיסמה נשמרה. אפשר להיכנס עם המייל והסיסמה.");
  }));
  return el("details", { class: "paste" },
    el("summary", { text: S.me.login_name ? "החלפת סיסמה" : "קביעת סיסמה (כדי להיכנס בלי מייל)" }),
    el("div", { class: "inline-form" }, input, btn));
}

const LINK_ROLES = [["member", "חבר/ת משפחה — מוסיף/ה מתכונים"], ["viewer", "צופה — רק קורא/ת"]];

function inviteMailHref(code, name) {
  const family = S.family.name || "המשפחה";
  const body = `שלום!\n\nזה הקישור לספר המתכונים של ${family}:\n${inviteLink(code)}\n\n` +
    `לוחצים עליו וכותבים את השם: ${name}\nוזהו, בלי סיסמה.\n` +
    "כדאי להוסיף את האתר למסך הבית של הטלפון, ואז הוא נפתח כמו אפליקציה.\n\n" +
    "הקישור פרטי למשפחה, אז לא מעבירים אותו הלאה 🙂";
  return `mailto:?subject=${encodeURIComponent(`ספר המתכונים של ${family} 🍲`)}&body=${encodeURIComponent(body)}`;
}

// The admin sets each person's name in advance. Opening the family link, they type exactly that name.
function reservedNamesSection() {
  const name = el("input", { name: "reserve-name", maxlength: "40", dir: "auto", autocomplete: "off" });
  const role = el("select", { class: "select", name: "reserve-role" }, LINK_ROLES.map(([v, t]) => el("option", { value: v, text: t })));
  const btn = el("button", { class: "btn btn-primary", type: "submit", text: "הוספה" });
  const form = el("form", { class: "stack reserve-form", novalidate: true },
    field("שם", name, { required: true, hint: "בדיוק כמו שהוא/היא יכתוב/תכתוב בכניסה, למשל \"סבתא רחל\"" }),
    field("תפקיד", role),
    btn);
  const list = el("ul", { class: "member-list reserved-list" }, el("li", { class: "muted small", text: "טוען…" }));
  let code = null;

  const draw = (names) => {
    if (!names.length) {
      list.replaceChildren(el("li", { class: "muted small", text: "אין שמות שמחכים לכניסה ראשונה." }));
      return;
    }
    list.replaceChildren(...names.map((r) => {
      const mail = el("a", { class: "btn btn-small btn-mail", text: "✉️ שליחת הקישור" });
      if (code) mail.href = inviteMailHref(code, r.name);
      const cancel = el("button", { class: "btn btn-small btn-danger-outline", type: "button", text: "ביטול" });
      cancel.addEventListener("click", () => act(cancel, "…", async () => {
        await S.data.unreserveName(r.id);
        toast(`${r.name} הוסר/ה מהרשימה.`);
        await load();
      }));
      return el("li", { class: "member reserved" },
        el("div", { class: "member-info" },
          el("span", { class: "member-name", dir: "auto", text: r.name }),
          el("span", { class: "muted small", text: `${ROLE[r.role]} · מחכה לכניסה ראשונה${r.previous_user ? " · המתכונים שלו/ה יחזרו אליו/ה" : ""}` })),
        el("div", { class: "member-tools" }, mail, cancel));
    }));
  };
  const load = async () => draw(await S.data.reservedNames());

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim().replace(/\s+/g, " ");
    if (!n) return toast("כתבו שם.", "error");
    act(btn, "מוסיף…", async () => {
      await S.data.reserveName(n, role.value);
      name.value = "";
      toast(`${n} נוסף/ה. שלחו לו/לה את הקישור.`);
      await load();
    });
  });
  Promise.all([S.data.inviteCode().then((c) => { code = c; }, () => {}), S.data.reservedNames()])
    .then(([, names]) => draw(names), (e) => {
      list.replaceChildren(el("li", { class: "muted small", text: "לא הצלחנו לטעון את הרשימה." }));
      toast(e.message, "error");
    });

  return el("section", { class: "panel-box reserved-names" },
    el("h2", { class: "section-title", text: "הוספת בן/בת משפחה" }),
    el("p", { class: "muted small", text: "כותבים את השם שלו/ה ושולחים לו/לה את קישור המשפחה במייל. בכניסה הראשונה כותבים את השם בדיוק כך, ונכנסים בלי סיסמה. כל שם עובד פעם אחת." }),
    form,
    el("h3", { class: "section-subtitle", text: "מחכים לכניסה ראשונה" }),
    list);
}

function addMemberSection() {
  const result = el("div");
  const name = el("input", { name: "name", maxlength: "30", dir: "auto", autocomplete: "off" });
  const password = el("input", { name: "password", dir: "ltr", autocomplete: "off", value: makePassword() });
  const role = el("select", { class: "select", name: "role" },
    [["member", "חבר/ת משפחה — מוסיף/ה מתכונים"], ["viewer", "צופה — רק קורא/ת"], ["admin", "מנהל/ת"]]
      .map(([v, t]) => el("option", { value: v, text: t })));
  const btn = el("button", { class: "btn btn-primary", type: "submit", text: "הוספה" });
  const form = el("form", { class: "stack", novalidate: true },
    field("שם", name, { required: true, hint: "השם שבני המשפחה יראו — ואיתו הוא/היא גם נכנס/ת, למשל \"סבתא רחל\"" }),
    field("סיסמה", password, { required: true, hint: "יצרנו סיסמה פשוטה; אפשר לשנות" }),
    field("תפקיד", role),
    btn);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = name.value.trim().replace(/\s+/g, " ");
    const p = password.value;
    if (!n) return toast("כתבו שם.", "error");
    if (p.length < 6) return toast("הסיסמה צריכה להיות לפחות 6 תווים.", "error");
    act(btn, "מוסיף…", async () => {
      await S.data.createFamilyUser({ loginName: n, displayName: n, password: p, role: role.value });
      await refresh();
      route({ keepScroll: true });
      // route() rebuilt the page; show the details in the new section
      document.querySelector(".add-member-result")?.replaceChildren(loginDetailsCard(n, p));
      toast(`${n} נוסף/ה למשפחה.`);
    });
  });
  return el("section", { class: "panel-box" },
    el("h2", { class: "section-title", text: "הוספה עם שם וסיסמה" }),
    el("p", { class: "muted small", text: "דרך נוספת, למי שמעדיף/ה סיסמה: יוצרים לו/לה שם וסיסמה, ושולחים את הפרטים. בלי מייל ובלי הרשמה." }),
    el("div", { class: "add-member-result" }, result),
    form);
}

function membersSection() {
  const list = el("ul", { class: "member-list" });
  const sorted = S.members.slice().sort((a, b) => a.display_name.localeCompare(b.display_name, "he"));
  for (const m of sorted) {
    const isMe = m.user_id === S.user.id;
    const count = S.recipes.filter((r) => r.created_by === m.user_id).length;
    const li = el("li", { class: "member" },
      el("div", { class: "member-info" },
        el("a", { class: "member-name", href: `#/search?author=${encodeURIComponent(m.user_id)}`, text: m.display_name + (isMe ? " (את/ה)" : "") }),
        el("span", { class: "muted small", text: `${ROLE[m.role]} · ${count} מתכונים${m.login_name ? ` · כניסה בשם "${m.login_name}"` : !m.email ? " · נכנס/ה עם הקישור" : ""}` })
      )
    );
    if (isAdmin() && !isMe) {
      const role = el("select", { class: "select select-small", "aria-label": `התפקיד של ${m.display_name}` },
        Object.entries(ROLE).map(([v, t]) => el("option", { value: v, text: t, selected: v === m.role })));
      role.addEventListener("change", () => act(role, null, async () => {
        await S.data.setMemberRole(m.user_id, role.value);
        m.role = role.value;
        toast(`התפקיד של ${m.display_name} עודכן.`);
      }).then(() => { role.value = m.role; }));
      const confirmBox = el("span", { class: "confirm", hidden: true },
        el("span", { text: `להסיר את ${m.display_name}?` }),
        el("button", { class: "btn btn-danger btn-small", type: "button", text: "הסרה" }),
        el("button", { class: "btn btn-small", type: "button", text: "ביטול" }));
      const [yes, no] = confirmBox.querySelectorAll("button");
      no.addEventListener("click", () => (confirmBox.hidden = true));
      yes.addEventListener("click", () => act(yes, "מסיר…", async () => {
        await S.data.removeMember(m.user_id);
        S.members = S.members.filter((x) => x.user_id !== m.user_id);
        toast(`${m.display_name} הוסר/ה מהמשפחה. המתכונים שלו/ה נשארים.`);
        route({ keepScroll: true });
      }));
      let again = null;
      if (!m.login_name && !m.email && m.role !== "admin") {
        const againBox = el("span", { class: "confirm", hidden: true },
          el("span", { text: `הכניסה הנוכחית של ${m.display_name} תפסיק לעבוד, והשם יחזור לרשימת הממתינים. כשיכתבו אותו שוב עם הקישור, המתכונים יחזרו. להמשיך?` }),
          el("button", { class: "btn btn-primary btn-small", type: "button", text: "כניסה מחדש" }),
          el("button", { class: "btn btn-small", type: "button", text: "ביטול" }));
        const [ay, an] = againBox.querySelectorAll("button");
        an.addEventListener("click", () => (againBox.hidden = true));
        ay.addEventListener("click", () => act(ay, "רגע…", async () => {
          await S.data.letBackIn(m.user_id);
          S.members = S.members.filter((x) => x.user_id !== m.user_id);
          toast(`${m.display_name} חזר/ה לרשימת הממתינים. שלחו לו/לה שוב את הקישור.`);
          route({ keepScroll: true });
        }));
        again = [el("button", { class: "btn btn-small btn-again", type: "button", text: "🔄 כניסה מחדש", onclick: () => (againBox.hidden = false) }), againBox];
      }
      let reset = null;
      if (m.login_name) {
        const pwInput = el("input", { dir: "ltr", autocomplete: "off", value: makePassword(), "aria-label": `סיסמה חדשה ל${m.display_name}` });
        const save = el("button", { class: "btn btn-small btn-primary", type: "button", text: "שמירה" });
        const out = el("div");
        const box = el("div", { class: "reset-box", hidden: true }, el("div", { class: "inline-form" }, pwInput, save), out);
        save.addEventListener("click", () => act(save, "שומר…", async () => {
          if (pwInput.value.length < 6) throw new Error("הסיסמה צריכה להיות לפחות 6 תווים.");
          await S.data.setUserPassword(m.user_id, pwInput.value);
          out.replaceChildren(loginDetailsCard(m.login_name, pwInput.value));
          toast(`נקבעה סיסמה חדשה ל${m.display_name}.`);
        }));
        reset = [el("button", { class: "btn btn-small", type: "button", text: "🔑 סיסמה חדשה", onclick: () => (box.hidden = !box.hidden) }), box];
      }
      li.append(el("div", { class: "member-tools" }, role, reset?.[0], again?.[0],
        el("button", { class: "btn btn-small btn-danger-outline", type: "button", text: "הסרה", onclick: () => (confirmBox.hidden = false) }),
        confirmBox, again?.[1]));
      if (reset) li.append(reset[1]);
    }
    list.append(li);
  }
  return el("section", { class: "panel-box" }, el("h2", { class: "section-title", text: `בני המשפחה (${S.members.length})` }), list);
}

function inviteLink(code) {
  return `${location.origin}${location.pathname}?join=${code}`;
}

function inviteSection() {
  const codeEl = el("div", { class: "invite-code", dir: "ltr", text: "······" });
  const linkEl = el("p", { class: "invite-link small", dir: "ltr" });
  let code = null;
  const mail = el("a", { class: "btn btn-small btn-mail", text: "✉️ שליחה במייל" });
  const show = (c) => {
    code = c;
    codeEl.textContent = c;
    linkEl.textContent = inviteLink(c);
    const family = S.family.name || "המשפחה";
    const body = `שלום!\n\nזה הקישור לספר המתכונים של ${family}:\n${inviteLink(c)}\n\n` +
      "לוחצים עליו, כותבים את השם שקיבלת ממני, וזהו. אין צורך בסיסמה.\n" +
      "כדאי להוסיף את האתר למסך הבית של הטלפון, ואז הוא נפתח כמו אפליקציה.\n\n" +
      "הקישור פרטי למשפחה, אז לא מעבירים אותו הלאה 🙂";
    mail.href = `mailto:?subject=${encodeURIComponent(`ספר המתכונים של ${family} 🍲`)}&body=${encodeURIComponent(body)}`;
  };
  S.data.inviteCode().then(show, (e) => { codeEl.textContent = "—"; toast(e.message, "error"); });

  const copy = el("button", { class: "btn btn-small", type: "button", text: "📋 העתקת קישור" });
  copy.addEventListener("click", () => act(copy, null, async () => {
    if (!code) return;
    await navigator.clipboard.writeText(inviteLink(code));
    toast("הקישור הועתק.");
  }));
  const wa = el("button", { class: "btn btn-small btn-whatsapp", type: "button", text: "שליחה בוואטסאפ" });
  wa.addEventListener("click", () => {
    if (!code) return;
    const text = `ספר המתכונים של ${S.family.name || "המשפחה"} 🍲\n${inviteLink(code)}\nלוחצים, כותבים את השם שקיבלת ממני, וזהו. בלי סיסמה.`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  });

  const confirmBox = el("span", { class: "confirm", hidden: true },
    el("span", { text: "הקישור הישן יפסיק לעבוד למי שעוד לא נכנס. מי שכבר בפנים נשאר. להחליף?" }),
    el("button", { class: "btn btn-danger btn-small", type: "button", text: "החלפה" }),
    el("button", { class: "btn btn-small", type: "button", text: "ביטול" }));
  const [yes, no] = confirmBox.querySelectorAll("button");
  no.addEventListener("click", () => (confirmBox.hidden = true));
  yes.addEventListener("click", () => act(yes, "מחליף…", async () => {
    show(await S.data.newInviteCode());
    confirmBox.hidden = true;
    toast("נוצר קישור חדש. שלחו אותו מחדש למי שעוד לא נכנס.");
  }));

  return el("section", { class: "panel-box" },
    el("h2", { class: "section-title", text: "קישור הכניסה למשפחה" }),
    el("p", { class: "muted small", text: "מי שפותח את הקישור כותב את השם שהגדרתם לו ב\"הוספת בן/בת משפחה\", ונכנס בלי סיסמה. שם שלא ברשימה לא נכנס. שלחו את הקישור רק לבני המשפחה." }),
    codeEl, linkEl,
    el("div", { class: "row-actions" }, mail, wa, copy,
      el("button", { class: "btn btn-small btn-link", type: "button", text: "קישור חדש", onclick: () => (confirmBox.hidden = false) })),
    confirmBox
  );
}

function familyNameSection() {
  const input = el("input", { value: S.family.name, maxlength: "60", "aria-label": "שם המשפחה" });
  const btn = el("button", { class: "btn btn-small", type: "button", text: "שמירה" });
  btn.addEventListener("click", () => act(btn, "שומר…", async () => {
    const v = input.value.trim();
    if (!v) throw new Error("שם המשפחה לא יכול להיות ריק.");
    await S.data.renameFamily(v);
    S.family.name = v;
    toast("שם המשפחה עודכן.");
  }));
  return el("section", { class: "panel-box" }, el("h2", { class: "section-title", text: "שם המשפחה" }), el("div", { class: "inline-form" }, input, btn));
}

function categoriesSection() {
  const sorted = S.categories.slice().sort((a, b) => a.sort - b.sort || a.id - b.id);
  const saveCat = async (c, changes) => {
    const saved = await S.data.saveCategory({ ...c, ...changes });
    Object.assign(c, saved);
  };
  const list = el("ul", { class: "cat-admin" });
  sorted.forEach((c, i) => {
    const icon = el("input", { class: "cat-admin-icon", value: c.icon, maxlength: "4", "aria-label": "אייקון" });
    const name = el("input", { class: "cat-admin-name", value: c.name, maxlength: "40", "aria-label": "שם הקטגוריה" });
    const color = el("input", { type: "color", value: c.color, "aria-label": "צבע" });
    const hidden = el("input", { type: "checkbox", checked: c.hidden });
    icon.addEventListener("change", () => act(null, null, () => saveCat(c, { icon: icon.value.trim() || "🍽️" })));
    name.addEventListener("change", () => act(null, null, async () => {
      if (!name.value.trim()) { name.value = c.name; throw new Error("לקטגוריה חייב להיות שם."); }
      await saveCat(c, { name: name.value.trim() });
    }));
    color.addEventListener("change", () => act(null, null, () => saveCat(c, { color: color.value })));
    hidden.addEventListener("change", () => act(null, null, () => saveCat(c, { hidden: hidden.checked })));

    const swap = (j) => act(null, null, async () => {
      const other = sorted[j];
      if (!other) return;
      const a = c.sort, b = other.sort === c.sort ? c.sort + (j > i ? 1 : -1) : other.sort;
      await saveCat(c, { sort: b });
      await saveCat(other, { sort: a });
      route({ keepScroll: true });
    });

    const others = sorted.filter((x) => x.id !== c.id);
    const replacement = el("select", { class: "select select-small", "aria-label": "להעביר את המתכונים אל" },
      others.map((x) => el("option", { value: x.id, text: `${x.icon} ${x.name}` })));
    const n = S.recipes.filter((r) => inCategory(r, c.id)).length;
    const confirmBox = el("div", { class: "confirm", hidden: true },
      el("span", { text: n ? `${n} מתכונים יעברו אל:` : "למחוק את הקטגוריה?" }),
      n ? replacement : null,
      el("button", { class: "btn btn-danger btn-small", type: "button", text: "מחיקה" }),
      el("button", { class: "btn btn-small", type: "button", text: "ביטול" }));
    const [yes, no] = confirmBox.querySelectorAll("button");
    no.addEventListener("click", () => (confirmBox.hidden = true));
    yes.addEventListener("click", () => act(yes, "מוחק…", async () => {
      await S.data.deleteCategory(c.id, Number(replacement.value || others[0]?.id));
      await refresh();
      toast("הקטגוריה נמחקה.");
      route({ keepScroll: true });
    }));

    list.append(el("li", { class: "cat-admin-row" },
      el("div", { class: "cat-admin-main" }, icon, name, color,
        el("label", { class: "small" }, hidden, " מוסתרת")),
      el("div", { class: "cat-admin-tools" },
        el("button", { type: "button", class: "icon-btn", "aria-label": "למעלה", text: "▲", disabled: i === 0, onclick: () => swap(i - 1) }),
        el("button", { type: "button", class: "icon-btn", "aria-label": "למטה", text: "▼", disabled: i === sorted.length - 1, onclick: () => swap(i + 1) }),
        el("button", { type: "button", class: "icon-btn icon-del", "aria-label": `מחיקת ${c.name}`, text: "🗑", disabled: others.length === 0, onclick: () => (confirmBox.hidden = false) })),
      confirmBox
    ));
  });

  const newIcon = el("input", { class: "cat-admin-icon", placeholder: "🍽️", maxlength: "4", "aria-label": "אייקון" });
  const newName = el("input", { class: "cat-admin-name", placeholder: "קטגוריה חדשה", maxlength: "40", "aria-label": "שם קטגוריה חדשה" });
  const addBtn = el("button", { class: "btn btn-small btn-primary", type: "button", text: "הוספה" });
  addBtn.addEventListener("click", () => act(addBtn, "מוסיף…", async () => {
    if (!newName.value.trim()) throw new Error("כתבו שם לקטגוריה.");
    const maxSort = Math.max(0, ...S.categories.map((x) => x.sort));
    const saved = await S.data.saveCategory({ name: newName.value.trim(), icon: newIcon.value.trim() || "🍽️", color: "#b4532a", sort: maxSort + 1, hidden: false });
    S.categories.push(saved);
    toast("הקטגוריה נוספה.");
    route({ keepScroll: true });
  }));

  return el("section", { class: "panel-box" },
    el("h2", { class: "section-title", text: "קטגוריות" }),
    el("p", { class: "muted small", text: "שינויים נשמרים מיד. קטגוריה מוסתרת לא מופיעה במסך הבית." }),
    list,
    el("div", { class: "cat-admin-main cat-admin-new" }, newIcon, newName, addBtn)
  );
}

function backupSection() {
  const btn = el("button", { class: "btn btn-small", type: "button", text: "⬇️ הורדת גיבוי (JSON)" });
  btn.addEventListener("click", () => {
    const backup = {
      exported_at: new Date().toISOString(),
      family: S.family,
      categories: S.categories,
      members: S.members.map(({ user_id, display_name, role }) => ({ user_id, display_name, role })),
      recipes: S.recipes,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    const a = el("a", { href: url, download: `recipes-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return el("section", { class: "panel-box" },
    el("h2", { class: "section-title", text: "גיבוי" }),
    el("p", { class: "muted small", text: "קובץ עם כל המתכונים, כדי שלא ילכו לאיבוד גם אם משהו יקרה לאתר." }),
    btn);
}
