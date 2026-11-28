# Family Recipes

A simple recipe website for the family. Every recipe has **ingredients** and **preparation** steps.
Anyone with the link can read the recipes; only the repo owner adds them.

## How it works

- `recipes.json` holds all the recipes.
- `index.html`, `style.css`, `app.js` are the website.
- Every push to `main` runs `.github/workflows/deploy.yml`, which checks `recipes.json`
  and publishes the site to GitHub Pages. Everyone sees the update on their next visit.

## Adding a recipe

Easiest: ask Claude — "add my grandma's cheesecake recipe: …" — and it will add it and open a pull request.

By hand: edit `recipes.json` (on github.com, click the file, then the pencil icon) and add an entry:

```json
{
  "id": "cheesecake",
  "title": "Grandma's Cheesecake",
  "description": "Optional one-line description",
  "servings": "8",
  "time": "1 hr",
  "from": "Grandma",
  "tags": ["dessert"],
  "ingredients": ["500 g cream cheese", "3 eggs"],
  "steps": ["Preheat the oven to 170°C.", "Mix everything and bake for 50 minutes."],
  "notes": "Optional extra tips"
}
```

Required: `id` (letters, numbers, dashes — used in the link), `title`, `ingredients`, `steps`.
Separate recipes with a comma. Hebrew recipes display right-to-left automatically.

If the file has a mistake, the deploy stops and the live site stays as it was. To check locally:
`node scripts/validate.mjs`.

## Running locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```
