// Runs the browser tests (tests/e2e.html) in headless Chrome. Usage: node scripts/e2e.mjs
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
  try {
    const body = await readFile(join(ROOT, path));
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const scenarios = process.argv.slice(2).length ? process.argv.slice(2) : ["unconfigured", "passwordlogin", "addmember", "linklogin", "owner", "join", "familylink", "familylinkpaste", "reservednames", "viewer", "offline"];
let failed = 0;
for (const s of scenarios) {
  const out = await new Promise((resolve) => {
    const p = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--window-size=420,900",
      "--virtual-time-budget=30000", "--dump-dom", `http://127.0.0.1:${port}/tests/e2e.html?s=${s}`]);
    let buf = "";
    p.stdout.on("data", (d) => (buf += d));
    p.on("close", () => resolve(buf));
  });
  const title = (out.match(/<title>([^<]*)<\/title>/) || [])[1] || "no result";
  console.log(title.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  if (!title.startsWith("PASS")) failed++;
}
server.close();
process.exit(failed ? 1 : 0);
