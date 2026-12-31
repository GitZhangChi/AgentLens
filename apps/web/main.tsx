import { useState, useEffect, useEffectEvent, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  LayoutDashboard,
  MessagesSquare,
  ChartNoAxesCombined,
  Waypoints,
  Wrench,
  Layers3,
  Settings2,
  Moon,
  Sun,
  RefreshCw,
  ChevronRight,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  X,
  Database,
  PanelLeft,
  CalendarDays,
  Box,
  Search,
  Activity,
  Terminal,
  ScanLine,
  ShieldCheck,
  Monitor,
  ChevronDown,
  Download,
  GitCompareArrows,
} from "lucide-react";
import {
  VERSION,
  type AgentKind,
  type Item,
  type Report,
} from "../../packages/core";
import { Chart, Split, colors, fmt, pct, bytes, dur } from "./charts";
import { Trend, metrics } from "./trend";
import "./style.css";

const routes = [
  "overview",
  "sessions",
  "trace",
  "tokens",
  "tools",
  "context",
  "settings",
];
const names = [
  "用量概览",
  "会话列表",
  "调用时间线",
  "Token 分析",
  "工具检查",
  "上下文诊断",
  "设置",
];
const icons = [
  LayoutDashboard,
  MessagesSquare,
  Waypoints,
  ChartNoAxesCombined,
  Wrench,
  Layers3,
  Settings2,
];
const agentName = (a: AgentKind | string) =>
  a === "claude" ? "Claude Code" : "Codex";
const short = (id: string) => "#" + id.slice(-7);
const num = new Intl.NumberFormat("en").format;
const date = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
}).format;
const deltaText = (curr: number, base: number) => {
  if (curr === base) return "持平";
  if (!base) return curr > 0 ? "新增" : "—";
  const ratio = ((curr - base) / base) * 100;
  return (ratio > 0 ? "+" : "") + ratio.toFixed(1) + "%";
};
const sessionSorts = [
  ...metrics,
  { key: "peak", label: "输入峰值", value: (s: Item) => s.peak },
  { key: "delta", label: "单步暴增", value: (s: Item) => s.maxDelta },
  { key: "tools", label: "工具调用", value: (s: Item) => s.tools },
  { key: "time", label: "最后活动", value: (s: Item) => s.ts },
];
const baseColumns = sessionSorts.filter(({ key }) =>
  ["total", "hit", "peak", "tools", "time"].includes(key),
);

function formatColumn(key: string, value: number, row: Item) {
  switch (key) {
    case "time":
      return date(value);
    case "hit":
      return row.input ? pct(value / 100) : "—";
    case "tools":
    case "count":
      return num(value);
    default:
      return fmt(value);
  }
}

class ExpiredBucket extends Error {}

