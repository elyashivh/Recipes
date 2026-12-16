// End-to-end browser tests. Each scenario drives the real app (app.js) against tests/fake-data.js.
// Run all of them with: node scripts/e2e.mjs   (needs Google Chrome)
import { createFakeData } from "./fake-data.js";
import { start } from "../app.js";

const scenario = new URLSearchParams(location.search).get("s") || "owner";
const log = [];
const done = (msg) => { document.title = msg; };
const fail = (m) => { done(`FAIL [${scenario}] ${m} | after: ${log.slice(-4).join(" ; ")}`); throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const byText = (sel, text) => $$(sel).find((e) => e.textContent.includes(text));
const until = async (fn, what, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const v = fn(); if (v) return v; } catch {}
    await sleep(25);
  }
  fail(`timeout waiting for: ${what}`);
};
const type = (input, value) => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
};
const click = (node, what) => { if (!node) fail(`missing: ${what}`); node.click(); };
const ok = (cond, what) => { if (!cond) fail(what); log.push(what); };
const toastText = () => (!$("#toast").hidden ? $("#toast").textContent : "");
const go = async (hash, readyCheck, what) => { location.hash = hash; await until(readyCheck, what); };

const grandma = { user_id: "u-grandma", display_name: "סבתא רחל", email: "g@example.com", role: "member", joined_at: "2026-10-01T00:00:00Z" };
const grandmaRecipe = {
  id: "g1", title: "קציצות של סבתא", category_id: 1, secondary_category_id: null, description: "כמו בשבת אצל סבתא",
  source: null, prep_minutes: 20, cook_minutes: 40, servings: 6, difficulty: "easy", tags: ["לשבת"],
  ingredients: [{ qty: 1, unit: "ק\"ג", name: "בשר טחון" }, { name: "מלח לפי הטעם" }], steps: [{ text: "מערבבים" }, { text: "מטגנים" }],
  tips: null, view_count: 3, created_by: "u-grandma", created_at: "2026-10-05T00:00:00Z", updated_at: "2026-10-05T00:00:00Z",
};

