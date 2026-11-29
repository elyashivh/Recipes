# ספר המתכונים המשפחתי — Family Recipe Book

A private recipe book for one family: https://elyashivh.github.io/Recipes/

Built to the spec "אפיון אפליקציה: ספר המתכונים המשפחתי", phase 1 (MVP: F1–F3, F5–F8).

- Relatives sign in with a **name and password** that the admin creates for them (פרופיל → הוספת בן/בת משפחה),
  so they never need email. The admin can reset passwords and remove people. Behind the scenes each login name maps
  to a made-up address `u<hash>@family.invalid` that never receives mail.
- Email sign-in (link, or Google) is also available, mainly for the admin. The first person creates the family and
  becomes its admin; people can also join with an invite link or the 6-character family code.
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
   then do the same with [`supabase/002-family-logins.sql`](supabase/002-family-logins.sql).
3. **Authentication → URL Configuration**: set **Site URL** to `https://elyashivh.github.io/Recipes/`
   and add the same address under **Redirect URLs**.
4. Sign-in emails: on the free plan with Supabase's built-in email, the email templates can't be edited, so the
   email is Supabase's English "Sign in / Confirm" message with a link (no code). If you later add a free SMTP
   service (Authentication → SMTP), you can add `{{ .Token }}` to the templates and set `emailCodes: true` in
   `config.js` to also allow typing a code.
5. **Project Settings → API**: copy the **Project URL** and the **anon / publishable** key into [`config.js`](config.js).
   Both are safe to publish; the database only lets in signed-in family members.
6. Open the site and sign in first — you become the family's admin. Then share the invite from **פרופיל**.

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
