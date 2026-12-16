// All communication with Supabase. The app only talks to this object, so tests can swap in a fake.

const RECIPE_FIELDS = [
  "title", "category_id", "secondary_category_id", "description", "source", "prep_minutes", "cook_minutes",
  "servings", "difficulty", "tags", "ingredients", "steps", "tips",
];
const CATEGORY_FIELDS = ["name", "icon", "color", "sort", "hidden"];

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));

export class OfflineError extends Error {}

// Name-and-password logins: Supabase needs an email, so a login name maps to a made-up internal address.
// "סבתא רחל" -> "u<32 hex>@family.invalid" (".invalid" can never receive mail). Spacing/case don't matter.
export function normalizeLoginName(name) {
  return String(name).normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

export async function loginEmail(name) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizeLoginName(name)));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `u${hex.slice(0, 32)}@family.invalid`;
}

// The family link ("...?join=ABC234") or just the code -> "ABC234". null if neither.
export function parseFamilyLink(text) {
  const t = String(text ?? "").trim();
  const fromLink = t.match(/[?&#]join=([A-Za-z0-9]{6})(?![A-Za-z0-9])/);
  if (fromLink) return fromLink[1].toUpperCase();
  return /^[A-Za-z0-9]{6}$/.test(t) ? t.toUpperCase() : null;
}

// ".../auth/v1/verify?token=abc&type=magiclink&redirect_to=..." -> {tokenHash: "abc", type: "magiclink"}
export function parseEmailLink(link) {
  let url;
  try {
    url = new URL(String(link).trim().match(/https?:\/\/\S+/)?.[0] || "");
  } catch {
    throw new Error("זה לא נראה כמו קישור הכניסה מהמייל. העתיקו את כל הקישור.");
  }
  const tokenHash = url.searchParams.get("token") || url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") || "magiclink";
  if (!tokenHash || !/^(magiclink|signup|invite|email)$/.test(type)) {
    throw new Error("זה לא נראה כמו קישור הכניסה מהמייל. העתיקו את כל הקישור.");
  }
  return { tokenHash, type };
}

// Why the family link didn't let someone in. reason: "code" or "name".
export function joinError(result) {
  const e = result === "wrong_name"
    ? new Error("השם הזה לא ברשימה. כתבו אותו בדיוק כמו שקיבלתם ממנהל/ת המשפחה, או בקשו ממנו/ה להוסיף אותו.")
    : new Error("קוד המשפחה שגוי. בדקו שהעתקתם את כל הקישור.");
  e.reason = result === "wrong_name" ? "name" : "code";
  return e;
}

function friendly(error) {
  const msg = error?.message || String(error);
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg)) {
    return new OfflineError("אין חיבור לאינטרנט. נסו שוב כשהחיבור יחזור.");
  }
  if (/row-level security|permission denied/i.test(msg)) return new Error("אין לך הרשאה לפעולה הזו.");
  if (error?.code === "PGRST116") return new Error("המתכון לא נמצא, או שאין לך הרשאה לערוך אותו.");
  if (/rate limit|too many/i.test(msg)) return new Error("נשלחו יותר מדי בקשות. נסו שוב בעוד כמה דקות.");
  if (/invalid login credentials/i.test(msg)) return new Error("השם או הסיסמה שגויים.");
  if (/expired|invalid.*(otp|token)/i.test(msg)) return new Error("הקוד שגוי או שפג תוקפו. בקשו קוד חדש.");
  return new Error(msg);
}

async function run(promise) {
  let res;
  try {
    res = await promise;
  } catch (e) {
    throw friendly(e);
  }
  if (res.error) throw friendly(res.error);
  return res.data;
}

