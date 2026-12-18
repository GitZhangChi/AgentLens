import { useState, useEffect, useRef } from "react";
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
} from "lucide-react";
import type { Item, Report } from "../../packages/core";
import { Chart, Split, colors, fmt, pct, bytes } from "./charts";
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
const short = (id: string) => "#" + id.slice(-7);
const num = (x: number) => x.toLocaleString("en");
const date = (x: number) =>
  new Date(x).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const go = (page: number, id = "") =>
  (location.hash = routes[page] + (id ? "/" + id : ""));
function App() {
  const [hash, setHash] = useState(location.hash);
  const [path, id] = hash.slice(1).split("/");
  const page = Math.max(0, routes.indexOf(path));
  const [days, setDays] = useState(7),
    [dark, setDark] = useState(localStorage.theme === "dark"),
    [menu, setMenu] = useState(false),
    [q, setQ] = useState(""),
    [metric, setMetric] = useState(0),
    [mode, setMode] = useState(0);
  const [rates, setRates] = useState<string[]>(() =>
    JSON.parse(localStorage.rates || '["","",""]'),
  );
  const search = useRef<HTMLInputElement>(null);
  const report = useQuery<Report>({
    queryKey: [days, id],
    queryFn: async () => {
      const response = await fetch(
        "/api/report?days=" +
          days +
          (id ? "&id=" + encodeURIComponent(id) : ""),
      );
      if (!response.ok) throw Error();
      return response.json();
    },
    refetchInterval: 15000,
    retry: 1,
  });
  useEffect(() => {
    const route = () => {
      setHash(location.hash);
      setMenu(false);
      setQ("");
      window.scrollTo(0, 0);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        go(1);
        setTimeout(() => search.current?.focus(), 150);
      }
    };
    window.addEventListener("hashchange", route);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", route);
      window.removeEventListener("keydown", key);
    };
  }, []);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const d = report.data;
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
  const { sessions, tools, points, source, trace } = d;
  const sum = (f: (x: Item) => number) =>
    sessions.reduce((a, b) => a + f(b), 0);
  const total = sum((x) => x.total),
    input = sum((x) => x.input),
    cached = sum((x) => x.cached),
    output = sum((x) => x.output),
    calls = sum((x) => x.tools),
    repeat = sum((x) => x.repeat),
    large = sum((x) => x.large);
  const top = sessions[0],
    pick = sessions.find((x) => x.id === id);
  const modelData = Object.fromEntries(
    Object.entries(d.models).map(([m, u]) => [m, u.input + u.output]),
  );
  const projectData = Object.fromEntries(
    Object.entries(d.projects).map(([m, u]) => ["项目 " + m, u]),
  );
  const series = [
    points.map((x) => x.total),
    points.map((x) => x.input - x.cached),
    points.map((x) => x.output),
    points.map((x) => x.count),
    points.map((x) => (x.input ? (x.cached / x.input) * 100 : 0)),
  ];
  const range =
    days === 1 ? "今天" : points[0].label + " – " + points.at(-1)!.label;
  const cost = rates.every((x) => x.trim() && Number.isFinite(+x) && +x >= 0)
    ? ((input - cached) * +rates[0] + cached * +rates[1] + output * +rates[2]) /
      1e6
    : null;
  const filtered = sessions.filter((s) =>
    [short(s.id), s.project, s.model]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const list = (compact = false) => (
    <section className="list card">
      <div className="row title">
        <h2>
          {compact ? "高消耗会话" : "会话"}{" "}
          <em>{compact ? "Top 5" : filtered.length}</em>
        </h2>
        {compact ? (
          <button className="link" onClick={() => go(1)}>
            查看全部 <ArrowRight />
          </button>
        ) : (
          <label className="search">
            <Search />
            <input
              ref={search}
              placeholder="会话、项目或模型"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        )}
      </div>
      <div className="overflow-x-auto">
        <table>
          <thead>
            <tr>
              <th>会话 / 项目</th>
              <th>模型</th>
              <th>Token 总量 ↓</th>
              <th>缓存命中</th>
              <th>工具调用</th>
              <th>最后活动</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(compact ? sessions.slice(0, 5) : filtered).map((s) => (
              <tr key={s.id} onClick={() => go(2, s.id)} className="selectable">
                <td>
                  <button className="cell">
                    <span className="terminal">
                      <Terminal />
                    </span>
                    <span>
                      <b>{short(s.id)}</b>
                      <small>项目 {s.project}</small>
                    </span>
                  </button>
                </td>
                <td>
                  <span className="model">{s.model}</span>
                </td>
                <td title={num(s.total)}>
                  <b>{fmt(s.total)}</b>
                  <div className="meter">
                    <i
                      style={{
                        width: (100 * s.total) / (top?.total || 1) + "%",
                      }}
                    />
                  </div>
                </td>
                <td>{s.input ? pct(s.cached / s.input) : "—"}</td>
                <td>{num(s.tools)}</td>
                <td>{date(s.ts)}</td>
                <td>
                  <ChevronRight />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && <p className="empty">没有符合条件的会话</p>}
    </section>
  );
  const activity = (
    <section className="card pad">
      <div className="row">
        <h2>Token 用量趋势</h2>
        <label className="select">
          <select
            aria-label="趋势口径"
            value={metric}
            onChange={(e) => setMetric(+e.target.value)}
          >
            {[
              "全部 Token",
              "未缓存输入",
              "输出 Token",
              "请求次数",
              "缓存命中率 (%)",
            ].map((t, i) => (
              <option value={i} key={t}>
                {t}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      <Chart values={series[metric]} labels={points.map((x) => x.label)} />
    </section>
  );
  const distribution = (
    <section className="card pad">
      <div className="row">
        <h2>用量分布</h2>
        <div className="seg">
          {["项目", "模型"].map((x, i) => (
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
      <Split
        data={mode ? modelData : projectData}
        label={mode ? "个模型" : "个项目"}
      />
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
        ["输出 Token", fmt(output), num(output) + " tokens", ArrowUpRight, 2],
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
        次工具返回达到 32 KiB
      </span>
      <span>
        {page === 5 ? "定位首条" : "查看诊断"} <ArrowRight />
      </span>
    </button>
  );
  const traceRequests = trace.filter((e) => e.kind === "request");
  const hints = [...sessions]
    .sort((a, b) => b.large + b.repeat - (a.large + a.repeat))
    .filter((s) => s.large + s.repeat);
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
                  href={"#" + routes[i]}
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
            <b>{source.demo ? "合成数据" : "本机 Codex"}</b>
            <i />
          </div>
          <small>{source.files} 个日志文件 · 本地索引</small>
        </div>
        <div className="version">
          <ShieldCheck />
          仅限本机<span>v0.1.0</span>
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
                    ? short(pick.id) + " · 项目 " + pick.project
                    : "Codex  ·  " +
                      range +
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
                    aria-pressed={days === n}
                    onClick={() => {
                      setDays(n);
                      if (id) go(2);
                    }}
                  >
                    {n === 1 ? "今天" : "近 " + n + " 天"}
                  </button>
                ))}
              </div>
            )}
          </div>
          {!!(source.skipped + source.errors) && (
            <button className="warn" onClick={() => go(6)}>
              有 {source.skipped} 个文件未读取，{source.errors}{" "}
              条异常记录。查看数据范围
            </button>
          )}
          {page !== 6 && !sessions.length ? (
            <section className="card empty">
              所选时间暂无活动。请检查本机日志目录或扩大日期范围。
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
                      选择会话查看每次请求、工具用时和返回大小。
                    </div>
                    {list()}
                  </>
                ) : (
                  <>
                    <section className="card pad">
                      <div className="row">
                        <h2>每次请求的输入 Token</h2>
                        <button className="link" onClick={() => go(1)}>
                          返回会话 <ArrowRight />
                        </button>
                      </div>
                      <p className="note">
                        {pick.count} 次请求 · 峰值 {num(pick.peak)} ·{" "}
                        {pick.compact} 次上下文压缩 · {pick.repeat} 次重复调用 ·{" "}
                        {pick.large} 次大返回
                      </p>
                      {!!traceRequests.length && (
                        <Chart values={traceRequests.map((r) => r.input)} />
                      )}
                    </section>
                    <section className="card">
                      <div className="row title">
                        <h2>
                          事件明细 <em>{trace.length}</em>
                        </h2>
                        <div className="seg">
                          {["全部", "工具", "重复", "大返回"].map((v, i) => (
                            <button
                              key={v}
                              aria-pressed={q === String(i) || (i === 0 && !q)}
                              onClick={() => setQ(String(i))}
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
                              <th>输入 / 缓存</th>
                              <th>输出 / 返回</th>
                              <th>工具耗时</th>
                            </tr>
                          </thead>
                          <tbody>
                            {trace
                              .filter((t) =>
                                q === "1"
                                  ? t.kind === "tool"
                                  : q === "2"
                                    ? t.repeat
                                    : q === "3"
                                      ? (t.bytes ?? 0) >= 32768
                                      : true,
                              )
                              .map((t, i) => (
                                <tr key={i}>
                                  <td>
                                    {new Date(t.ts).toLocaleTimeString(
                                      "zh-CN",
                                      { hour12: false },
                                    )}
                                  </td>
                                  <td>
                                    {t.kind === "compact"
                                      ? "上下文压缩"
                                      : t.name}{" "}
                                    {t.repeat && <em>重复</em>}
                                  </td>
                                  <td>
                                    {t.kind === "request"
                                      ? num(t.input) + " / " + num(t.cached)
                                      : "—"}
                                  </td>
                                  <td>
                                    {t.kind === "request"
                                      ? num(t.output)
                                      : t.bytes === null
                                        ? "—"
                                        : bytes(t.bytes)}
                                  </td>
                                  <td>
                                    {t.ms === null ? "—" : num(t.ms) + " ms"}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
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
                    <div className="row">
                      <h2>用量构成 · 实测</h2>
                      <button className="link" onClick={() => go(6)}>
                        费率设置 <ArrowRight />
                      </button>
                    </div>
                    <div className="data">
                      {[
                        ["未缓存输入", num(input - cached)],
                        ["缓存输入", num(cached)],
                        ["输出", num(output)],
                        [
                          "模拟 API 费用",
                          cost === null ? "未设费率" : "$" + cost.toFixed(2),
                        ],
                      ].map(([k, v]) => (
                        <div key={k}>
                          <small>{k}</small>
                          <b>{v}</b>
                        </div>
                      ))}
                    </div>
                    <p className="note">
                      总量 = 输入 +
                      输出。缓存命中率按缓存输入占全部输入的比例计算。费用由自定义的统一费率估算，实际账单不可用。
                    </p>
                  </section>
                </>
              )}
              {page === 4 && (
                <section className="card">
                  <div className="row title">
                    <h2>
                      工具频次 <em>{num(calls)} 次调用</em>
                    </h2>
                    <button className="link" onClick={() => go(5)}>
                      定位会话 <ArrowRight />
                    </button>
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
                        </tr>
                      </thead>
                      <tbody>
                        {tools.map((t) => (
                          <tr key={t.name}>
                            <td>
                              <b>{t.name}</b>
                            </td>
                            <td>{num(t.calls)}</td>
                            <td>{t.repeat}</td>
                            <td>{bytes(t.bytes)}</td>
                            <td>{t.large}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="note pad">
                    仅统计可配对的返回字节。轮询、重试和等待可能需要相同参数。
                  </p>
                </section>
              )}
              {page === 5 && (
                <>
                  {insight}
                  <section className="card pad">
                    <h2>优先核查的会话</h2>
                    <p className="note">
                      同会话、同工具、相同参数从第二次起计为重复。大返回按 32
                      KiB 筛选。以下是排查建议，无法据此推算节省的 Token。
                    </p>
                    {!hints.length && (
                      <p className="empty">当前范围未发现重复调用或大返回</p>
                    )}
                    {hints.map((s) => (
                      <button
                        key={s.id}
                        className="hint row"
                        onClick={() => go(2, s.id)}
                      >
                        <b>{short(s.id)}</b>
                        <span>
                          大返回 {s.large} · 重复 {s.repeat} · 输入峰值{" "}
                          {fmt(s.peak)}
                          <small>
                            {s.large
                              ? "先限制输出行数或字段，再对照下一次请求的输入变化。"
                              : "检查重复参数对应的轮询间隔，复用未变化的查询结果。"}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                  </section>
                </>
              )}
              {page === 6 && (
                <>
                  <section className="card pad settings">
                    <h2>本地索引</h2>
                    <p>
                      活动会话目录 · 每 15 秒检查更新 · {source.files}{" "}
                      个文件已索引
                    </p>
                    <p>
                      读取失败 {source.skipped} · 异常行 {source.errors} ·
                      缺少调用 ID 的返回 {source.unpaired} ·
                      当前时间段旧格式请求 {sum((s) => s.legacy)}
                    </p>
                    <p>
                      仅读取指定目录的 rollout 日志。项目路径和会话 ID
                      使用本机随机密钥生成匿名编号。保留工具及模型名称、时间和用量，不保存正文或原始参数。
                    </p>
                  </section>
                  <section className="card pad settings">
                    <h2>估算费率 · 美元 / 百万 Token</h2>
                    <p>
                      自行输入三项模拟单价，应用于全部模型，仅存于当前浏览器。留空关闭估算。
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
                              setRates(next);
                              localStorage.rates = JSON.stringify(next);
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