const scenarios = {
  // Not a test: a populated family for screenshots. ?s=demo&at=%23/r/m1
  async demo() {
    const me = { user_id: "u-me", display_name: "אלישיב", email: "me@example.com", role: "admin", joined_at: "2026-10-01T00:00:00Z" };
    const cake = {
      ...grandmaRecipe, id: "m1", title: "עוגת גבינה אפויה", category_id: 7, secondary_category_id: 9, created_by: "u-me",
      description: "העוגה של דודה מכל יום הולדת", source: "דודה שרה", prep_minutes: 30, cook_minutes: 60, servings: 12, difficulty: "medium",
      tags: ["שבועות", "חלבי"], tips: "אפשר להקפיא עד חודש.\nהכי טעימה למחרת.", created_at: "2026-11-20T00:00:00Z",
      ingredients: [{ group: "לבצק" }, { qty: 2, unit: "כוסות", name: "קמח" }, { qty: 0.5, unit: "כוס", name: "סוכר" }, { qty: 200, unit: "גרם", name: "חמאה", note: "קרה" },
        { group: "למילוי" }, { qty: 750, unit: "גרם", name: "גבינה לבנה 5%" }, { qty: 4, name: "ביצים" }, { qty: 1, unit: "כף", name: "תמצית וניל" }],
      steps: [{ text: "מערבבים קמח, סוכר וחמאה עד לקבלת פירורים, ומשטחים בתחתית תבנית." }, { text: "מערבבים את חומרי המילוי ויוצקים על הבצק." }, { text: "אופים בחום 170 מעלות כשעה, עד שהמרכז כמעט יציב." }],
    };
    const data = createFakeData({ user: { id: "u-me", email: "me@example.com" }, members: [me, grandma], recipes: [structuredClone(grandmaRecipe), cake], familyName: "משפחת חזן" });
    const at = new URLSearchParams(location.search).get("at");
    if (at === "login") data._state.user = null;
    start({ data, config: { googleSignIn: true } });
    if (at && at !== "login") {
      await sleep(300);
      location.hash = at;
      await sleep(400);
      const step = new URLSearchParams(location.search).get("step");
      if (step) { byText(".wiz-steps button", step)?.click(); await sleep(200); }
    }
  },

  async unconfigured() {
    await start({ data: null, config: {} });
    ok(byText("p", "האתר בהקמה"), "unconfigured site shows setup message");
    ok($("#nav").hidden, "no navigation before setup");
  },

  async owner() {
    const data = createFakeData();
    const s = data._state;
    start({ data, config: { googleSignIn: true, emailCodes: true } });

    // --- sign in with an email code ---
    await until(() => $("input[name=email]"), "login screen");
    ok(byText("button", "Google"), "Google button shown when enabled");
    type($("input[name=email]"), "not-an-email");
    $("input[name=email]").form.requestSubmit();
    await until(() => toastText().includes("מייל תקינה"), "invalid email rejected");
    type($("input[name=email]"), "dad@example.com");
    $("input[name=email]").form.requestSubmit();
    await until(() => $("input[name=code]"), "code screen");
    ok(s.sentTo === "dad@example.com", "email code requested");
    type($("input[name=code]"), "000000");
    $("form").requestSubmit();
    await until(() => toastText().includes("הקוד שגוי"), "wrong code rejected");
    type($("input[name=code]"), "123456");
    $("form").requestSubmit();

    // --- first person creates the family ---
    await until(() => byText("h1", "ברוכים הבאים"), "create-family screen");
    $("form").requestSubmit();
    await until(() => toastText().includes("איך לקרוא לך"), "name required");
    type($("input[name=name]"), "אבא");
    type($("input[name=family]"), "משפחת כהן");
    $("form").requestSubmit();
    await until(() => $$(".cat-tile").length === 10, "home with 10 categories");
    ok($(".page-title").textContent === "משפחת כהן", "family name on home");
    ok(s.members[0].role === "admin", "creator is admin");
    ok($(".empty-card"), "empty state invites first recipe");
    ok($$(".nav-item").length === 4 && $(".nav-add"), "bottom nav with add button");

    // --- live update: grandma adds a recipe elsewhere ---
    s.members.push(grandma);
    s.recipes.push(structuredClone(grandmaRecipe));
    s.notify();
    await until(() => byText(".recent .card-title", "קציצות של סבתא"), "live update shows grandma's recipe");
    ok(byText(".cat-tile", "עוף ובשר").textContent.includes("מתכון אחד"), "category count updated");

    // --- add a recipe with the wizard ---
    await go("#/new", () => $(".wiz-steps"), "wizard");
    click(byText(".wiz-nav button", "הבא"), "next");
    await until(() => !$(".form-errors").hidden, "details errors");
    ok($(".form-errors").textContent.includes("חסר שם") && $(".form-errors").textContent.includes("בחרו קטגוריה"), "step 1 validation");
    const inputs = $$(".stack input, .stack textarea, .stack select");
    type(inputs[0], "עוגת גבינה");
    const [cat] = $$(".stack select");
    cat.value = "7";
    cat.dispatchEvent(new Event("change"));
    type(byText(".field", "זמן הכנה").querySelector("input"), "20");
    type(byText(".field", "זמן בישול").querySelector("input"), "50");
    type(byText(".field", "מספר מנות").querySelector("input"), "10");
    click(byText(".segmented button", "בינוני"), "difficulty");
    type(byText(".field", "תגיות").querySelector("input"), "לשבועות, חלבי");
    ok(JSON.parse(localStorage.getItem("recipes.draft.new")).title === "עוגת גבינה", "draft autosaved");
    click(byText(".wiz-nav button", "הבא"), "next");
    await until(() => byText(".rows-editor summary", "הדבקת"), "ingredients step");

    click(byText(".wiz-nav button", "הבא"), "next");
    await until(() => !$(".form-errors").hidden && $(".form-errors").textContent.includes("מצרך"), "needs an ingredient");
    $(".paste").open = true;
    type($(".paste textarea"), "לבצק:\n2 כוסות קמח\n1/2 כוס סוכר\nלמילוי:\n500 גרם גבינה לבנה\n3 ביצים");
    click(byText(".paste button", "הוספה"), "paste add");
    await until(() => $$(".rows .row").length === 6, "6 pasted rows");
    ok($$(".row-group").length === 2, "2 ingredient groups");
    // move "1/2 כוס סוכר" above "2 כוסות קמח"
    click($$(".rows .row")[2].querySelector("[aria-label='הזזה למעלה']"), "move up");
    await until(() => $$(".rows .row-input")[1].value === "1/2 כוס סוכר", "row moved up");
    click(byText(".wiz-nav button", "הבא"), "next");
    await until(() => byText(".rows-editor summary", "הדבקת") && $$(".rows textarea").length, "steps step");

    $(".paste").open = true;
    type($(".paste textarea"), "1. מכינים בצק\n2. מוסיפים מילוי\n3. אופים 50 דקות");
    click(byText(".paste button", "הוספה"), "paste steps");
    await until(() => $$(".rows .row").length === 3, "3 steps");
    ok($$(".rows textarea")[0].value === "מכינים בצק", "step numbering stripped");
    type(byText(".field", "טיפים").querySelector("textarea"), "אפשר להקפיא");
    click(byText(".wiz-nav button", "הבא"), "next");
    await until(() => $(".preview .recipe"), "preview");
    ok($(".preview .page-title").textContent === "עוגת גבינה", "preview title");
    ok($$(".preview .ingredients li:not(.ing-group)").length === 4 && $$(".preview .ing-group").length === 2, "preview ingredients");
    ok($(".preview .ingredients").textContent.includes("½ כוס סוכר"), "fraction shown as ½");

    click(byText(".wiz-nav button", "פרסום"), "publish");
    await until(() => location.hash.startsWith("#/r/") && $(".recipe") && !$(".preview"), "recipe page after publish");
    const id = decodeURIComponent(location.hash.slice(4));
    const saved = s.recipes.find((r) => r.id === id);
    ok(saved.title === "עוגת גבינה" && saved.category_id === 7 && saved.servings === 10 && saved.difficulty === "medium", "saved fields");
    ok(saved.ingredients[1].qty === 0.5 && saved.ingredients[1].unit === "כוס" && saved.ingredients[0].group === "לבצק", "ingredients stored structured");
    ok(saved.tags.join() === "לשבועות,חלבי" && saved.tips === "אפשר להקפיא", "tags and tips saved");
    ok(localStorage.getItem("recipes.draft.new") === null, "draft cleared after publish");
    ok(toastText().includes("פורסם"), "publish message");

    // --- recipe page ---
    ok(byText(".tab", "מצרכים (4)") && byText(".tab", "אופן ההכנה (3)"), "tabs with counts");
    ok($(".panels").classList.contains("show-ingredients"), "ingredients tab first");
    click(byText(".tab", "אופן ההכנה"), "steps tab");
    ok($(".panels").classList.contains("show-steps"), "switched to steps");
    ok(byText(".recipe-actions a", "עריכה") && byText(".recipe-actions button", "מחיקה"), "author sees edit and delete");
    ok(s.views >= 1, "opening counts a view");

    // --- someone else's recipe ---
    await go("#/r/g1", () => byText(".page-title", "קציצות"), "grandma's recipe");
    ok(!$(".recipe-actions"), "no edit/delete on others' recipes");
    ok(byText(".byline", "סבתא רחל"), "author shown");
    await go("#/edit/g1", () => byText(".empty", "אפשר לערוך רק"), "edit of others' recipe refused");

    // --- edit my recipe ---
    await go(`#/edit/${id}`, () => $(".wiz-steps"), "edit wizard");
    ok($$(".stack input")[0].value === "עוגת גבינה", "edit form prefilled");
    type($$(".stack input")[0], "עוגת גבינה אפויה");
    click(byText(".wiz-steps button", "תצוגה מקדימה"), "jump to preview");
    await until(() => $(".preview"), "edit preview");
    click(byText(".wiz-nav button", "שמירת"), "save edit");
    await until(() => byText(".page-title", "עוגת גבינה אפויה") && !$(".preview"), "edited title shown");
    ok(s.recipes.find((r) => r.id === id).title === "עוגת גבינה אפויה", "edit saved");
    ok(s.recipes.find((r) => r.id === id).ingredients.length === 6, "edit kept ingredients");

    // --- search ---
    await go("#/search", () => $(".search-input"), "search");
    type($(".search-input"), "גבינה");
    await until(() => $$(".card-list .card").length === 1, "search by name/ingredient");
    type($(".search-input"), "בשר טחון");
    await until(() => byText(".card-list .card", "קציצות"), "search by ingredient");
    type($(".search-input"), "רחל");
    await until(() => $$(".card-list .card").length === 1 && byText(".card-list .card", "קציצות"), "search by author");
    await go("#/search?tag=" + encodeURIComponent("לשבת"), () => $$(".card-list .card").length === 1 && $(".chip-on, .chip[aria-pressed=true]"), "tag filter from link");

    // --- category page ---
    await go("#/c/7", () => byText(".page-title", "אפייה"), "category page");
    ok($$(".card").length === 1, "1 recipe in אפייה");
    ok($(".toolbar select").options.length === 3, "3 sort options");
    click(byText(".toolbar button", "רשת"), "grid toggle");
    await until(() => $(".card-grid"), "grid view");
    click(byText(".toolbar button", "רשימה"), "list toggle");
    await until(() => $(".card-list"), "list view");

    // --- profile & family admin ---
    await go("#/profile", () => byText("h2", "בני המשפחה"), "profile");
    await until(() => $(".invite-code").textContent === "ABC234", "invite code shown to admin");
    ok($(".invite-link").textContent.endsWith("?join=ABC234"), "invite link");
    ok(decodeURIComponent($(".btn-mail").href).includes("?join=ABC234"), "email button carries the family link");
    const roleSelect = byText(".member", "סבתא רחל").querySelector("select");
    roleSelect.value = "viewer";
    roleSelect.dispatchEvent(new Event("change"));
    await until(() => s.members.find((m) => m.user_id === "u-grandma").role === "viewer", "admin changed role");
    click(byText(".panel-box .btn-link", "קישור חדש"), "new link");
    click(byText(".confirm button", "החלפה"), "confirm new code");
    await until(() => $(".invite-code").textContent === "NEW567", "invite code replaced");

    const myName = $(".inline-form input");
    type(myName, "אבא יוסי");
    click(byText(".inline-form button", "שמירה"), "save name");
    await until(() => s.members[0].display_name === "אבא יוסי", "renamed self");

    const newCat = $(".cat-admin-new .cat-admin-name");
    type(newCat, "לשבת");
    click(byText(".cat-admin-new button", "הוספה"), "add category");
    await until(() => s.categories.length === 11 && byText(".cat-admin-row", "") && $$(".cat-admin-row").length === 11, "category added");

    const bakingRow = $$(".cat-admin-row").find((r) => r.querySelector(".cat-admin-name").value === "אפייה");
    click(bakingRow.querySelector("[aria-label='מחיקת אפייה']"), "delete category");
    ok(bakingRow.querySelector(".confirm").textContent.includes("1 מתכונים יעברו"), "asks where recipes go");
    bakingRow.querySelector(".confirm select").value = "6";
    click(bakingRow.querySelector(".confirm .btn-danger"), "confirm delete category");
    await until(() => !s.categories.some((c) => c.name === "אפייה"), "category deleted");
    ok(s.recipes.find((r) => r.id === id).category_id === 6, "recipe moved to קינוחים");

    // --- delete my recipe ---
    await go(`#/r/${id}`, () => byText(".recipe-actions button", "מחיקה"), "my recipe");
    click(byText(".recipe-actions button", "מחיקה"), "delete");
    ok(!$(".recipe-actions .confirm").hidden && byText(".confirm", "למחוק את המתכון?"), "asks to confirm");
    click(byText(".confirm .btn-danger", "מחיקה"), "confirm delete");
    await until(() => !s.recipes.some((r) => r.id === id) && location.hash === "#/c/6", "recipe deleted");
  },

  async linklogin() {
    const data = createFakeData();
    start({ data, config: {} });
    await until(() => $("input[name=email]"), "login screen");
    ok(!byText("button", "Google"), "no Google button when not enabled");
    ok(byText("button", "קישור כניסה"), "asks to send a link");
    ok($(".paste-link") && !$(".paste-link").open, "paste-link option always offered (closed)");

    // hitting the hourly email limit opens the paste option
    data._state.rateLimited = true;
    type($("input[name=email]"), "mom@example.com");
    $("input[name=email]").form.requestSubmit();
    await until(() => toastText().includes("יותר מדי מיילים"), "rate-limit message");
    ok($(".paste-link").open, "paste-link opened after rate limit");
    data._state.rateLimited = false;

    type($("input[name=email]"), "mom@example.com");
    $("input[name=email]").form.requestSubmit();
    await until(() => byText("p", "לחצו על הקישור"), "check-your-email screen");
    ok(!$("input[name=code]"), "no code box when emails have no code");
    ok(data._state.sentTo === "mom@example.com", "link requested");

    // paste the link from the email (home-screen app / other browser)
    $(".paste-link").open = true;
    type($("input[name=link]"), "not a link");
    $(".paste-link form").requestSubmit();
    await until(() => toastText().includes("קישור הכניסה"), "garbage link rejected");
    type($("input[name=link]"), "https://x.supabase.co/auth/v1/verify?token=bad&type=magiclink&redirect_to=https://e.x/");
    $(".paste-link form").requestSubmit();
    await until(() => toastText().includes("שגוי"), "wrong token rejected");
    type($("input[name=link]"), "Sign in: https://x.supabase.co/auth/v1/verify?token=good-token&type=signup&redirect_to=https://e.x/");
    $(".paste-link form").requestSubmit();
    await until(() => byText("h1", "ברוכים הבאים"), "pasted link signs in");
    ok(data._state.user?.email === "mom@example.com", "signed in with pasted link");
  },

  async passwordlogin() {
    const data = createFakeData({
      members: [{ user_id: "u-savta", display_name: "סבתא רחל", login_name: "סבתא רחל", role: "member", email: null, joined_at: "2026-10-01T00:00:00Z" }],
      recipes: [structuredClone(grandmaRecipe)],
      logins: { "סבתא רחל": { id: "u-savta", password: "abc123" } },
    });
    start({ data, config: {} });
    await until(() => $("input[name=login]"), "name + password login first");
    ok($(".email-login") && !$(".email-login").open, "email sign-in tucked away");
    $("input[name=login]").form.requestSubmit();
    await until(() => toastText().includes("כתבו שם וסיסמה"), "empty login refused");
    type($("input[name=login]"), "סבתא רחל");
    type($("input[name=password]"), "wrong1");
    $("input[name=login]").form.requestSubmit();
    await until(() => toastText().includes("השם או הסיסמה שגויים"), "wrong password refused");
    type($("input[name=login]"), "  סבתא   רחל ");
    type($("input[name=password]"), "abc123");
    $("input[name=login]").form.requestSubmit();
    await until(() => $$(".cat-tile").length === 10, "signed in with name + password");
    ok(byText(".home-head", "סבתא רחל"), "greeted by name");
    await go("#/profile", () => byText("h2", "הפרטים שלי"), "profile");
    ok(byText(".panel-box p", "שם כניסה: סבתא רחל"), "shows login name");
    ok(!byText("h2", "הוספת בן/בת משפחה"), "members can't add people");
    const mine = byText("details summary", "החלפת סיסמה").parentElement;
    mine.open = true;
    type(mine.querySelector("input"), "newpass1");
    click(byText("button", "שמירה") && mine.querySelector("button"), "save password");
    await until(() => data._state.logins["סבתא רחל"].password === "newpass1", "changed own password");
  },

  async addmember() {
    const me = { user_id: "u-me", display_name: "אבא", email: "me@example.com", role: "admin", joined_at: "2026-10-01T00:00:00Z" };
    const data = createFakeData({ user: { id: "u-me", email: "me@example.com" }, members: [me] });
    const s = data._state;
    start({ data, config: {} });
    await until(() => $$(".cat-tile").length === 10, "admin home");
    await go("#/profile", () => byText("h2", "הוספת בן/בת משפחה"), "add-member section");
    const form = $("input[name=role], select[name=role]").form;
    ok(form.elements.password.value.length === 8, "password suggested");
    form.requestSubmit();
    await until(() => toastText().includes("כתבו שם"), "name required");
    type(form.elements.name, "סבא  יוסף");
    form.elements.password.value = "123";
    form.requestSubmit();
    await until(() => toastText().includes("6 תווים"), "short password refused");
    type(form.elements.password, "family7");
    form.elements.role.value = "viewer";
    form.requestSubmit();
    await until(() => $(".login-card"), "login details shown");
    ok($(".login-card").textContent.includes("סבא יוסף") && $(".login-card").textContent.includes("family7"), "card has name and password");
    ok(byText(".login-card button", "וואטסאפ"), "WhatsApp send button");
    const m = s.members.find((x) => x.login_name === "סבא יוסף");
    ok(m && m.role === "viewer" && s.logins["סבא יוסף"].password === "family7", "member created as viewer");
    const row = byText(".member", "סבא יוסף");
    ok(row.textContent.includes('כניסה בשם "סבא יוסף"'), "members list shows login name");
    ok(!$(".member-list").textContent.includes("undefined"), "no stray text in members list");

    // duplicate name
    const form2 = $("select[name=role]").form;
    type(form2.elements.name, "סבא יוסף");
    form2.requestSubmit();
    await until(() => toastText().includes("כבר יש"), "duplicate login name refused");

    // reset password
    click(byText(".member", "סבא יוסף").querySelector("button.btn-small:not(.btn-danger-outline)"), "open reset");
    const box = byText(".member", "סבא יוסף").querySelector(".reset-box");
    ok(!box.hidden, "reset box opened");
    type(box.querySelector("input"), "newpass2");
    click(box.querySelector("button"), "save new password");
    await until(() => s.logins["סבא יוסף"].password === "newpass2" && box.querySelector(".login-card"), "password reset with details card");

    // remove
    const row2 = byText(".member", "סבא יוסף");
    click(row2.querySelector(".btn-danger-outline"), "remove");
    click(row2.querySelector(".confirm .btn-danger"), "confirm remove");
    await until(() => !s.members.some((x) => x.login_name === "סבא יוסף") && !s.logins["סבא יוסף"], "member and login removed");
  },

  async join() {
    const admin = { user_id: "u-admin", display_name: "אבא", email: "a@example.com", role: "admin", joined_at: "2026-10-01T00:00:00Z" };
    const data = createFakeData({ user: { id: "u-new", email: "new@example.com" }, members: [admin], recipes: [{ ...grandmaRecipe, created_by: "u-admin" }],
      reserved: [{ id: 1, name: "דודה מירי", role: "member", previous_user: null }] });
    start({ data, config: {} });
    await until(() => byText("h1", "הצטרפות"), "join screen");
    ok(!location.search.includes("join="), "invite code removed from address bar");
    ok($("input[name=code]").value === "ABC234", "code prefilled from invite link");
    type($("input[name=name]"), "דודה מירי");
    type($("input[name=code]"), "ZZZ999");
    $("form").requestSubmit();
    await until(() => toastText().includes("קוד המשפחה שגוי"), "wrong family code refused");
    type($("input[name=code]"), "abc234");
    type($("input[name=name]"), "מירי");
    $("form").requestSubmit();
    await until(() => toastText().includes("השם הזה לא ברשימה"), "name not on the list refused");
    type($("input[name=name]"), "דודה מירי");
    $("form").requestSubmit();
    await until(() => $$(".cat-tile").length === 10, "joined and sees home");
    ok(data._state.members.find((m) => m.user_id === "u-new").role === "member", "joined as member");
    ok($(".nav-add"), "member can add recipes");
    ok(byText(".home-head", "דודה מירי"), "greeted by name");
    await go("#/profile", () => byText("h2", "בני המשפחה"), "profile");
    ok(!$(".invite-code") && !$(".cat-admin"), "member sees no admin tools");
  },

  // Opening the family link: the name the admin set, and you're in. No email, no password.
  async familylink() {
    const admin = { user_id: "u-admin", display_name: "אבא", email: "a@example.com", role: "admin", joined_at: "2026-10-01T00:00:00Z" };
    const data = createFakeData({ members: [admin], recipes: [{ ...grandmaRecipe, created_by: "u-admin" }],
      reserved: [{ id: 1, name: "דוד משה", role: "viewer", previous_user: null }] });
    start({ data, config: {} });
    await until(() => byText("h1", "הוזמנת"), "family-link screen");
    ok(!location.search.includes("join="), "family code removed from address bar");
    ok(!$("input[type=password]") && !$("input[type=email]"), "no password or email asked");
    $("input[name=name]").form.requestSubmit();
    await until(() => toastText().includes("כתבו את השם"), "name required");
    type($("input[name=name]"), "משה");
    $("input[name=name]").form.requestSubmit();
    await until(() => toastText().includes("השם הזה לא ברשימה"), "name not on the list refused");
    ok(byText("h1", "הוזמנת") && data._state.user, "stays on the name screen to try again");
    const firstUser = data._state.user.id;
    type($("input[name=name]"), "  דוד   משה ");
    $("input[name=name]").form.requestSubmit();
    await until(() => $$(".cat-tile").length === 10, "in the family after typing the exact name");
    ok(data._state.user.id === firstUser, "second try reused the same sign-in");
    const me = data._state.members.find((m) => m.display_name === "דוד משה");
    ok(me && me.role === "viewer" && data._state.user.anonymous, "joined with the role the admin set, no email or password");
    ok(data._state.reserved.length === 0, "the name left the waiting list");
    ok(localStorage.getItem("recipes.joinCode") === null, "family code not kept after joining");
    ok(byText(".home-head", "דוד משה"), "greeted by name");
    await go("#/profile", () => byText("h2", "בני המשפחה"), "profile");
    ok(byText(".panel-box p", "נכנסת עם קישור המשפחה"), "profile says how you came in");
    ok(!byText("summary", "סיסמה"), "no password settings for link users");
    click(byText("button", "יציאה מהחשבון"), "sign out");
    ok(!$(".confirm-block").hidden && data._state.user, "warns before signing out");
    click(byText(".confirm-block button", "ביטול"), "cancel sign out");
    ok(data._state.user && $(".confirm-block").hidden, "still signed in");
  },

  // In the home-screen app (no link to click): paste the link or the code.
  async familylinkpaste() {
    const admin = { user_id: "u-admin", display_name: "אבא", email: "a@example.com", role: "admin", joined_at: "2026-10-01T00:00:00Z" };
    const data = createFakeData({ members: [admin], reserved: [{ id: 1, name: "דודה מירי", role: "member", previous_user: null }] });
    start({ data, config: {} });
    await until(() => $("input[name=familylink]"), "login screen offers the family link first");
    ok($(".password-login") && !$(".password-login").open && $(".email-login") && !$(".email-login").open, "older sign-ins tucked away");
    type($("input[name=familylink]"), "hello");
    $("input[name=familylink]").form.requestSubmit();
    await until(() => toastText().includes("קישור המשפחה"), "garbage refused");
    type($("input[name=familylink]"), "https://elyashivh.github.io/Recipes/?join=zzz999");
    $("input[name=familylink]").form.requestSubmit();
    await until(() => byText("h1", "הוזמנת"), "pasted link opens the name screen");
    data._state.anonymousDisabled = true;
    type($("input[name=name]"), "דודה מירי");
    $("input[name=name]").form.requestSubmit();
    await until(() => toastText().includes("עוד לא הופעלה"), "clear message when link sign-in is off in Supabase");
    data._state.anonymousDisabled = false;
    $("input[name=name]").form.requestSubmit();
    await until(() => byText("h1", "הצטרפות") && toastText().includes("קוד המשפחה שגוי"), "wrong code: asks for the code");
    type($("input[name=name]"), "דודה מירי");
    type($("input[name=code]"), "ABC234");
    $("form").requestSubmit();
    await until(() => $$(".cat-tile").length === 10, "joined with the right code");
  },

  // The admin sets names in advance, sends the link, and lets someone back in after they lost their sign-in.
  async reservednames() {
    const me = { user_id: "u-me", display_name: "אבא", email: "me@example.com", role: "admin", joined_at: "2026-10-01T00:00:00Z" };
    const moshe = { user_id: "anon-old", display_name: "דוד משה", email: null, role: "member", joined_at: "2026-10-02T00:00:00Z" };
    const soup = { ...grandmaRecipe, id: "s1", title: "המרק של משה", created_by: "anon-old" };
    const data = createFakeData({ user: { id: "u-me", email: "me@example.com" }, members: [me, moshe], recipes: [soup] });
    const s = data._state;
    start({ data, config: {} });
    await until(() => $$(".cat-tile").length === 10, "admin home");
    await go("#/profile", () => byText(".reserved-list li", "אין שמות"), "waiting list (empty)");
    const form = $("input[name=reserve-name]").form;
    ok([...form.elements["reserve-role"].options].map((o) => o.value).join() === "member,viewer", "link names are member or viewer");
    form.requestSubmit();
    await until(() => toastText().includes("כתבו שם"), "name required");
    type(form.elements["reserve-name"], "  סבתא   רחל ");
    form.elements["reserve-role"].value = "viewer";
    form.requestSubmit();
    await until(() => byText(".reserved-list .member-name", "סבתא רחל"), "name added to the waiting list");
    ok(s.reserved[0].name === "סבתא רחל" && s.reserved[0].role === "viewer", "saved tidy, with the role");
    ok(form.elements["reserve-name"].value === "", "form cleared");
    const mail = byText(".reserved-list li", "סבתא רחל").querySelector("a.btn-mail");
    ok(decodeURIComponent(mail.href).includes("?join=ABC234") && decodeURIComponent(mail.href).includes("את השם: סבתא רחל"), "email has the link and the name to type");
    type(form.elements["reserve-name"], "סבתא רחל");
    form.requestSubmit();
    await until(() => toastText().includes("כבר יש"), "duplicate name refused");
    type(form.elements["reserve-name"], "אבא");
    form.requestSubmit();
    await until(() => toastText().includes("כבר יש") && s.reserved.length === 1, "name of someone already in the family refused");
    click(byText(".reserved-list li", "סבתא רחל").querySelector(".btn-danger-outline"), "cancel name");
    await until(() => byText(".reserved-list li", "אין שמות") && !s.reserved.length, "name taken off the list");
    ok(!byText(".member", "אבא (את/ה)").querySelector(".btn-again"), "no 'back in' for yourself");

    // back in: moshe lost his sign-in
    const row = byText(".member", "דוד משה");
    click(row.querySelector(".btn-again"), "open back-in");
    click(byText(".member", "דוד משה").querySelector(".confirm .btn-primary"), "confirm back-in");
    await until(() => byText(".reserved-list .member-name", "דוד משה"), "name back on the waiting list");
    ok(!s.members.some((m) => m.user_id === "anon-old") && s.reserved[0].previous_user === "anon-old", "old sign-in out, name waiting");
    ok(byText(".reserved-list li", "דוד משה").textContent.includes("יחזרו"), "list says the recipes will come back");

    // moshe opens the link again in a new browser
    s.user = null;
    localStorage.setItem("recipes.joinCode", "ABC234");
    await data.signInWithFamilyLink();
    await data.joinFamily("ABC234", "דוד משה");
    ok(s.recipes[0].created_by === s.user.id && s.members.some((m) => m.user_id === s.user.id && m.display_name === "דוד משה"), "back in, with his recipes");
  },

  async viewer() {
    const data = createFakeData({
      user: { id: "u-grandpa", email: "gp@example.com" },
      members: [{ user_id: "u-grandpa", display_name: "סבא", role: "viewer", email: "gp@example.com", joined_at: "2026-10-01T00:00:00Z" }, grandma],
      recipes: [structuredClone(grandmaRecipe)],
    });
    start({ data, config: {} });
    await until(() => $$(".cat-tile").length === 10, "viewer home");
    ok(!$(".nav-add"), "viewer has no add button");
    await go("#/new", () => byText(".empty", "אין לך הרשאה"), "viewer cannot open wizard");
    await go("#/r/g1", () => byText(".page-title", "קציצות"), "viewer reads recipe");
    ok(!$(".recipe-actions"), "viewer has no edit tools");
  },

  async offline() {
    const user = { id: "u-dad", email: "d@example.com" };
    const members = [{ user_id: "u-dad", display_name: "אבא", role: "admin", email: "d@example.com", joined_at: "2026-10-01T00:00:00Z" }];
    localStorage.setItem("recipes.cache.u-dad", JSON.stringify({
      family: { name: "משפחת כהן" }, members, categories: [{ id: 1, name: "עוף ובשר", icon: "🍗", color: "#c0392b", sort: 1, hidden: false }],
      recipes: [structuredClone(grandmaRecipe)],
    }));
    const data = createFakeData({ user, members, offline: true });
    start({ data, config: {} });
    await until(() => !$("#banner").hidden, "offline banner");
    ok($("#banner").textContent.includes("אין חיבור"), "offline message");
    ok(byText(".recent .card-title", "קציצות"), "cached recipes readable offline");
    await go("#/r/g1", () => byText(".ingredients", "בשר טחון"), "cached recipe opens offline");
  },
};

(async () => {
  try {
    localStorage.clear();
    if (scenario === "join" || scenario === "familylink") history.replaceState(null, "", location.pathname + `?s=${scenario}&join=ABC234`);
    await scenarios[scenario]();
    done(`PASS [${scenario}] ${log.length} checks`);
  } catch (e) {
    if (!document.title.startsWith("FAIL")) done(`FAIL [${scenario}] ${e.message}`);
  }
})();
