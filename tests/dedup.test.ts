import { afterEach, beforeEach, expect, it } from "vitest";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { report } from "../packages/analytics.ts";
import { Store } from "../packages/storage.ts";
import { claudeAssistant, claudeToolResult } from "./fixture.ts";

let dir: string, store: Store;
const time = +new Date(2026, 0, 2, 12);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lens-dedup-"));
  store = new Store(":memory:");
});
afterEach(() => {
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
});

it("preserves same-millisecond request order and pairs results after calls", async () => {
  writeFileSync(
    join(dir, "traces.jsonl"),
    claudeAssistant({
      id: "a",
      input: 100,
      cacheWrite: 0,
      cacheRead: 9000,
      output: 10,
      time,
    }) +
      claudeToolResult({ toolUseId: "read", content: "abc", time }) +
      claudeAssistant({
        id: "b",
        input: 30000,
        cacheWrite: 0,
        cacheRead: 0,
        output: 50,
        tools: [{ id: "read", name: "Read", input: {} }],
        time,
      }),
  );
  await store.scan(dir);
  const now = new Date(time + 1);
  const [session] = report(store, 1, "", "", now).sessions;
  const { trace } = report(store, 1, session.id, "", now);
  expect(trace).toMatchObject([
    { input: 9100 },
    { input: 30000, delta: 20900, spike: true, drop: true },
    { kind: "tool", bytes: 3, ms: 0 },
  ]);
});

it("merges split files at the earliest in-range event with per-field maxima", async () => {
  const first = join(dir, "first.jsonl");
  const second = join(dir, "second.jsonl");
  const fragment = (
    input: number,
    cacheRead: number,
    output: number,
    ts: number,
  ) =>
    claudeAssistant({
      id: "a",
      input,
      cacheWrite: 0,
      cacheRead,
      output,
      time: ts,
    });
  writeFileSync(first, fragment(100, 9000, 1, time));
  writeFileSync(second, fragment(10000, 0, 3000, time + 1));
  await store.scan(dir);
  const events = (start: number, end: number) => [...store.events(start, end)];
  expect(events(time, time + 2)).toMatchObject([
    { ts: time, input: 10000, cached: 9000, output: 3000 },
  ]);
  expect(events(time, time + 1)).toMatchObject([
    { ts: time, input: 9100, cached: 9000, output: 1 },
  ]);
  expect(events(time + 1, time + 2)).toMatchObject([
    { ts: time + 1, input: 10000, cached: 0, output: 3000 },
  ]);
  appendFileSync(second, fragment(50, 0, 4000, time - 1));
  await store.scan(dir);
  expect(events(time - 1, time + 2)).toMatchObject([
    { ts: time - 1, input: 10000, cached: 9000, output: 4000 },
  ]);
  rmSync(second);
  await store.scan(dir);
  expect(events(time - 1, time + 2)).toMatchObject([
    { ts: time, input: 9100, cached: 9000, output: 1 },
  ]);
});

it("keeps the first position when a same-time copy adds tokens and result bytes", async () => {
  writeFileSync(
    join(dir, "first.jsonl"),
    claudeAssistant({
      id: "a",
      output: 10,
      tools: [{ id: "read", name: "Read", input: {} }],
      time,
    }) +
      claudeToolResult({ toolUseId: "read", content: "abc", time }) +
      claudeAssistant({ id: "b", output: 20, time }),
  );
  await store.scan(dir);
  writeFileSync(
    join(dir, "copy.jsonl"),
    claudeAssistant({ id: "a", output: 30, time }) +
      claudeToolResult({ toolUseId: "read", content: "abcdef", time }),
  );
  await store.scan(dir);
  expect([...store.events(time, time + 1)]).toMatchObject([
    { kind: "request", output: 30 },
    { kind: "tool" },
    { kind: "request", output: 20 },
    { kind: "result", size: 6 },
  ]);
});
