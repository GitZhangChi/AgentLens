import { afterEach, beforeEach, describe, it, expect } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  appendFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { Store } from "../packages/storage.ts";
import { report } from "../packages/analytics.ts";
import { meta, req, tool, snapshot, line } from "./fixture.ts";
let dir: string, file: string, store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lens-test-"));
  file = join(dir, "rollout-sample.jsonl");
  store = new Store(join(dir, "index.sqlite"));
});
afterEach(() => {
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
});
const run = async () => {
  await store.scan(dir);
  return report(store, 7, "", new Date(Date.now() + 50));
};
describe("accounting", () => {
  it("prefers individual responses and ignores duplicate records, snapshots and reasoning subsets", async () => {
    writeFileSync(
      file,
      meta() +
        snapshot(100, 100) +
        req("A", 100) +
        req("A", 100) +
        snapshot(200, 100) +
        req("B", 100),
    );
    expect((await run()).sessions[0]).toMatchObject({
      total: 220,
      cached: 150,
      count: 2,
      output: 20,
      legacy: 0,
    });
  });
  it("computes old counter deltas across appends, ignores replay and survives resets", async () => {
    writeFileSync(file, meta() + snapshot(100, 100) + snapshot(100, 100));
    expect((await run()).sessions[0].total).toBe(110);
    appendFileSync(file, snapshot(150, 50) + snapshot(20, 20));
    expect((await run()).sessions[0]).toMatchObject({
      count: 3,
      total: 190,
      legacy: 3,
    });
  });
  it("skips malformed usage, broken JSON and foreign responses", async () => {
    writeFileSync(
      file,
      meta() +
        "{oops\n" +
        req("X", -1) +
        req("Y", 20).replace(
          '"response_id"',
          '"thread_id":"other","response_id"',
        ) +
        req("ok", 30),
    );
    expect((await run()).sessions[0].total).toBe(40);
    expect(store.source.errors).toBe(2);
  });
  it("uses local day boundaries", async () => {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    writeFileSync(
      file,
      meta() + req("one", 50, +midnight - 1) + req("two", 90, +midnight),
    );
    await run();
    expect(report(store, 1).sessions[0].total).toBe(100);
  });
});
describe("index", () => {
  it("retains incomplete lines for the next scan and rebuilds truncated inputs", async () => {
    const part = req("B", 90);
    writeFileSync(file, meta() + req("A", 210) + part.slice(0, -3));
    expect((await run()).sessions[0].count).toBe(1);
    appendFileSync(file, part.slice(-3));
    expect((await run()).sessions[0].count).toBe(2);
    writeFileSync(file, meta() + req("C", 22));
    expect((await run()).sessions[0].total).toBe(32);
    rmSync(file);
    expect((await run()).sessions).toHaveLength(0);
  });
  it("reads Zstandard and tolerates duplicate files and broken streams", async () => {
    const data = meta() + req("X", 100);
    writeFileSync(file + ".zst", zstdCompressSync(data));
    expect((await run()).sessions[0].total).toBe(110);
    writeFileSync(file, data);
    writeFileSync(
      join(dir, "rollout-malformed.jsonl.zst"),
      "bad compressed data",
    );
    expect((await run()).sessions[0].count).toBe(1);
    expect(store.source.skipped).toBe(1);
  });
  it("pairs calls without storing arguments, raw messages or directories", async () => {
    const txt =
      meta() +
      line("response_item", { type: "message", content: "private-content" }) +
      req("abc", 123) +
      tool(3) +
      tool(4) +
      line("response_item", {
        type: "function_call_output",
        output: "unmatched",
      });
    writeFileSync(file, txt);
    const data = await run();
    expect(data.tools[0]).toMatchObject({ repeat: 1, large: 2, bytes: 72000 });
    expect(data.source.unpaired).toBe(1);
    const detail = report(
      store,
      7,
      data.sessions[0].id,
      new Date(Date.now() + 50),
    );
    expect(detail.trace.at(-1)).toMatchObject({
      ms: 2,
      bytes: 36000,
      repeat: true,
    });
    expect(readFileSync(file, "utf8")).toBe(txt);
    store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const output =
      readFileSync(join(dir, "index.sqlite")).toString() +
      JSON.stringify(detail);
    for (const s of [
      "private-content",
      "do not retain",
      "test-directory",
      "synthetic",
    ])
      expect(output).not.toContain(s);
  });
});
