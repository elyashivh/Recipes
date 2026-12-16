# ספר המתכונים המשפחתי — Family Recipe Book

A private recipe book for one family: https://elyashivh.github.io/Recipes/

Built to the spec "אפיון אפליקציה: ספר המתכונים המשפחתי", phase 1 (MVP: F1–F3, F5–F8).

- **The family link is the way in, with a name the admin sets.** The admin adds each person's exact name (and
  member or viewer) under **פרופיל → הוספת בן/בת משפחה**, and emails them the family link (the email already says
  which name to type). Whoever opens the link types that name and is in: no email, no password. Spaces at the ends,
  repeated spaces and English capitals don't matter; a name works once, then leaves the waiting list. A name not on
  the list counts as a wrong try, like a wrong code: after 5, that browser must get a fresh link. The browser
  remembers them (a Supabase anonymous sign-in joined to the family). In the home-screen app, which doesn't share
  the browser's sign-in, they paste the link (or the 6-character code) on the first screen. **קישור חדש** stops
  the old link for anyone not yet inside; people already inside stay.
  Someone who entered with the link and lost it (cleared the browser, new phone): the admin presses
  **כניסה מחדש** next to their name, their name goes back on the list, and when they type it again their recipes
  move to the new sign-in. Note: anyone who has the link and knows a name that is still waiting can use it, so send
  the link only to the family and take unused names off the list.
- Older ways in still work, for people who already use them: a **name and password** the admin created
  (each login name maps to a made-up address `u<hash>@family.invalid`), and email sign-in (link, or Google).
  The first person creates the family and becomes its admin.
- Roles: **admin** (invites, roles, categories), **member** (adds recipes), **viewer** (reads only).
  Everyone, admins included, edits and deletes only the recipes they uploaded.
- Recipes have a header (category + optional second category, description, source, times, servings, difficulty, tags),
  **ingredients** (with groups like "לבצק"; amounts stored as numbers, shown as fractions) and **steps**, plus tips.
- Home is a grid of categories with recipe counts and "recently added"; category lists sort by newest, name or
  popularity and filter by tag; search covers names, ingredients and authors, with category/author/tag filters.
- Adding a recipe is a 3-step wizard (details → ingredients → steps → preview) with paste-a-whole-list and a
  saved draft. Hebrew, right-to-left, large text, works on phones, installs to the home screen,
  reads saved recipes offline, and updates live when someone else adds a recipe.

Not yet built (spec phases 2–3): cooking mode and timers, scaling amounts by servings, comments and "הכנתי!",
notifications, WhatsApp sharing of a recipe, import, shopping list, PDF book, version history, saving while offline.

## One-time setup (Supabase, free)

1. Create a free account at https://supabase.com and a **New project** (any name, e.g. `recipes`; pick the
   region closest to you; save the database password somewhere safe).
2. **SQL Editor → New query**: paste all of [`supabase/schema.sql`](supabase/schema.sql) and press **Run**;
   then do the same, in order, with [`supabase/002-family-logins.sql`](supabase/002-family-logins.sql),
   [`supabase/003-family-link.sql`](supabase/003-family-link.sql) and
   [`supabase/004-reserved-names.sql`](supabase/004-reserved-names.sql). None of them deletes family data, and
   003 and 004 are safe to run on a database that already has recipes and members.
3. **Authentication → Sign In / Providers**: turn on **Allow anonymous sign-ins** (needed for the family link).
4. **Authentication → URL Configuration**: set **Site URL** to `https://elyashivh.github.io/Recipes/`
   and add the same address under **Redirect URLs**.
5. Sign-in emails: on the free plan with Supabase's built-in email, the email templates can't be edited, so the
   email is Supabase's English "Sign in / Confirm" message with a link (no code). If you later add a free SMTP
   service (Authentication → SMTP), you can add `{{ .Token }}` to the templates and set `emailCodes: true` in
   `config.js` to also allow typing a code.
6. **Project Settings → API**: copy the **Project URL** and the **anon / publishable** key into [`config.js`](config.js).
   Both are safe to publish; the database only lets in signed-in family members.
7. Open the site and sign in first — you become the family's admin. Then add names and send the family link from **פרופיל**.

Optional: **Google sign-in** (Authentication → Providers → Google, needs a Google Cloud OAuth client), then set
`googleSignIn: true` in `config.js`. Recommended if many relatives join at once: Supabase's built-in email
sends only a few emails per hour; Google sign-in (or your own email service under Authentication → SMTP) avoids that.

## How it's built

| File | What it is |
| --- | --- |
| `index.html`, `style.css`, `app.js` | The app's screens |
| `data.js` | All Supabase calls (sign-in, reading, saving, live updates) |
| `ingredients.js`, `recipe-rules.js` | Ingredient parsing/formatting, recipe rules, search and sort |
| `main.js`, `config.js` | Start-up and connection settings |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app and offline support |
| `supabase/schema.sql` | Tables, access rules, default categories and actions |
| `.github/workflows/deploy.yml` | On every push to `main`: run all tests, then publish to GitHub Pages |
| `.github/workflows/keepalive.yml` | Pings the database every 3 days so the free project isn't paused |

Hosting is GitHub Pages (free, HTTPS) rather than Cloudflare Pages; recipes live only in Supabase, behind
row-level security, so the public code holds no family data.

## Tests

```sh
node scripts/test.mjs        # ingredient parsing, recipe rules, search/sort
./scripts/test-db.sh         # database access rules on a throwaway local PostgreSQL (needs postgres binaries)
node scripts/e2e.mjs         # browser tests in headless Chrome against an in-memory fake (tests/)
```

`tests/e2e.html?s=demo` shows the app with sample data (no database needed) — handy for trying changes locally:
`python3 -m http.server 8000`, then open http://localhost:8000/tests/e2e.html?s=demo.

Backups: the admin can download everything as JSON from **פרופיל → גיבוי**.
