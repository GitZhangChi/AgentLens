import { afterEach, beforeEach, describe, it, expect } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  appendFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { Store } from "../packages/storage.ts";
import { InvalidBucket, report } from "../packages/analytics.ts";
import { VERSION } from "../packages/core.ts";
import { runCli } from "../apps/cli.ts";
import {
  meta,
  req,
  tool,
  snapshot,
  line,
  claudeAssistant,
  claudeToolResult,
} from "./fixture.ts";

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
  return report(store, 7, "", "", new Date(Date.now() + 50));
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
      reasoning: 10,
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
      reasoning: 10,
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
describe("trend drill-down", () => {
  it("matches the local day including cross-year sessions, both traces and deduplicated copies", async () => {
    const start = +new Date(2026, 11, 31);
    const end = +new Date(2027, 0, 1);
    const now = new Date(end + 10);
    writeFileSync(
      file,
      meta("one") +
        req("before", 90000, start - 1) +
        req("first", 200, start) +
        tool(1, start + 1) +
        req("last", 300, end - 1) +
        req("next", 90000, end),
    );
    writeFileSync(
      join(dir, "rollout-copy.jsonl"),
      meta("one") + req("before", 90000, start + 3),
    );
    writeFileSync(
      join(dir, "example.jsonl"),
      claudeAssistant({ id: "other", time: start + 4 }),
    );
    await store.scan(dir);
    for (const days of [7, 30]) {
      const full = report(store, days, "", "", now);
      const [first, second] = full.sessions;
      const point = full.points.at(-2)!;
      expect(point).toMatchObject({
        bucket: "2026-12-31",
        count: 3,
        total: 1800,
      });
      const scoped = report(
        store,
        days,
        first.id,
        second.id,
        now,
        point.bucket,
      );
      expect(scoped.points).toEqual([point]);
      expect(scoped.sessions.map((s) => s.total)).toEqual([1280, 520]);
      expect(scoped.agents).toEqual({ codex: 520, claude: 1280 });
      expect(scoped.tools[0]).toMatchObject({ paired: 1, large: 1 });
      expect(scoped.trace.map((r) => r.ts)).toEqual([
        start,
        start + 1,
        end - 1,
      ]);
      expect(scoped.compareTrace.map((r) => r.ts)).toEqual([start + 4]);
      expect(scoped.trace[0].delta).toBe(0);
    }
  });
  it("isolates hour boundaries, partial hours and empty hours without borrowing tool results", async () => {
    const hour = +new Date(2027, 0, 1, 9);
    const now = new Date(hour + 5);
    writeFileSync(
      file,
      meta() +
        req("eight", 700, hour - 1) +
        tool(1, hour - 1) +
        req("nine", 200, hour) +
        req("now", 150, +now) +
        req("future", 500, +now + 1),
    );
    await store.scan(dir);
    const full = report(store, 1, "", "", now);
    const at = (bucket: string) =>
      report(store, 1, full.sessions[0].id, "", now, bucket);
    const eight = at("2027-01-01T08");
    expect(eight.tools[0]).toMatchObject({ calls: 1, paired: 0 });
    expect(eight.sessions[0].total).toBe(710);
    const nine = at("2027-01-01T09");
    expect(nine.points).toEqual([full.points[9]]);
    expect(nine.sessions[0]).toMatchObject({ total: 370, count: 2, tools: 0 });
    expect(nine.trace.map((t) => t.ts)).toEqual([hour, +now]);
    expect(at("2027-01-01T00").sessions).toHaveLength(0);
    for (const invalid of [
      "2027-01-01",
      "2026-12-31T09",
      "2027-01-01T24",
      "09:00",
    ]) {
      expect(() => at(invalid)).toThrow(InvalidBucket);
    }
    expect(() => report(store, 7, "", "", now, "2027-01-01T09")).toThrow(
      InvalidBucket,
    );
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
    expect(data.tools[0]).toMatchObject({
      repeat: 1,
      large: 2,
      bytes: 72000,
      paired: 2,
      ms: 4,
      maxMs: 2,
    });
    expect(data.source.unpaired).toBe(1);
    const detail = report(
      store,
      7,
      data.sessions[0].id,
      "",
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
  it("canonicalizes JSON argument key order when detecting repeated tool calls", async () => {
    const t = Date.now();
    writeFileSync(
      file,
      meta() +
        req("r1", 100, t) +
        tool(10, t + 1, '{"b": 2, "a": [1, 3]}') +
        tool(11, t + 5, '{"a":[1,3],"b":2}'),
    );
    const data = await run();
    expect(data.tools[0]).toMatchObject({ calls: 2, repeat: 1 });
  });
  it("migrates a v1 SQLite index cleanly while preserving the installation salt", async () => {
    const legacyPath = join(dir, "legacy-v1.sqlite");
    const raw = new DatabaseSync(legacyPath);
    raw.exec(`CREATE TABLE config(salt TEXT);
      INSERT INTO config VALUES('fixed-installation-salt-0123456789');
      CREATE TABLE files(id TEXT PRIMARY KEY,bytes INTEGER,modified REAL,offset INTEGER,state TEXT,project TEXT,modern INTEGER);
      CREATE TABLE events(file TEXT,key TEXT,sid TEXT,ts INTEGER,kind TEXT,name TEXT,input INTEGER,cached INTEGER,output INTEGER,size INTEGER,link TEXT,fingerprint TEXT,legacy INTEGER,PRIMARY KEY(file,key));`);
    raw.close();
    writeFileSync(file, meta() + req("m1", 200));
    const upgraded = new Store(legacyPath);
    try {
      expect(upgraded.salt).toBe("fixed-installation-salt-0123456789");
      await upgraded.scan(dir);
      const res = report(upgraded, 7, "", "", new Date(Date.now() + 50));
      expect(res.sessions[0].total).toBe(210);
    } finally {
      upgraded.db.close();
    }
  });
});
describe("claude adapter and diagnostics", () => {
  it("indexes Claude Code split streaming turns, unifies project hashes and preserves privacy", async () => {
    const t = Date.now();
    const claudeFile = join(dir, "session-claude.jsonl");
    writeFileSync(file, meta("codex-1") + req("cx-1", 400, t));
    writeFileSync(
      claudeFile,
      JSON.stringify({ type: "summary", summary: "secret-summary" }) +
        "\n" +
        claudeAssistant({
          id: "msg_stream_1",
          sessionId: "cl-sess",
          cwd: "/private/test-directory",
          model: "claude-sonnet-4-6",
          input: 100,
          cacheWrite: 400,
          cacheRead: 2500,
          output: 2,
          time: t,
        }),
    );
    let data = await run();
    const claudeSession = data.sessions.find((s) => s.agent === "claude")!;
    const codexSession = data.sessions.find((s) => s.agent === "codex")!;
    expect(claudeSession).toMatchObject({
      project: codexSession.project,
      input: 3000,
      cached: 2500,
      output: 2,
      total: 3002,
      count: 1,
    });
    // Append final streaming chunk for the same message.id with tool_use + tool_result + compact
    appendFileSync(
      claudeFile,
      claudeAssistant({
        id: "msg_stream_1",
        sessionId: "cl-sess",
        cwd: "/private/test-directory",
        model: "claude-sonnet-4-6",
        input: 100,
        cacheWrite: 400,
        cacheRead: 2500,
        output: 80,
        tools: [
          {
            id: "toolu_1",
            name: "Read",
            input: { file_path: "/private/test-directory/secret.ts" },
          },
        ],
        time: t + 5,
      }) +
        claudeToolResult({
          toolUseId: "toolu_1",
          content: [{ type: "text", text: "confidential-body".repeat(2200) }],
          sessionId: "cl-sess",
          cwd: "/private/test-directory",
          time: t + 30,
        }) +
        JSON.stringify({
          type: "system",
          subtype: "compact_boundary",
          uuid: "cmp-1",
          sessionId: "cl-sess",
          timestamp: new Date(t + 40).toISOString(),
        }) +
        "\n",
    );
    data = await run();
    const updated = data.sessions.find((s) => s.agent === "claude")!;
    expect(updated).toMatchObject({
      count: 1,
      input: 3000,
      cached: 2500,
      output: 80,
      total: 3080,
      tools: 1,
      large: 1,
      compact: 1,
      toolMs: 25,
    });
    expect(data.source.agents).toEqual({ codex: 1, claude: 1 });
    store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const rawBytes =
      readFileSync(join(dir, "index.sqlite")).toString() + JSON.stringify(data);
    for (const secret of [
      "secret-summary",
      "secret.ts",
      "confidential-body",
      "test-directory",
    ])
      expect(rawBytes).not.toContain(secret);
  });
  it("detects context spikes and cache drops, and returns dual-session comparison traces", async () => {
    const t = Date.now();
    const secondFile = join(dir, "rollout-second.jsonl");
    const customReq = (id: string, input: number, cached: number, dt: number) =>
      line(
        "token_usage_record",
        {
          response_id: id,
          model: "sample-small",
          usage: {
            input_tokens: input,
            cached_input_tokens: cached,
            output_tokens: 20,
          },
        },
        t + dt,
      );
    writeFileSync(
      file,
      meta("s1") +
        customReq("a1", 10000, 8000, 0) +
        customReq("a2", 30000, 2000, 10) +
        line("compacted", {}, t + 20) +
        customReq("a3", 12000, 1000, 30),
    );
    writeFileSync(
      secondFile,
      meta("s2") +
        customReq("b1", 8000, 6000, 5) +
        customReq("b2", 9500, 7500, 15),
    );
    await store.scan([dir]);
    const summary = report(store, 7, "", "", new Date(t + 100));
    const s1 = summary.sessions.find((s) => s.count === 3)!;
    const s2 = summary.sessions.find((s) => s.count === 2)!;
    expect(s1).toMatchObject({
      spikes: 1,
      maxDelta: 20000,
      drops: 1,
      compact: 1,
    });
    const compared = report(store, 7, s1.id, s2.id, new Date(t + 100));
    expect(compared.trace).toHaveLength(4);
    expect(compared.compareTrace).toHaveLength(2);
    expect(compared.trace[1]).toMatchObject({
      delta: 20000,
      spike: true,
      drop: true,
    });
    // Post-compaction turn must not be misclassified as an unexpected cache drop
    expect(compared.trace[3]).toMatchObject({
      delta: -18000,
      drop: false,
    });
  });
  it("counts one Claude compaction per boundary and keeps usage when a tool_use block is malformed", async () => {
    const t = Date.now();
    const claudeFile = join(dir, "session-compact.jsonl");
    const broken = JSON.parse(
      claudeAssistant({
        id: "msg_bad_tool",
        sessionId: "cl-compact",
        input: 10,
        cacheWrite: 0,
        cacheRead: 90,
        output: 5,
        tools: [{ id: "toolu_ok", name: "Read", input: {} }],
        time: t,
      }),
    );
    broken.message.content.push({ type: "tool_use", name: "Read", input: {} });
    writeFileSync(
      claudeFile,
      JSON.stringify(broken) +
        "\n" +
        JSON.stringify({
          type: "system",
          subtype: "compact_boundary",
          uuid: "cmp-a",
          sessionId: "cl-compact",
          timestamp: new Date(t + 10).toISOString(),
        }) +
        "\n" +
        JSON.stringify({
          type: "user",
          uuid: "cmp-summary",
          isCompactSummary: true,
          sessionId: "cl-compact",
          timestamp: new Date(t + 11).toISOString(),
          message: { role: "user", content: "summary" },
        }) +
        "\n",
    );
    const data = await run();
    expect(data.sessions[0]).toMatchObject({
      count: 1,
      input: 100,
      tools: 1,
      compact: 1,
    });
    expect(data.source.errors).toBe(1);
  });
  it("renders pseudonymous CLI text and JSON summaries without raw session content", async () => {
    const srcDir = mkdtempSync(join(tmpdir(), "lens-cli-src-"));
    const homeDir = mkdtempSync(join(tmpdir(), "lens-cli-home-"));
    try {
      writeFileSync(
        join(srcDir, "rollout-cli.jsonl"),
        meta("cli-sess") + req("cli-1", 4000) + tool(99),
      );
      writeFileSync(
        join(srcDir, "claude-cli.jsonl"),
        claudeAssistant({
          id: "c-cli-1",
          cwd: "/private/test-directory",
          input: 100,
          cacheWrite: 300,
          cacheRead: 1600,
          output: 40,
        }),
      );
      const env = {
        ...process.env,
        AGENTLENS_SOURCE: srcDir,
        AGENTLENS_HOME: homeDir,
      };
      const textOut = await runCli(["--days", "7"], env);
      expect(textOut).toContain(`AgentLens v${VERSION}`);
      expect(textOut).toContain("Codex 1, Claude Code 1");
      const jsonOut = JSON.parse(await runCli(["--days=7", "--json"], env));
      expect(jsonOut.windowDays).toBe(7);
      expect(jsonOut.sessions).toHaveLength(2);
      expect(JSON.stringify(jsonOut)).not.toContain("test-directory");
      expect(JSON.stringify(jsonOut)).not.toContain("do not retain");
    } finally {
      rmSync(srcDir, { recursive: true, force: true });
      rmSync(homeDir, { recursive: true, force: true });
    }
  });
  it("does not count unrelated non-rollout JSONL files as Claude Code logs", async () => {
    writeFileSync(file, meta("codex-only") + req("cx-only", 300));
    writeFileSync(
      join(dir, "history.jsonl"),
      JSON.stringify({ session_id: "abc", ts: Date.now(), text: "ignored" }) +
        "\n",
    );
    writeFileSync(
      join(dir, "notes.jsonl"),
      JSON.stringify({ arbitrary: true }) + "\n",
    );
    const first = await run();
    expect(first.source).toMatchObject({
      files: 1,
      errors: 0,
      agents: { codex: 1, claude: 0 },
    });
    // Cached scan path (unchanged size and mtime) must also keep unrecognized files excluded
    const cached = await run();
    expect(cached.source).toMatchObject({
      files: 1,
      errors: 0,
      agents: { codex: 1, claude: 0 },
    });
  });
});