function exportSnapshot(d: Report, days: number) {
  const payload = {
    version: VERSION,
    exportedAt: new Date().toISOString(),
    windowDays: days,
    privacy: "pseudonymous-aggregates-only",
    source: d.source,
    agents: d.agents,
    models: d.models,
    projects: d.projects,
    points: d.points,
    tools: d.tools,
    sessions: d.sessions,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `agentlens-${days}d-summary.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readRoute() {
  const [route, query] = location.hash.slice(1).split("?");
  const [path, id = "", cmp = ""] = route.split("/");
  const page = Math.max(0, routes.indexOf(path));
  const params = new URLSearchParams(query);
  const days = [1, 7, 30].find((n) => String(n) === params.get("days")) ?? 7;
  const bucket = page === 1 || page === 2 ? params.get("bucket") || "" : "";
  const focusMetric = Math.max(
    0,
    metrics.findIndex((m) => m.key === params.get("metric")),
  );
  const fromTokens = page === 3 || params.get("from") === "tokens";
  return { page, id, cmp, days, bucket, focusMetric, fromTokens };
}

function App() {
  const [route, setRoute] = useState(readRoute);
  const { page, id, cmp, days, bucket, focusMetric, fromTokens } = route;
  const [dark, setDark] = useState(localStorage.theme === "dark"),
    [menu, setMenu] = useState(false),
    [q, setQ] = useState(""),
    [traceFilter, setTraceFilter] = useState(0),
    [agentFilter, setAgentFilter] = useState<"all" | AgentKind>("all"),
    [sortOverride, setSortOverride] = useState(""),
    [toolSort, setToolSort] = useState(0),
    [metric, setMetric] = useState(focusMetric),
    [mode, setMode] = useState(0);
  const link = (
    to: number,
    sid = "",
    other = "",
    period = days,
    focus = bucket,
  ) => {
    const next = new URLSearchParams();
    if (period !== 7) next.set("days", String(period));
    if (focus && (to === 1 || to === 2)) {
      next.set("bucket", focus);
      next.set("metric", metrics[bucket ? focusMetric : metric].key);
      if (fromTokens) next.set("from", "tokens");
    }
    return (
      "#" +
      routes[to] +
      (sid ? "/" + sid + (other ? "/" + other : "") : "") +
      (next.size ? "?" + next : "")
    );
  };
  const go = (...args: Parameters<typeof link>) => {
    location.hash = link(...args);
  };
  const [rates, setRates] = useState<string[]>(() => {
    try {
      const r = JSON.parse(localStorage.rates || '["","",""]');
      return Array.isArray(r) && r.length === 3 ? r.map(String) : ["", "", ""];
    } catch {
      return ["", "", ""];
    }
  });
  const search = useRef<HTMLInputElement>(null);
  const report = useQuery<Report>({
    queryKey: [days, id, cmp, bucket],
    queryFn: async () => {
      const params = new URLSearchParams({ days: String(days) });
      if (id) params.set("id", id);
      if (cmp && cmp !== id) params.set("compare", cmp);
      if (bucket) params.set("bucket", bucket);
      const response = await fetch("/api/report?" + params.toString());
      if (response.status === 400 && bucket) throw new ExpiredBucket();
      if (!response.ok) throw Error();
      return response.json();
    },
    refetchInterval: 15000,
    retry: (count, error) => !(error instanceof ExpiredBucket) && count < 1,
  });
  const openSearch = useEffectEvent(() => {
    go(1);
    setTimeout(() => search.current?.focus(), 150);
  });
  const onRouteChange = useEffectEvent(() => {
    const next = readRoute();
    if (next.bucket !== bucket || next.focusMetric !== focusMetric) {
      setAgentFilter("all");
      setSortOverride("");
      if (next.bucket) setMetric(next.focusMetric);
    }
    setRoute(next);
    setMenu(false);
    setQ("");
    setTraceFilter(0);
    window.scrollTo(0, 0);
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("hashchange", onRouteChange);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", onRouteChange);
      window.removeEventListener("keydown", key);
    };
  }, []);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const d = report.data;
  if (report.error instanceof ExpiredBucket)
    return (
      <div className="empty">
        该时段已不在当前范围内。<a href={link(fromTokens ? 3 : 0)}>返回趋势</a>
      </div>
    );
  if (!d)
    return (
      <div className="empty">
        {report.isError ? (
          <button onClick={() => report.refetch()}>连接失败，重新连接</button>
        ) : (
          "正在读取本机索引…"
        )}
      </div>
    );
  const { sessions, tools, points, source, trace, compareTrace = [] } = d;
  const sum = (f: (x: Item) => number) =>
    sessions.reduce((a, b) => a + f(b), 0);
  const total = sum((x) => x.total),
    input = sum((x) => x.input),
    cached = sum((x) => x.cached),
    output = sum((x) => x.output),
    reasoning = sum((x) => x.reasoning),
    calls = sum((x) => x.tools),
    repeat = sum((x) => x.repeat),
    large = sum((x) => x.large),
    spikes = sum((x) => x.spikes),
    drops = sum((x) => x.drops);
  const pick = sessions.find((x) => x.id === id),
    other = cmp && cmp !== id ? sessions.find((x) => x.id === cmp) : undefined;
  const modelData = Object.fromEntries(
    Object.entries(d.models).map(([m, u]) => [m, u.input + u.output]),
  );
  const projectData = Object.fromEntries(
    Object.entries(d.projects).map(([m, u]) => ["项目 " + m, u]),
  );
  const agentData = Object.fromEntries(
    Object.entries(d.agents || {}).map(([a, u]) => [agentName(a), u]),
  );
  const multiAgent =
    (source.agents?.codex ?? 0) > 0 && (source.agents?.claude ?? 0) > 0;
  const activeAgentLabel = multiAgent
    ? "Codex + Claude Code"
    : (source.agents?.claude ?? 0) > 0
      ? "Claude Code"
      : "Codex";
  const series = metrics.map((m) => points.map(m.value));
  const range =
    days === 1 ? "今天" : points[0].label + " – " + points.at(-1)!.label;
  const measure = metrics[focusMetric];
  const periodValue = measure.value(points[0]);
  const showShare = !!bucket && measure.key !== "hit" && periodValue > 0;
  const validRates = rates.every(
    (x) => x.trim() && Number.isFinite(+x) && +x >= 0,
  );
  const cost = validRates
    ? ((input - cached) * +rates[0] + cached * +rates[1] + output * +rates[2]) /
      1e6
    : null;
  const saved =
    validRates && +rates[0] > +rates[1]
      ? (cached * (+rates[0] - +rates[1])) / 1e6
      : null;

  const sort = sessionSorts.find((s) => s.key === sortOverride) ?? measure;
  const filtered = sessions
    .filter(
      (s) =>
        (agentFilter === "all" || s.agent === agentFilter) &&
        [short(s.id), s.project, s.model, s.agent, agentName(s.agent)]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) => sort.value(b) - sort.value(a));

  const sortedTools = [...tools].sort(
    [
      (a: (typeof tools)[0], b: (typeof tools)[0]) => b.calls - a.calls,
      (a: (typeof tools)[0], b: (typeof tools)[0]) => b.bytes - a.bytes,
      (a: (typeof tools)[0], b: (typeof tools)[0]) => b.repeat - a.repeat,
      (a: (typeof tools)[0], b: (typeof tools)[0]) => b.large - a.large,
      (a: (typeof tools)[0], b: (typeof tools)[0]) => b.ms - a.ms,
      (a: (typeof tools)[0], b: (typeof tools)[0]) => b.maxMs - a.maxMs,
    ][toolSort] ?? ((a, b) => b.calls - a.calls),
  );

  const list = (compact = false) => {
    const primary = compact ? metrics[0] : sort;
    const columns = [
      primary,
      ...baseColumns.filter((column) => column !== primary),
    ];
    const rows = compact ? sessions.slice(0, 5) : filtered;
    const max = rows.length ? primary.value(rows[0]) : 0;
    return (
      <section className="list card">
        <div className="row title wrap-controls">
          <h2>
            {compact ? "高消耗会话" : "会话"}{" "}
            <em>{compact ? "Top 5" : filtered.length}</em>
          </h2>
          {compact ? (
            <button className="link" onClick={() => go(1)}>
              查看全部 <ArrowRight />
            </button>
          ) : (
            <div className="controls">
              {multiAgent && (
                <div className="seg">
                  {(
                    [
                      ["all", "全部"],
                      ["codex", "Codex"],
                      ["claude", "Claude"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      aria-pressed={agentFilter === k}
                      onClick={() => setAgentFilter(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <label className="select">
                <select
                  aria-label="会话排序"
                  value={sort.key}
                  onChange={(e) => setSortOverride(e.target.value)}
                >
                  {sessionSorts.map(({ key, label }) => (
                    <option value={key} key={key}>
                      {label} ↓
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
              <label className="search">
                <Search />
                <input
                  ref={search}
                  placeholder="会话、项目或模型"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table>
            <thead>
              <tr>
                <th>会话 / 项目</th>
                {columns.map((column) => (
                  <th
                    key={column.key}
                    aria-sort={primary === column ? "descending" : undefined}
                  >
                    {column.label}
                    {column === measure && showShare && " / 占比"}
                    {primary === column && " ↓"}
                  </th>
                ))}
                <th>最近模型</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => go(2, s.id)}
                  className="selectable"
                >
                  <td>
                    <button className="cell">
                      <span className="terminal">
                        <Terminal />
                      </span>
                      <span>
                        <b>{short(s.id)}</b>
                        <small>
                          {agentName(s.agent)} · 项目 {s.project}
                        </small>
                      </span>
                    </button>
                  </td>
                  {columns.map((column) => {
                    const { key } = column;
                    const value = column.value(s);
                    const display = formatColumn(key, value, s);
                    const share =
                      showShare && column === measure
                        ? value / periodValue
                        : null;
                    return (
                      <td
                        key={key}
                        title={
                          key === "time" || key === "hit"
                            ? undefined
                            : num(value)
                        }
                      >
                        {column === primary ? <b>{display}</b> : display}
                        {share !== null && (
                          <span className="share">{pct(share)}</span>
                        )}
                        {key === "peak" && s.spikes + s.drops > 0 && (
                          <em>{s.spikes ? "暴增" : "缓存降"}</em>
                        )}
                        {column === primary && key !== "time" && (
                          <div className="meter">
                            <i
                              style={{
                                width:
                                  100 * (share ?? (max ? value / max : 0)) +
                                  "%",
                              }}
                            />
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td>
                    <span className="model">{s.model}</span>
                  </td>
                  <td>
                    <ChevronRight />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="empty">没有符合条件的会话</p>}
      </section>
    );
  };
  const activity = (
    <Trend
      points={points}
      metric={metric}
      onMetric={setMetric}
      onOpen={(key) => go(1, "", "", days, key)}
    />
  );
  const distLabels = ["个项目", "个模型", "个来源"];
  const distData = [projectData, modelData, agentData];
  const distribution = (
    <section className="card pad">
      <div className="row">
        <h2>用量分布</h2>
        <div className="seg">
          {["项目", "模型", "来源"].map((x, i) => (
            <button
              key={x}
              aria-pressed={mode === i}
              onClick={() => setMode(i)}
            >
              {x}
            </button>
          ))}
        </div>
      </div>
      <Split data={distData[mode]} label={distLabels[mode]} />
    </section>
  );
  const stats = (
    <div className="stats">
      {[
        ["Token 总量", fmt(total), num(total) + " tokens", Box, 0],
        [
          "模型请求",
          num(sum((x) => x.count)),
          sessions.length + " 个活跃会话",
          Activity,
          3,
        ],
        [
          "缓存命中率",
          input ? pct(cached / input) : "—",
          fmt(cached) + " 缓存输入",
          Database,
          4,
        ],
        [
          "输出 Token",
          fmt(output),
          reasoning > 0
            ? "含 " + fmt(reasoning) + " 推理输出"
            : num(output) + " tokens",
          ArrowUpRight,
          2,
        ],
      ].map(([label, value, desc, Icon, m]: any, i) => (
        <button
          key={label}
          className="card stat"
          onClick={() => {
            setMetric(m);
            go(i === 1 ? 1 : 3);
          }}
        >
          <div>
            <span style={{ color: colors[i] }}>
              <Icon />
            </span>
            {label}
          </div>
          <b>{value}</b>
          <small>{desc}</small>
          <Chart mini color={colors[i]} values={series[m]} />
        </button>
      ))}
    </div>
  );
  const score = (s: Item) => s.large + s.repeat + s.spikes + s.drops;
  const hints = [...sessions]
    .sort((a, b) => score(b) - score(a) || b.peak - a.peak)
    .filter((s) => score(s) > 0);
  const insight = (
    <button
      className="insight row"
      onClick={() => (page === 5 && hints[0] ? go(2, hints[0].id) : go(5))}
    >
      <span>
        <ScanLine />
        优化线索
      </span>
      <span>
        发现 <b>{num(repeat)}</b> 次相同参数调用，<b>{num(large)}</b>{" "}
        次工具返回达到 32 KiB，<b>{num(spikes)}</b> 次单步输入暴增
        {drops > 0 && (
          <>
            ，<b>{num(drops)}</b> 次缓存命中骤降
          </>
        )}
      </span>
      <span>
        {page === 5 ? "定位首条" : "查看诊断"} <ArrowRight />
      </span>
    </button>
  );
  const traceRequests = trace.filter((e) => e.kind === "request");
  const otherRequests = compareTrace.filter((e) => e.kind === "request");
  const filteredTrace = trace.filter((t) =>
    traceFilter === 1
      ? t.kind === "request"
      : traceFilter === 2
        ? t.kind === "tool"
        : traceFilter === 3
          ? t.repeat
          : traceFilter === 4
            ? (t.bytes ?? 0) >= 32768
            : traceFilter === 5
              ? t.spike || t.drop
              : true,
  );
  const applyPreset = (next: string[]) => {
    setRates(next);
    localStorage.rates = JSON.stringify(next);
  };
  const adviceFor = (s: Item) => {
    if (s.drops > 0)
      return "检测到会话中途缓存命中率骤降，检查是否动态改动了系统前缀或工具列表，或间隔超时导致缓存失效。";
    if (s.large > 0)
      return "先限制工具输出行数或字段，再对照下一次请求的输入增量，避免大段原文长期驻留上下文。";
    if (s.spikes > 0)
      return `单步输入最高激增 ${fmt(s.maxDelta)}，建议在长链路任务中提前执行上下文压缩或拆分子任务。`;
    return "检查重复参数对应的轮询间隔，优先复用同一会话内未变化的查询结果。";
  };
  return (
    <>
      {menu && (
        <button
          aria-label="收起菜单"
          className="shade"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={menu ? "open" : ""}>
        <div className="brand">
          <img src="/logo.svg" />
          AgentLens
        </div>
        <button
          className="quick"
          onClick={() => {
            go(1);
            setMenu(false);
            setTimeout(() => search.current?.focus(), 150);
          }}
        >
          <Search />
          搜索会话 <kbd>Ctrl K</kbd>
        </button>
        <nav>
          {names.map((n, i) => {
            const Icon = icons[i];
            return (
              <div key={n}>
                {[0, 3, 6].includes(i) && (
                  <small>
                    {i === 0 ? "工作台" : i === 3 ? "分析" : "偏好"}
                  </small>
                )}
                <a
                  href={link(i)}
                  aria-current={page === i ? "page" : undefined}
                  onClick={() => setMenu(false)}
                >
                  <Icon />
                  {n}
                  {i === 1 && <em>{sessions.length}</em>}
                </a>
              </div>
            );
          })}
        </nav>
        <div className="foot">
          <div>
            <Monitor />
            <b>{source.demo ? "合成数据" : "本机日志"}</b>
            <i />
          </div>
          <small>
            {source.files} 个日志文件 · {activeAgentLabel}
          </small>
        </div>
        <div className="version">
          <ShieldCheck />
          仅限本机<span>v{VERSION}</span>
        </div>
      </aside>
      <main>
        <header>
          <button
            aria-label="打开菜单"
            className="hamb"
            onClick={() => setMenu(true)}
          >
            <PanelLeft />
          </button>
          <span>AgentLens</span>
          <ChevronRight />
          <b>{names[page]}</b>
          <div className="grow" />
          <span className="live">
            <i />
            {report.isError
              ? "更新失败"
              : source.demo
                ? "演示模式 · 合成数据"
                : "本地运行中"}
          </span>
          <button
            className="icon"
            title="刷新视图"
            onClick={() => report.refetch()}
          >
            <RefreshCw className={report.isFetching ? "animate-spin" : ""} />
          </button>
          <button
            className="icon"
            title="切换主题"
            onClick={() => {
              localStorage.theme = dark ? "light" : "dark";
              setDark(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        <article>
          <div className="row heading">
            <div>
              <h1>{names[page]}</h1>
              <small>
                {page === 6
                  ? "本机数据与估算偏好"
                  : page === 2 && pick
                    ? short(pick.id) +
                      " · " +
                      agentName(pick.agent) +
                      " · 项目 " +
                      pick.project +
                      (other ? "  vs  " + short(other.id) : "")
                    : activeAgentLabel +
                      (bucket ? "" : "  ·  " + range) +
                      "  ·  更新于 " +
                      new Date(source.updated).toLocaleTimeString("zh-CN", {
                        hour12: false,
                      })}
              </small>
            </div>
            {page !== 6 && (
              <div className="seg range">
                <CalendarDays />
                {[1, 7, 30].map((n) => (
                  <button
                    key={n}
                    aria-pressed={!bucket && days === n}
                    onClick={() => {
                      go(page, "", "", n, "");
                    }}
                  >
                    {n === 1 ? "今天" : "近 " + n + " 天"}
                  </button>
                ))}
              </div>
            )}
          </div>
          {bucket && (
            <section className="scope row wrap-controls" aria-label="选中时段">
              <div className="row wrap-controls">
                <b>
                  <CalendarDays />
                  {bucket.includes("T")
                    ? bucket.replace("T", " ") +
                      ":00 – " +
                      bucket.slice(-2) +
                      ":59"
                    : bucket}
                </b>
                <span>
                  {measure.label}{" "}
                  <strong>
                    {measure.key === "hit" && !points[0].input
                      ? "—"
                      : (measure.format ?? num)(periodValue)}
                  </strong>{" "}
                  · {num(sessions.length)} 个会话
                </span>
              </div>
              <div className="controls">
                <a className="link" href={link(fromTokens ? 3 : 0)}>
                  <ArrowLeft /> 返回趋势
                </a>
                <a className="link" href={link(page, id, cmp, days, "")}>
                  <X /> 清除时段
                </a>
              </div>
            </section>
          )}
          {!!(source.skipped + source.errors) && (
            <button className="warn" onClick={() => go(6)}>
              有 {source.skipped} 个文件未读取，{source.errors}{" "}
              条异常记录。查看数据范围
            </button>
          )}
          {page !== 6 && !sessions.length ? (
            <section className="card empty">
              {bucket
                ? "该时段暂无活动。可返回趋势选择其他时段。"
                : "所选时间暂无活动。请检查本机日志目录或扩大日期范围。"}
            </section>
          ) : (
            <>
              {page === 0 && (
                <>
                  {stats}
                  <div className="duo">
                    {activity}
                    {distribution}
                  </div>
                  {insight}
                  {list(true)}
                </>
              )}
              {page === 1 && list()}
              {page === 2 &&
                (!pick ? (
                  <>
                    <div className="note">
                      选择会话查看每次请求、工具用时、返回大小，或与另一会话并排对比。
                    </div>
                    {list()}
                  </>
                ) : (
                  <>
                    <section className="card pad">
                      <div className="row wrap-controls">
                        <h2>每次请求的输入 Token</h2>
                        <div className="controls">
                          {sessions.length > 1 && (
                            <label className="select">
                              <select
                                aria-label="对比会话"
                                value={other ? other.id : ""}
                                onChange={(e) => go(2, pick.id, e.target.value)}
                              >
                                <option value="">对比会话：关闭</option>
                                {sessions
                                  .filter((s) => s.id !== pick.id)
                                  .map((s) => (
                                    <option key={s.id} value={s.id}>
                                      vs {short(s.id)} · {s.model} ·{" "}
                                      {fmt(s.total)}
                                    </option>
                                  ))}
                              </select>
                              <ChevronDown />
                            </label>
                          )}
                          <button className="link" onClick={() => go(1)}>
                            返回会话 <ArrowRight />
                          </button>
                        </div>
                      </div>
                      <p className="note">
                        {pick.count} 次请求 · 峰值 {num(pick.peak)} ·{" "}
                        {pick.compact} 次上下文压缩 · {pick.repeat} 次重复调用 ·{" "}
                        {pick.large} 次大返回
                        {pick.spikes > 0 && ` · ${pick.spikes} 次输入暴增`}
                        {pick.drops > 0 && ` · ${pick.drops} 次缓存骤降`}
                        {pick.toolMs > 0 && ` · 工具耗时 ${dur(pick.toolMs)}`}
                      </p>
                      {other && (
                        <div className="compare-legend">
                          <span>
                            <i style={{ background: colors[0] }} />
                            当前 {short(pick.id)}（{pick.model}）
                          </span>
                          <span>
                            <i style={{ background: colors[2] }} />
                            基准 {short(other.id)}（{other.model}）
                          </span>
                        </div>
                      )}
                      {!!(traceRequests.length || otherRequests.length) && (
                        <Chart
                          values={traceRequests.map((r) => r.input)}
                          compareValues={
                            other
                              ? otherRequests.map((r) => r.input)
                              : undefined
                          }
                          names={
                            other
                              ? [short(pick.id), short(other.id)]
                              : undefined
                          }
                        />
                      )}
                    </section>
                    {other && (
                      <section className="card pad">
                        <div className="row">
                          <h2>
                            <span className="inline-icon">
                              <GitCompareArrows />
                              会话对比
                            </span>{" "}
                            <em>
                              {short(pick.id)} vs {short(other.id)}
                            </em>
                          </h2>
                          <button
                            className="link"
                            onClick={() => go(2, other.id, pick.id)}
                          >
                            互换视角 <ArrowRight />
                          </button>
                        </div>
                        <div className="compare-grid">
                          {[
                            [
                              "Token 总量",
                              fmt(pick.total),
                              fmt(other.total),
                              deltaText(pick.total, other.total),
                            ],
                            [
                              "未缓存输入",
                              fmt(pick.input - pick.cached),
                              fmt(other.input - other.cached),
                              deltaText(
                                pick.input - pick.cached,
                                other.input - other.cached,
                              ),
                            ],
                            [
                              "缓存命中率",
                              pick.input ? pct(pick.cached / pick.input) : "—",
                              other.input
                                ? pct(other.cached / other.input)
                                : "—",
                              pick.input && other.input
                                ? (
                                    (pick.cached / pick.input -
                                      other.cached / other.input) *
                                    100
                                  ).toFixed(1) + " pp"
                                : "—",
                            ],
                            [
                              "输入峰值",
                              fmt(pick.peak),
                              fmt(other.peak),
                              deltaText(pick.peak, other.peak),
                            ],
                            [
                              "请求 / 工具调用",
                              `${pick.count} / ${pick.tools}`,
                              `${other.count} / ${other.tools}`,
                              deltaText(pick.count, other.count),
                            ],
                            [
                              "重复 / 大返回 / 暴增",
                              `${pick.repeat} / ${pick.large} / ${pick.spikes}`,
                              `${other.repeat} / ${other.large} / ${other.spikes}`,
                              deltaText(score(pick), score(other)),
                            ],
                          ].map(([k, currVal, baseVal, diff]) => (
                            <div key={k} className="compare-cell">
                              <small>{k}</small>
                              <div>
                                <b>{currVal}</b>
                                <span>vs {baseVal}</span>
                                <em>{diff}</em>
                              </div>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                    <section className="card">
                      <div className="row title wrap-controls">
                        <h2>
                          事件明细{" "}
                          <em>
                            {filteredTrace.length === trace.length
                              ? trace.length
                              : filteredTrace.length + " / " + trace.length}
                          </em>
                        </h2>
                        <div className="seg">
                          {[
                            "全部",
                            "请求",
                            "工具",
                            "重复",
                            "大返回",
                            "暴增",
                          ].map((v, i) => (
                            <button
                              key={v}
                              aria-pressed={traceFilter === i}
                              onClick={() => setTraceFilter(i)}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table>
                          <thead>
                            <tr>
                              <th>时间</th>
                              <th>事件</th>
                              <th>输入 / 缓存（增量）</th>
                              <th>输出 / 返回</th>
                              <th>工具耗时</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredTrace.map((t, i) => (
                              <tr key={i}>
                                <td>
                                  {new Date(t.ts).toLocaleTimeString("zh-CN", {
                                    hour12: false,
                                  })}
                                </td>
                                <td>
                                  {t.kind === "compact" ? "上下文压缩" : t.name}{" "}
                                  {t.repeat && <em>重复</em>}{" "}
                                  {t.spike && <em>暴增</em>}{" "}
                                  {t.drop && <em>缓存骤降</em>}
                                </td>
                                <td>
                                  {t.kind === "request" ? (
                                    <>
                                      {num(t.input)} / {num(t.cached)}
                                      {t.delta !== 0 && (
                                        <span className="delta">
                                          {" "}
                                          ({t.delta > 0 ? "+" : ""}
                                          {fmt(t.delta)})
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                                <td>
                                  {t.kind === "request"
                                    ? num(t.output) +
                                      (t.reasoning > 0
                                        ? `（推理 ${num(t.reasoning)}）`
                                        : "")
                                    : t.bytes === null
                                      ? "—"
                                      : bytes(t.bytes)}
                                </td>
                                <td>{t.ms === null ? "—" : dur(t.ms)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {!filteredTrace.length && (
                        <p className="empty">当前会话没有符合筛选条件的事件</p>
                      )}
                    </section>
                  </>
                ))}
              {page === 3 && (
                <>
                  {stats}
                  <div className="duo">
                    {activity}
                    {distribution}
                  </div>
                  <section className="card pad">
                    <div className="row wrap-controls">
                      <h2>用量构成 · 实测</h2>
                      <div className="controls">
                        <button
                          className="link"
                          onClick={() => exportSnapshot(d, days)}
                        >
                          <Download /> 导出脱敏摘要
                        </button>
                        <button className="link" onClick={() => go(6)}>
                          费率设置 <ArrowRight />
                        </button>
                      </div>
                    </div>
                    <div className="data">
                      {[
                        ["未缓存输入", num(input - cached), "实际新增或未命中"],
                        [
                          "缓存输入",
                          num(cached),
                          input ? "命中占比 " + pct(cached / input) : "—",
                        ],
                        [
                          "输出",
                          num(output),
                          reasoning > 0
                            ? `含推理 ${num(reasoning)} (${pct(reasoning / output)})`
                            : "含推理输出子集",
                        ],
                        [
                          "模拟 API 费用",
                          cost === null ? "未设费率" : "$" + cost.toFixed(2),
                          saved !== null && saved > 0
                            ? "缓存约省 $" + saved.toFixed(2)
                            : "按自定义单价估算",
                        ],
                      ].map(([k, v, sub]) => (
                        <div key={k}>
                          <small>{k}</small>
                          <b>{v}</b>
                          <small>{sub}</small>
                        </div>
                      ))}
                    </div>
                    <p className="note">
                      总量 = 输入 +
                      输出。缓存输入包含在输入内，推理输出包含在输出内。费用与缓存节省由自定义的统一费率模拟，实际订阅或分层账单不可用。
                    </p>
                  </section>
                </>
              )}
              {page === 4 && (
                <section className="card">
                  <div className="row title wrap-controls">
                    <h2>
                      工具频次 <em>{num(calls)} 次调用</em>
                    </h2>
                    <div className="controls">
                      <label className="select">
                        <select
                          aria-label="工具排序"
                          value={toolSort}
                          onChange={(e) => setToolSort(+e.target.value)}
                        >
                          {[
                            "调用次数 ↓",
                            "返回总大小 ↓",
                            "相同参数 ↓",
                            "大返回 ↓",
                            "累计耗时 ↓",
                            "单次最慢 ↓",
                          ].map((t, i) => (
                            <option value={i} key={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <ChevronDown />
                      </label>
                      <button className="link" onClick={() => go(5)}>
                        定位会话 <ArrowRight />
                      </button>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table>
                      <thead>
                        <tr>
                          <th>工具</th>
                          <th>次数</th>
                          <th>相同参数</th>
                          <th>返回总大小</th>
                          <th>大返回</th>
                          <th>累计耗时</th>
                          <th>单次最慢</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedTools.map((t) => (
                          <tr key={t.name}>
                            <td>
                              <b>{t.name}</b>
                            </td>
                            <td>{num(t.calls)}</td>
                            <td>{t.repeat}</td>
                            <td>{bytes(t.bytes)}</td>
                            <td>{t.large}</td>
                            <td>{t.paired ? dur(t.ms) : "—"}</td>
                            <td>{t.paired ? dur(t.maxMs) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="note pad">
                    参数先做 JSON 键序归一化再生成 HMAC
                    指纹。仅统计可配对的返回字节与用时。轮询、重试和等待可能需要相同参数。
                  </p>
                </section>
              )}
              {page === 5 && (
                <>
                  {insight}
                  <section className="card pad">
                    <h2>优先核查的会话</h2>
                    <p className="note">
                      综合筛选四类上下文膨胀信号：相同参数重复调用、至少 32 KiB
                      的大返回、单步至少 16K Token
                      的输入暴增，以及连续轮次中的缓存命中骤降。以下是排查建议，无法据此推算节省的
                      Token。
                    </p>
                    {!hints.length && (
                      <p className="empty">
                        当前范围未发现重复调用、大返回或上下文突变
                      </p>
                    )}
                    {hints.map((s, idx) => {
                      const peer =
                        sessions.find(
                          (x) => x.id !== s.id && x.project === s.project,
                        ) ?? sessions.find((x) => x.id !== s.id);
                      return (
                        <div key={s.id} className="hint row">
                          <button
                            className="hint-main"
                            onClick={() => go(2, s.id)}
                          >
                            <b>{short(s.id)}</b>
                            <span>
                              {agentName(s.agent)} · 大返回 {s.large} · 重复{" "}
                              {s.repeat} · 暴增 {s.spikes}
                              {s.drops > 0 && ` · 缓存骤降 ${s.drops}`} ·
                              输入峰值 {fmt(s.peak)}
                              <small>{adviceFor(s)}</small>
                            </span>
                          </button>
                          {peer && idx < 5 && (
                            <button
                              className="link"
                              title="与同项目或参考会话对比"
                              onClick={() => go(2, s.id, peer.id)}
                            >
                              对比 {short(peer.id)}
                            </button>
                          )}
                          <ChevronRight />
                        </div>
                      );
                    })}
                  </section>
                </>
              )}
              {page === 6 && (
                <>
                  <section className="card pad settings">
                    <div className="row wrap-controls">
                      <h2>本地索引</h2>
                      <button
                        className="link"
                        onClick={() => exportSnapshot(d, days)}
                      >
                        <Download /> 导出脱敏摘要 (JSON)
                      </button>
                    </div>
                    <p>
                      活动会话目录 · 每 15 秒检查更新 · {source.files}{" "}
                      个文件已索引（Codex {source.agents?.codex ?? 0} · Claude
                      Code {source.agents?.claude ?? 0}）
                    </p>
                    <p>
                      读取失败 {source.skipped} · 异常行 {source.errors} ·
                      缺少调用 ID 的返回 {source.unpaired} ·
                      当前时间段旧格式请求 {sum((s) => s.legacy)}
                    </p>
                    <p>
                      支持只读扫描 Codex rollout 日志与 Claude Code
                      项目会话日志。项目路径、会话 ID
                      与归一化参数使用本机随机密钥生成 HMAC
                      匿名摘要，保留工具及模型名称、时间和用量，不保存正文或原始参数。
                    </p>
                  </section>
                  <section className="card pad settings">
                    <div className="row wrap-controls">
                      <h2>估算费率 · 美元 / 百万 Token</h2>
                      <div className="seg">
                        <button
                          title="本地模拟示例：$2.5 / $0.25 / $10"
                          onClick={() => applyPreset(["2.5", "0.25", "10"])}
                        >
                          常规参考
                        </button>
                        <button
                          title="本地模拟示例：$15 / $1.5 / $75"
                          onClick={() => applyPreset(["15", "1.5", "75"])}
                        >
                          高阶参考
                        </button>
                        <button onClick={() => applyPreset(["", "", ""])}>
                          清空
                        </button>
                      </div>
                    </div>
                    <p>
                      「常规参考」（$2.5 / $0.25 / $10）与「高阶参考」（$15 /
                      $1.5 /
                      $75）仅为本地模拟示例数字，并非厂商公布定价；可自行输入或留空关闭估算，仅存于当前浏览器。
                    </p>
                    <div className="fields">
                      {["未缓存输入", "缓存输入", "输出"].map((k, i) => (
                        <label key={k}>
                          {k}
                          <input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="未设置"
                            value={rates[i]}
                            onChange={(e) => {
                              const next = rates.slice();
                              next[i] = e.target.value;
                              applyPreset(next);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <button className="link" onClick={() => go(3)}>
                      查看 Token 分析 <ArrowRight />
                    </button>
                  </section>
                </>
              )}
            </>
          )}
        </article>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <App />
  </QueryClientProvider>,
);
