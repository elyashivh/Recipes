# המתכונים של המשפחה — Family Recipes

A Hebrew recipe website for the family: https://elyashivh.github.io/Recipes/

Every recipe has **מצרכים** (ingredients) and **אופן ההכנה** (preparation steps).
Anyone with the link can read; only the owner can add, edit or delete recipes.

## Adding recipes from the website

1. Open the site and tap **כניסת מנהל** at the bottom.
2. Follow the steps on that page to create a GitHub token (one time per device):
   fine-grained token → *Only select repositories* → **Recipes** → *Permissions* → **Contents: Read and write**.
3. Paste it and tap **כניסה**. A **+ מתכון חדש** button appears; recipe pages get an **עריכה** button.

Saving commits `recipes.json` to `main`, which redeploys the site. Family members see the change
within a minute or two. The token is stored only in that browser; **יציאה ממצב מנהל** removes it.

## How it works

| File | What it is |
| --- | --- |
| `recipes.json` | All recipes |
| `index.html`, `style.css`, `app.js` | The website (Hebrew, right-to-left) |
| `github.js` | Reads/writes `recipes.json` through the GitHub API (owner only) |
| `recipe-rules.js` | Recipe rules shared by the website form and the deploy check |
| `scripts/validate.mjs`, `scripts/test.mjs` | Deploy check and tests |
| `.github/workflows/deploy.yml` | On every push to `main`: test, validate, publish to GitHub Pages |

If `recipes.json` has a mistake, the deploy stops and the live site stays as it was.

### Recipe format

```json
{
  "id": "עוגת-גבינה",
  "title": "עוגת גבינה של סבתא",
  "description": "optional",
  "servings": "8",
  "time": "שעה",
  "from": "סבתא",
  "tags": ["קינוח"],
  "ingredients": ["500 גרם גבינה", "3 ביצים"],
  "steps": ["מחממים תנור ל-170 מעלות.", "מערבבים ואופים 50 דקות."],
  "notes": "optional"
}
```

Required: `id` (letters, numbers, dashes — used in the link), `title`, `ingredients`, `steps`.

## Running locally

```sh
node scripts/test.mjs && node scripts/validate.mjs
python3 -m http.server 8000   # open http://localhost:8000
```
