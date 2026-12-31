import type { Item, Point, Report, Trace, Tool, Usage } from "./core.ts";
import type { Store } from "./storage.ts";

const SPIKE_TOKENS = 16384;
const CACHE_FLOOR = 8192;

export class InvalidBucket extends RangeError {}

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function report(
  store: Store,
  days: number,
  selection = "",
  compare = "",
  now = new Date(),
  bucket = "",
): Report {
  const date = new Date(now);
  date.setDate(date.getDate() - days + 1);
  const points: Point[] = [];
  // Civil-time boundaries keep both occurrences of a repeated hour together.
  const starts: number[] = [];
  for (let i = 0; i < (days === 1 ? 24 : days); i++) {
    starts.push(new Date(date).setHours(days === 1 ? i : 0, 0, 0, 0));
    const point: Point = {
      bucket: localDay(date) + (days === 1 ? "T" + pad(i) : ""),
      label:
        days === 1
          ? pad(i) + ":00"
          : date.getMonth() + 1 + "/" + date.getDate(),
      input: 0,
      cached: 0,
      output: 0,
      reasoning: 0,
      total: 0,
      count: 0,
    };
    points.push(point);
    if (days !== 1) date.setDate(date.getDate() + 1);
  }
  starts.push(new Date(now).setHours(24, 0, 0, 0));
  const selected = points.findIndex((p) => p.bucket === bucket);
  if (bucket && selected < 0) throw new InvalidBucket();
  const sessions = new Map<string, Item>(),
    tools = new Map<string, Tool>(),
    seen = new Set<string>(),
    prevReq = new Map<
      string,
      { input: number; cached: number; compacted: boolean }
    >();
  const models: Record<string, Usage> = Object.create(null),
    projects: Record<string, number> = Object.create(null),
    agents: Record<string, number> = Object.create(null);
  const trace: Trace[] = [],
    compareTrace: Trace[] = [],
    links = new Map<string, { item: Item; tool: Tool; row: Trace }>();
  // Deduplicate over the parent window before narrowing to the selected bucket.
  const window = bucket
    ? { start: starts[selected], end: starts[selected + 1] }
    : undefined;
  let cursor = Math.max(0, selected);
  for (const e of store.events(starts[0], +now + 1, window)) {
    if (e.kind === "result") {
      const link = links.get(e.link);
      if (link) {
        const { item, row, tool } = link;
        const dur = Math.max(0, e.ts - row.ts);
        tool.bytes += e.size;
        tool.paired++;
        tool.ms += dur;
        if (dur > tool.maxMs) tool.maxMs = dur;
        item.toolMs += dur;
        row.bytes = e.size;
        row.ms = dur;
        if (e.size >= 32768) {
          item.large++;
          tool.large++;
        }
        links.delete(e.link);
      }
      continue;
    }
    const item = sessions.get(e.sid) ?? {
      id: e.sid,
      agent: e.agent || "codex",
      project: e.project,
      ts: e.ts,
      model: "unknown",
      total: 0,
      input: 0,
      cached: 0,
      output: 0,
      reasoning: 0,
      count: 0,
      tools: 0,
      repeat: 0,
      large: 0,
      peak: 0,
      spikes: 0,
      maxDelta: 0,
      drops: 0,
      toolMs: 0,
      compact: 0,
      legacy: 0,
    };
    sessions.set(e.sid, item);
    item.ts = e.ts;
    const row: Trace = {
      ts: e.ts,
      kind: e.kind,
      name: e.name,
      input: e.input,
      cached: e.cached,
      output: e.output,
      reasoning: e.reasoning,
      delta: 0,
      spike: false,
      drop: false,
      bytes: null,
      ms: null,
      repeat: false,
    };
    if (selection && selection === e.sid) trace.push(row);
    if (compare && compare !== selection && compare === e.sid)
      compareTrace.push(row);
    if (e.kind === "compact") {
      item.compact++;
      const st = prevReq.get(e.sid);
      if (st) st.compacted = true;
      continue;
    }
    if (e.kind === "tool") {
      const t = tools.get(e.name) ?? {
        name: e.name,
        calls: 0,
        paired: 0,
        bytes: 0,
        large: 0,
        repeat: 0,
        ms: 0,
        maxMs: 0,
      };
      tools.set(e.name, t);
      t.calls++;
      item.tools++;
      if (e.fingerprint && seen.has(e.fingerprint)) {
        t.repeat++;
        item.repeat++;
        row.repeat = true;
      }
      if (e.fingerprint) seen.add(e.fingerprint);
      links.set(e.link, { item, tool: t, row });
      continue;
    }
    const prev = prevReq.get(e.sid);
    if (prev) {
      const delta = e.input - prev.input;
      row.delta = delta;
      if (delta >= SPIKE_TOKENS) {
        row.spike = true;
        item.spikes++;
      }
      if (delta > item.maxDelta) item.maxDelta = delta;
      if (
        !prev.compacted &&
        prev.input >= CACHE_FLOOR &&
        prev.cached / prev.input >= 0.5 &&
        e.input >= CACHE_FLOOR &&
        e.cached / e.input < 0.25 &&
        e.input - e.cached >= CACHE_FLOOR
      ) {
        row.drop = true;
        item.drops++;
      }
    }
    prevReq.set(e.sid, {
      input: e.input,
      cached: e.cached,
      compacted: false,
    });
    // Store.events is ordered, so only advance when crossing a boundary.
    while (e.ts >= starts[cursor + 1]) cursor++;
    const point = points[cursor];
    const model = (models[e.name] ??= {
      input: 0,
      cached: 0,
      output: 0,
      reasoning: 0,
    });
    const targets: Usage[] = [point, item, model];
    for (const x of targets) {
      x.input += e.input;
      x.cached += e.cached;
      x.output += e.output;
      x.reasoning += e.reasoning;
    }
    for (const x of [point, item]) {
      x.total += e.input + e.output;
      x.count++;
    }
    item.model = e.name;
    item.legacy += e.legacy;
    item.peak = Math.max(item.peak, e.input);
    const reqTotal = e.input + e.output;
    projects[e.project] = (projects[e.project] ?? 0) + reqTotal;
    const ag = item.agent;
    agents[ag] = (agents[ag] ?? 0) + reqTotal;
  }
  return {
    selection,
    compare,
    source: store.source,
    points: bucket ? [points[selected]] : points,
    trace,
    compareTrace,
    sessions: [...sessions.values()].sort((a, b) => b.total - a.total),
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls),
    models,
    projects,
    agents,
  };
}