export function createSupabaseData(sb) {
  return {
    // ----- sign-in -----
    async getUser() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      return u ? { id: u.id, email: u.email || null, anonymous: Boolean(u.is_anonymous) } : null;
    },
    onSignOut(cb) {
      sb.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") cb(); });
    },
    sendEmailCode: (email, redirectTo) =>
      run(sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } })),
    verifyEmailCode: (email, token) => run(sb.auth.verifyOtp({ email, token, type: "email" })),
    // Sign in with the link from the email, pasted into the app. Needed where the link would otherwise open in a
    // different browser (e.g. the iPhone home-screen app keeps its own sign-in, separate from Safari).
    verifyEmailLink(link) {
      const { tokenHash, type } = parseEmailLink(link);
      return run(sb.auth.verifyOtp({ token_hash: tokenHash, type }));
    },
    // "name" is a login name the admin created, or an email (for accounts that set a password).
    async signInWithPassword(name, password) {
      const email = name.includes("@") ? name.trim() : await loginEmail(name);
      return run(sb.auth.signInWithPassword({ email, password }));
    },
    setMyPassword: (password) => run(sb.auth.updateUser({ password })),
    signInWithGoogle: (redirectTo) => run(sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } })),
    // Entering with the family link: a sign-in with no email or password, kept in this browser.
    // Needs "Allow anonymous sign-ins" on in Supabase (Authentication → Sign In / Providers).
    async signInWithFamilyLink() {
      try {
        return await run(sb.auth.signInAnonymously());
      } catch (e) {
        if (/anonymous.*disabled|disabled.*anonymous/i.test(e.message)) {
          throw new Error("הכניסה עם קישור עוד לא הופעלה. מנהל/ת האתר צריך להפעיל אותה ב-Supabase.");
        }
        throw e;
      }
    },
    signOut: () => sb.auth.signOut(),

    // ----- family -----
    familyStatus: () => run(sb.rpc("family_status")),
    createFamily: (displayName, familyName) =>
      run(sb.rpc("create_family", { p_display_name: displayName, p_family_name: familyName })),
    // Entering needs the family code and one of the names the admin set (supabase/004-reserved-names.sql).
    async joinFamily(code, name) {
      let result;
      try {
        result = await run(sb.rpc("join_family_by_name", { p_code: code, p_name: name }));
      } catch (e) {
        // A database without 004 yet: the older call (false = wrong code).
        if (!/join_family_by_name|PGRST202|schema cache/i.test(e.message)) throw e;
        const joined = await run(sb.rpc("join_family", { p_code: code, p_display_name: name }));
        result = joined === false ? "wrong_code" : "ok";
      }
      if (result === "ok") return;
      throw joinError(result);
    },
    reservedNames: () => run(sb.rpc("reserved_names_list")),
    reserveName: (name, role) => run(sb.rpc("reserve_name", { p_name: name.trim().replace(/\s+/g, " "), p_role: role })),
    unreserveName: (id) => run(sb.rpc("unreserve_name", { p_id: id })),
    letBackIn: (userId) => run(sb.rpc("let_back_in", { p_user: userId })),

    async loadAll() {
      const [family, members, categories, recipes] = await Promise.all([
        run(sb.from("family").select("name").single()),
        run(sb.from("members").select("user_id, display_name, login_name, email, role, joined_at")),
        run(sb.from("categories").select("*").order("sort").order("id")),
        run(sb.from("recipes").select("*").order("created_at", { ascending: false }).limit(5000)),
      ]);
      return { family, members, categories, recipes };
    },

    // ----- recipes -----
    saveRecipe(recipe) {
      const fields = pick(recipe, RECIPE_FIELDS);
      if (recipe.id) return run(sb.from("recipes").update(fields).eq("id", recipe.id).select().single());
      return run(sb.from("recipes").insert(fields).select().single());
    },
    async deleteRecipe(id) {
      const rows = await run(sb.from("recipes").delete().eq("id", id).select("id"));
      if (!rows.length) throw new Error("המתכון לא נמצא, או שאין לך הרשאה למחוק אותו.");
    },
    bumpView: (id) => run(sb.rpc("bump_view", { p_recipe: id })),

    // ----- members -----
    updateMyName: (userId, name) => run(sb.from("members").update({ display_name: name }).eq("user_id", userId)),
    setMemberRole: (userId, role) => run(sb.from("members").update({ role }).eq("user_id", userId)),
    removeMember: (userId) => run(sb.rpc("remove_member", { p_user: userId })),
    async createFamilyUser({ loginName, displayName, password, role }) {
      return run(sb.rpc("create_family_user", {
        p_login_email: await loginEmail(loginName),
        p_login_name: loginName.trim().replace(/\s+/g, " "),
        p_display_name: displayName.trim(),
        p_password: password,
        p_role: role,
      }));
    },
    setUserPassword: (userId, password) => run(sb.rpc("set_family_user_password", { p_user: userId, p_password: password })),
    inviteCode: () => run(sb.rpc("invite_code")),
    newInviteCode: () => run(sb.rpc("new_invite_code")),
    renameFamily: (name) => run(sb.from("family").update({ name }).eq("id", 1)),

    // ----- categories -----
    saveCategory(cat) {
      const fields = pick(cat, CATEGORY_FIELDS);
      if (cat.id) return run(sb.from("categories").update(fields).eq("id", cat.id).select().single());
      return run(sb.from("categories").insert(fields).select().single());
    },
    deleteCategory: (id, replacementId) => run(sb.rpc("delete_category", { p_id: id, p_replacement: replacementId })),

    // ----- live updates: calls onChange when anyone in the family changes something -----
    subscribe(onChange) {
      const channel = sb.channel("family-changes");
      for (const table of ["recipes", "categories", "members"]) {
        channel.on("postgres_changes", { event: "*", schema: "public", table }, onChange);
      }
      channel.subscribe();
      return () => sb.removeChannel(channel);
    },
  };
}
