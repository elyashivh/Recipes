// Reads and writes recipes.json in the GitHub repo, using the owner's
// personal access token. Saving commits to main, which redeploys the site.

export const REPO = "elyashivh/Recipes";
export const BRANCH = "main";
const FILE = "recipes.json";

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// GitHub's file API uses base64; these keep Hebrew (UTF-8) intact.
export function encodeUtf8Base64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function decodeUtf8Base64(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function api(token, path, { method = "GET", body } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    cache: "no-store",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      message = (await res.json()).message || message;
    } catch {}
    throw new GitHubError(res.status, message);
  }
  return res.json();
}

// Throws GitHubError if the token can't see the repo.
export function checkToken(token) {
  return api(token, `/repos/${REPO}`);
}

export async function readRecipes(token) {
  const file = await api(token, `/repos/${REPO}/contents/${FILE}?ref=${BRANCH}`);
  return { recipes: JSON.parse(decodeUtf8Base64(file.content)), sha: file.sha };
}

// `sha` must be the version that was read; GitHub answers 409 if the file changed since.
export async function writeRecipes(token, recipes, sha, message) {
  const res = await api(token, `/repos/${REPO}/contents/${FILE}`, {
    method: "PUT",
    body: {
      message,
      branch: BRANCH,
      sha,
      content: encodeUtf8Base64(JSON.stringify(recipes, null, 2) + "\n"),
    },
  });
  return res.content.sha;
}
