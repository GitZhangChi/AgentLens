import { createServer } from "node:http";
import { resolve, join, extname, sep } from "node:path";
import { mkdirSync, readFile } from "node:fs";
import { homedir } from "node:os";
import { Store } from "../../packages/storage.ts";
import { report } from "../../packages/analytics.ts";
process.umask(0o077);
const env = process.env;
const root = resolve(
  env.AGENTLENS_SOURCE ??
    join(env.CODEX_HOME || join(homedir(), ".codex"), "sessions"),
);
const home = resolve(env.AGENTLENS_HOME ?? join(homedir(), ".agentlens"));
if (home === root || home.startsWith(root + sep))
  throw Error("Use a separate index directory");
mkdirSync(home, { recursive: true, mode: 0o700 });
const store = new Store(join(home, "index-v1.sqlite"));
const port = Number(env.AGENTLENS_PORT || 4317);
const web = resolve(import.meta.dirname, "../../dist");
const mime: Record<string, string> = {
  ".js": "application/javascript",
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};
let busy = false;
const cache = new Map<number, string>();
async function refresh() {
  if (busy) return;
  busy = true;
  try {
    await store.scan(root);
    store.source.demo = env.AGENTLENS_DEMO === "1";
    cache.clear();
  } finally {
    busy = false;
  }
}
await refresh();
console.log("AgentLens", store.source);
setInterval(refresh, 15000);
createServer((req, res) => {
  const host = req.headers.host;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (
    req.method !== "GET" ||
    !["127.0.0.1:" + port, "localhost:" + port].includes(host || "") ||
    (req.headers.origin && req.headers.origin !== "http://" + host) ||
    req.headers["sec-fetch-site"] === "cross-site"
  ) {
    res.writeHead(403).end();
    return;
  }
  try {
    const url = new URL(req.url || "/", "http://" + host);
    if (url.pathname === "/api/report") {
      const days = Number(url.searchParams.get("days") || 7);
      const id = url.searchParams.get("id") || "";
      if (![1, 7, 30].includes(days) || !/^([a-f0-9]{24})?$/.test(id)) {
        res.writeHead(400).end();
        return;
      }
      const data =
        (!id && cache.get(days)) || JSON.stringify(report(store, days, id));
      if (!id) cache.set(days, data);
      res.setHeader("Content-Type", "application/json");
      res.end(data);
      return;
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = resolve(web, "." + path);
    const type = mime[extname(file)];
    if (!file.startsWith(web + sep) || !type) {
      res.writeHead(404).end();
      return;
    }
    readFile(file, (err, b) => {
      if (err) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader("Content-Type", type);
      res.end(b);
    });
  } catch {
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port));
