import { delimiter, join, resolve, sep } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { Store } from "../packages/storage.ts";
import { report } from "../packages/analytics.ts";
import { VERSION, type Report } from "../packages/core.ts";

const fmt = (n: number) =>
  Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
const pct = (n: number) =>
  n > 0 && n < 0.001 ? "<0.1%" : (n * 100).toFixed(1) + "%";
const bytes = (n: number) =>
  n >= 1048576
    ? (n / 1048576).toFixed(1) + " MiB"
    : n >= 1024
      ? (n / 1024).toFixed(1) + " KiB"
      : n + " B";

export function formatCliReport(d: Report, days: number): string {
  const sum = (f: (x: (typeof d.sessions)[0]) => number) =>
    d.sessions.reduce((a, b) => a + f(b), 0);
  const total = sum((x) => x.total),
    input = sum((x) => x.input),
    cached = sum((x) => x.cached),
    output = sum((x) => x.output),
    reasoning = sum((x) => x.reasoning),
    requests = sum((x) => x.count),
    repeat = sum((x) => x.repeat),
    large = sum((x) => x.large),
    spikes = sum((x) => x.spikes),
    drops = sum((x) => x.drops);

  const lines = [
    `AgentLens v${VERSION} · 近 ${days} 天本地脱敏摘要`,
    `文件: ${d.source.files} (Codex ${d.source.agents.codex}, Claude Code ${d.source.agents.claude}) · 会话: ${d.sessions.length} · 请求: ${requests}`,
    `Token: 总计 ${fmt(total)} | 未缓存输入 ${fmt(input - cached)} | 缓存输入 ${fmt(cached)} (${input ? pct(cached / input) : "—"}) | 输出 ${fmt(output)} (推理 ${fmt(reasoning)})`,
    `线索: 重复参数 ${repeat} · ≥32 KiB 大返回 ${large} · ≥16K 单步暴增 ${spikes} · 缓存骤降 ${drops}`,
  ];
  if (d.sessions.length) {
    lines.push("", "高消耗会话 Top 5:");
    for (const s of d.sessions.slice(0, 5)) {
      const hit = s.input ? pct(s.cached / s.input) : "—";
      lines.push(
        `  #${s.id.slice(-7)}  [${s.agent}]  项目 ${s.project}  ${s.model}  总计 ${fmt(s.total)}  峰值 ${fmt(s.peak)}  缓存 ${hit}  工具 ${s.tools}`,
      );
    }
  }
  if (d.tools.length) {
    lines.push("", "高频工具 Top 5:");
    for (const t of d.tools.slice(0, 5)) {
      lines.push(
        `  ${t.name}  调用 ${t.calls}  重复 ${t.repeat}  返回 ${bytes(t.bytes)}  大返回 ${t.large}  耗时 ${t.ms} ms`,
      );
    }
  }
  return lines.join("\n");
}

export async function runCli(
  argv = process.argv.slice(2),
  env = process.env,
): Promise<string> {
  process.umask(0o077);
  let days = 7;
  let asJson = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") asJson = true;
    else if (a === "--days") days = Number(argv[++i]);
    else if (a.startsWith("--days=")) days = Number(a.slice(7));
  }
  if (![1, 7, 30].includes(days))
    throw Error("Supported --days values: 1, 7, 30");

  const configured = env.AGENTLENS_SOURCE
    ? env.AGENTLENS_SOURCE.split(delimiter)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => resolve(s))
    : null;
  const defaults = [
    resolve(join(env.CODEX_HOME || join(homedir(), ".codex"), "sessions")),
    resolve(
      join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects"),
    ),
  ];
  const home = resolve(env.AGENTLENS_HOME ?? join(homedir(), ".agentlens"));
  for (const r of configured ?? defaults)
    if (home === r || home.startsWith(r + sep))
      throw Error("Use a separate index directory");

  mkdirSync(home, { recursive: true, mode: 0o700 });
  const store = new Store(join(home, "index-v1.sqlite"));
  try {
    const roots = configured ?? defaults.filter((d) => existsSync(d));
    await store.scan(roots);
    const data = report(store, days);
    if (asJson) {
      const { trace: _t, compareTrace: _c, ...summary } = data;
      return JSON.stringify({ windowDays: days, ...summary }, null, 2);
    }
    return formatCliReport(data, days);
  } finally {
    store.db.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  console.log(await runCli());
}
