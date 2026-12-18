import type { Item, Point, Report, Trace, Tool, Usage } from "./core.ts";
import type { Store } from "./storage.ts";
export function report(
  store: Store,
  days: number,
  selection = "",
  now = new Date(),
): Report {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - days + 1);
  const start = +date;
  const points: Point[] = [],
    index = new Map<string, Point>();
  const label = (d: Date) =>
    days === 1
      ? String(d.getHours()).padStart(2, "0") + ":00"
      : d.getMonth() + 1 + "/" + d.getDate();
  for (let i = 0; i < (days === 1 ? 24 : days); i++) {
    const point = {
      label: days === 1 ? String(i).padStart(2, "0") + ":00" : label(date),
      input: 0,
      cached: 0,
      output: 0,
      total: 0,
      count: 0,
    };
    points.push(point);
    index.set(point.label, point);
    if (days !== 1) date.setDate(date.getDate() + 1);
  }
  const sessions = new Map<string, Item>(),
    tools = new Map<string, Tool>(),
    seen = new Set<string>();
  const models: Record<string, Usage> = Object.create(null),
    projects: Record<string, number> = Object.create(null);
  const trace: Trace[] = [],
    links = new Map<string, { item: Item; tool: Tool; row: Trace }>();
  for (const e of store.events(start, +now + 1)) {
    if (e.kind === "result") {
      const link = links.get(e.link);
      if (link) {
        const { item, row, tool } = link;
        tool.bytes += e.size;
        row.bytes = e.size;
        row.ms = e.ts - row.ts;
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
      project: e.project,
      ts: e.ts,
      model: e.name,
      total: 0,
      input: 0,
      cached: 0,
      output: 0,
      count: 0,
      tools: 0,
      repeat: 0,
      large: 0,
      peak: 0,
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
      bytes: null,
      ms: null,
      repeat: false,
    };
    if (selection === e.sid) trace.push(row);
    if (e.kind === "compact") {
      item.compact++;
      continue;
    }
    if (e.kind === "tool") {
      const t = tools.get(e.name) ?? {
        name: e.name,
        calls: 0,
        bytes: 0,
        large: 0,
        repeat: 0,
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
    const point = index.get(label(new Date(e.ts)))!;
    const model = (models[e.name] ??= { input: 0, cached: 0, output: 0 });
    for (const x of [point, item, model]) {
      x.input += e.input;
      x.cached += e.cached;
      x.output += e.output;
    }
    for (const x of [point, item]) {
      x.total += e.input + e.output;
      x.count++;
    }
    item.model = e.name;
    item.legacy += e.legacy;
    item.peak = Math.max(item.peak, e.input);
    projects[e.project] = (projects[e.project] ?? 0) + e.input + e.output;
  }
  return {
    selection,
    source: store.source,
    points,
    trace,
    sessions: [...sessions.values()].sort((a, b) => b.total - a.total),
    tools: [...tools.values()].sort((a, b) => b.calls - a.calls),
    models,
    projects,
  };
}
