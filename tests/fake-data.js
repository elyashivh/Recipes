// In-memory stand-in for data.js, used by the browser tests. Enforces the same rules as the database.
import { OfflineError, parseEmailLink, normalizeLoginName, joinError } from "../data.js";

const DEFAULT_CATS = [
  ["עוף ובשר", "🍗", "#c0392b"], ["דגים", "🐟", "#2e86c1"], ["מרקים", "🍲", "#d35400"], ["סלטים", "🥗", "#27ae60"],
  ["תוספות", "🍚", "#b7950b"], ["קינוחים", "🍮", "#8e44ad"], ["אפייה", "🥐", "#a0522d"],
  ["מנות פתיחה וממרחים", "🥙", "#16a085"], ["מנות חלביות וצמחוניות", "🧀", "#d4ac0d"], ["משקאות", "🍹", "#e74c8b"],
].map(([name, icon, color], i) => ({ id: i + 1, name, icon, color, sort: i + 1, hidden: false }));

const RECIPE_FIELDS = [
  "title", "category_id", "secondary_category_id", "description", "source", "prep_minutes", "cook_minutes",
  "servings", "difficulty", "tags", "ingredients", "steps", "tips",
];

let clock = Date.parse("2026-11-01T10:00:00Z");
const now = () => new Date((clock += 60000)).toISOString();
const clone = (x) => structuredClone(x);
const deny = () => { throw new Error("אין לך הרשאה לפעולה הזו."); };

