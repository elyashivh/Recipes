// In-memory stand-in for data.js, used by the browser tests. Enforces the same rules as the database.
import { OfflineError, parseEmailLink, normalizeLoginName } from "../data.js";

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
      if (code.toUpperCase() !== s.code) throw new Error("קוד המשפחה שגוי. בדקו שהעתקתם את כל הקישור.");
      s.members.push({ user_id: s.user.id, display_name: name, email: s.user.email, role: "member", joined_at: now() });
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
