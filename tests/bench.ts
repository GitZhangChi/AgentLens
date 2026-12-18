import { mkdtempSync, appendFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../packages/storage.ts";
import { report } from "../packages/analytics.ts";
import { req, meta } from "./fixture.ts";
const dir = mkdtempSync(join(tmpdir(), "agentlens-bench-")),
  file = join(dir, "rollout-bench.jsonl");
const store = new Store(join(dir, "bench.sqlite"));
try {
  appendFileSync(file, meta());
  for (let i = 0; i < 50; i++)
    appendFileSync(
      file,
      Array.from({ length: 1000 }, (_, j) =>
        req(String(i * 1000 + j), 1000),
      ).join(""),
    );
  const start = performance.now();
  await store.scan(dir);
  const end = performance.now();
  appendFileSync(file, req("last", 123));
  await store.scan(dir);
  const incremental = performance.now();
  const count = report(store, 7).sessions[0].count;
  if (count !== 50001) throw Error("unexpected count");
  console.log({
    count,
    bytes: statSync(file).size,
    initialMs: Math.round(end - start),
    appendMs: Math.round(incremental - end),
    queryMs: Math.round(performance.now() - incremental),
  });
} finally {
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
}