export function createFakeData(opts = {}) {
  const s = {
    user: opts.user ?? null,
    code: "ABC234",
    family: { name: opts.familyName ?? "המשפחה שלנו" },
    members: opts.members ?? [],
    categories: clone(DEFAULT_CATS),
    recipes: opts.recipes ?? [],
    offline: Boolean(opts.offline),
    views: 0,
    seq: 0,
    nextCat: 11,
    notify: null,
    logins: opts.logins ?? {}, // normalized login name -> {id, password}
    reserved: opts.reserved ?? [], // names waiting for their first sign-in: {id, name, role, previous_user}
    nextReserved: 100,
    wrongTries: {}, // user id -> wrong codes/names
  };
  const net = async () => {
    await new Promise((r) => setTimeout(r, 15));
    if (s.offline) throw new OfflineError("אין חיבור לאינטרנט. נסו שוב כשהחיבור יחזור.");
  };
  const me = () => s.members.find((m) => m.user_id === s.user?.id);
  const admin = () => { if (me()?.role !== "admin") deny(); };
  const writer = () => { if (!me() || me().role === "viewer") deny(); };
  const fields = (r) => Object.fromEntries(RECIPE_FIELDS.map((k) => [k, r[k] ?? (k === "tags" ? [] : null)]));

  return {
    _state: s,
    async getUser() { return s.user; },
    onSignOut() {},
    async sendEmailCode(email) {
      await net();
      if (s.rateLimited) throw new Error("נשלחו יותר מדי בקשות. נסו שוב בעוד כמה דקות.");
      s.sentTo = email;
    },
    async verifyEmailCode(email, token) {
      await net();
      if (token !== "123456") throw new Error("הקוד שגוי או שפג תוקפו. בקשו קוד חדש.");
      s.user = { id: `u-${email}`, email };
    },
    async verifyEmailLink(link) {
      await net();
      const { tokenHash } = parseEmailLink(link);
      if (tokenHash !== "good-token") throw new Error("הקוד שגוי או שפג תוקפו. בקשו קוד חדש.");
      s.user = { id: `u-${s.sentTo}`, email: s.sentTo };
    },
    async signInWithPassword(name, password) {
      await net();
      const login = s.logins[normalizeLoginName(name)];
      if (!login || login.password !== password) throw new Error("השם או הסיסמה שגויים.");
      s.user = { id: login.id, email: null };
    },
    async setMyPassword(password) {
      await net();
      const entry = Object.values(s.logins).find((l) => l.id === s.user.id);
      if (entry) entry.password = password;
      s.myPassword = password;
    },
    async createFamilyUser({ loginName, displayName, password, role }) {
      await net();
      admin();
      const key = normalizeLoginName(loginName);
      if (s.logins[key]) throw new Error("כבר יש בן משפחה עם שם הכניסה הזה");
      const id = `u-login-${Object.keys(s.logins).length + 1}`;
      s.logins[key] = { id, password };
      s.members.push({ user_id: id, display_name: displayName, login_name: loginName, email: null, role, joined_at: now() });
      return id;
    },
    async setUserPassword(userId, password) {
      await net();
      admin();
      const entry = Object.values(s.logins).find((l) => l.id === userId);
      if (!entry) throw new Error("אפשר לאפס סיסמה רק למי שנכנס עם שם וסיסמה");
      entry.password = password;
    },
    async signInWithGoogle() {},
    async signInWithFamilyLink() {
      await net();
      if (s.anonymousDisabled) throw new Error("הכניסה עם קישור עוד לא הופעלה. מנהל/ת האתר צריך להפעיל אותה ב-Supabase.");
      s.user = { id: `anon-${++s.seq}`, email: null, anonymous: true };
    },
    async signOut() { s.user = null; },

    async familyStatus() { await net(); return { family_exists: s.members.length > 0, role: me()?.role ?? null }; },
    async createFamily(name, familyName) {
      await net();
      if (s.members.length) throw new Error("המשפחה כבר קיימת.");
      s.members.push({ user_id: s.user.id, display_name: name, email: s.user.email, role: "admin", joined_at: now() });
      if (familyName) s.family.name = familyName;
    },
    async joinFamily(code, name) {
      await net();
      if (me()) return;
      if ((s.wrongTries[s.user.id] || 0) >= 5) throw new Error("יותר מדי ניסיונות שגויים. בקשו קישור חדש ממנהל/ת המשפחה.");
      const wrong = (what) => { s.wrongTries[s.user.id] = (s.wrongTries[s.user.id] || 0) + 1; throw joinError(what); };
      if (code.toUpperCase() !== s.code) wrong("wrong_code");
      const r = s.reserved.find((x) => normalizeLoginName(x.name) === normalizeLoginName(name));
      if (!r) wrong("wrong_name");
      s.members.push({ user_id: s.user.id, display_name: r.name, email: s.user.email ?? null, role: r.role, joined_at: now() });
      if (r.previous_user) for (const x of s.recipes) if (x.created_by === r.previous_user) x.created_by = s.user.id;
      s.reserved = s.reserved.filter((x) => x !== r);
    },
    async reservedNames() { await net(); admin(); return clone(s.reserved); },
    async reserveName(name, role) {
      await net();
      admin();
      const n = name.trim().replace(/\s+/g, " ");
      const key = normalizeLoginName(n);
      if (s.reserved.some((x) => normalizeLoginName(x.name) === key) ||
          s.members.some((m) => normalizeLoginName(m.display_name) === key || (m.login_name && normalizeLoginName(m.login_name) === key))) {
        throw new Error("כבר יש בן משפחה עם השם הזה");
      }
      s.reserved.push({ id: s.nextReserved++, name: n, role, previous_user: null, created_at: now() });
    },
    async unreserveName(id) { await net(); admin(); s.reserved = s.reserved.filter((x) => x.id !== id); },
    async letBackIn(uid) {
      await net();
      admin();
      const m = s.members.find((x) => x.user_id === uid);
      if (!m || m.login_name || m.email) throw new Error("כניסה מחדש מתאימה רק למי שנכנס עם קישור המשפחה");
      s.members = s.members.filter((x) => x !== m);
      s.reserved.push({ id: s.nextReserved++, name: m.display_name, role: m.role, previous_user: uid, created_at: now() });
    },
    async loadAll() {
      await net();
      if (!me()) deny();
      return clone({ family: s.family, members: s.members, categories: s.categories, recipes: s.recipes });
    },

    async saveRecipe(r) {
      await net();
      writer();
      if (r.id) {
        const row = s.recipes.find((x) => x.id === r.id);
        if (!row || row.created_by !== s.user.id) throw new Error("המתכון לא נמצא, או שאין לך הרשאה לערוך אותו.");
        Object.assign(row, fields(r), { updated_at: now() });
        return clone(row);
      }
      const row = { id: `r${++s.seq}`, ...fields(r), view_count: 0, created_by: s.user.id, created_at: now(), updated_at: now() };
      s.recipes.push(row);
      return clone(row);
    },
    async deleteRecipe(id) {
      await net();
      writer();
      const row = s.recipes.find((x) => x.id === id);
      if (!row || row.created_by !== s.user.id) throw new Error("המתכון לא נמצא, או שאין לך הרשאה למחוק אותו.");
      s.recipes = s.recipes.filter((x) => x.id !== id);
    },
    async bumpView(id) {
      const row = s.recipes.find((x) => x.id === id);
      if (row) row.view_count++;
      s.views++;
    },

    async updateMyName(uid, name) { await net(); me().display_name = name; },
    async setMemberRole(uid, role) { await net(); admin(); s.members.find((m) => m.user_id === uid).role = role; },
    async removeMember(uid) {
      await net();
      admin();
      s.members = s.members.filter((m) => m.user_id !== uid);
      for (const [k, l] of Object.entries(s.logins)) if (l.id === uid) delete s.logins[k];
    },
    async inviteCode() { await net(); admin(); return s.code; },
    async newInviteCode() { await net(); admin(); s.code = "NEW567"; return s.code; },
    async renameFamily(name) { await net(); admin(); s.family.name = name; },

    async saveCategory(c) {
      await net();
      admin();
      if (c.id) {
        const row = s.categories.find((x) => x.id === c.id);
        Object.assign(row, { name: c.name, icon: c.icon, color: c.color, sort: c.sort, hidden: c.hidden });
        return clone(row);
      }
      const row = { id: s.nextCat++, name: c.name, icon: c.icon, color: c.color, sort: c.sort, hidden: Boolean(c.hidden) };
      s.categories.push(row);
      return clone(row);
    },
    async deleteCategory(id, replacement) {
      await net();
      admin();
      if (!replacement || replacement === id) throw new Error("צריך לבחור קטגוריה אחרת למתכונים");
      for (const r of s.recipes) {
        if (r.secondary_category_id === id) r.secondary_category_id = null;
        if (r.category_id === id) r.category_id = replacement;
      }
      s.categories = s.categories.filter((c) => c.id !== id);
    },

    subscribe(cb) { s.notify = cb; return () => {}; },
  };
}
