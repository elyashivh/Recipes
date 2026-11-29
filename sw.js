// Offline support: keeps the app's own files so it opens without internet.
// Recipes themselves are kept by the app (in the browser's storage) after each load.
// Same-site files: network first (so updates reach everyone at once), cache as fallback.
const CACHE = "recipes-v1";
const SHELL = [
  "./", "index.html", "style.css", "main.js", "app.js", "data.js", "config.js",
  "ingredients.js", "recipe-rules.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png",
];
const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...SHELL, LIB])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // The pinned library never changes: cache first.
  if (req.url === LIB) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
    return;
  }
  // Only this site's own files; the database (supabase.co) is never touched here.
  if (url.origin !== location.origin) return;

  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html")))
  );
});
