# AgentLens

[![CI](https://github.com/GitZhangChi/AgentLens/actions/workflows/ci.yml/badge.svg)](https://github.com/GitZhangChi/AgentLens/actions/workflows/ci.yml) · [MIT](LICENSE)

A local-first Codex and Claude Code usage profiler with a Chinese UI and CLI. Follow an unusual day down to a session, compare two runs side-by-side, trace context spikes or cache drops, and review repeated or slow tool calls. No API keys or cloud service.

AgentLens 让你从一天的用量峰值定位到具体会话，并排对比两次任务的输入增长曲线，排查重复工具调用、大段返回、单步输入暴增与缓存骤降，决定下一轮该怎样收敛上下文。

![AgentLens dashboard with synthetic sessions](docs/preview.png)

_The screenshot uses synthetic sessions. 截图由独立测试目录中的合成数据生成。_

## Run locally

Use Node.js 24. Install dependencies once, build and start the local server.

```sh
npm ci
npm run build
npm start
```

Open [127.0.0.1:4317](http://127.0.0.1:4317/). Stop with Ctrl+C. The first scan completes before the server listens. Later scans check for changes every 15 seconds. With no logs the UI shows an empty state.

For a quick terminal summary without starting the web server:

```sh
npm run report
npm run report -- --days 30
npm run report -- --days 7 --json
```

To try only synthetic data after building, run `npm run demo` and visit [127.0.0.1:4329](http://127.0.0.1:4329/). The demo runs independently in a temporary directory with synthetic Codex and Claude Code logs.

## 用法

- **从峰值定位会话**。在「用量概览」或「Token 分析」切换趋势指标，点图中的日期或小时，或直接点「峰值」。也可以用图下的时段下拉框。会话按所选指标降序排列，Token 和请求次数旁的百分比表示该会话在整个时段的占比。点一行查看时间线，选择「对比会话」做同一时段的比较。「清除时段」恢复原来的今天、近 7 天或近 30 天范围。
- **用量概览**。选择今天、近 7 天或近 30 天，按项目、模型或来源（Codex / Claude Code）切换分布，查看包含推理输出子集的趋势曲线。同一项目目录在双端自动归并为同一匿名项目编号。
- **会话列表 → 调用时间线 & 会话对比**。用 Ctrl+K 搜索，或按来源筛选，支持按 Token 总量、未缓存输入、输入峰值、单步暴增、工具调用和最后活动排序。进入会话后可选择另一条会话并排对比双线输入增长曲线与核心指标差值，也可按请求、工具、重复、大返回与暴增筛选明细。
- **工具检查 → 上下文诊断**。参数经 JSON 键序归一化后计算匿名指纹；支持按调用次数、返回总大小、相同参数、累计耗时与单次最慢排序，并综合识别 ≥32 KiB 大返回、≥16K 单步输入暴增与中途缓存命中骤降。
- **设置 → Token 分析 & 脱敏导出**。可输入或一键选用模拟单价估算 API 费用与缓存命中节省额（缓存输入包含在输入内，推理输出包含在输出内；模拟值无法反映订阅账单），并支持导出仅含匿名聚合指标的 JSON 摘要。

## Data and privacy

The server listens on IPv4 loopback only. No account or menu permissions are required. Other processes on the same computer may reach the local port. Do not expose it over a network.

| Variable         | Default                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| AGENTLENS_SOURCE | Active `CODEX_HOME/sessions` (`~/.codex/sessions`) and `CLAUDE_CONFIG_DIR/projects` (`~/.claude/projects`), or path-delimiter separated directories |
| AGENTLENS_HOME   | `~/.agentlens` (local SQLite index)                                                                                                                 |
| AGENTLENS_PORT   | `4317`                                                                                                                                              |

The source is read-only. Session text, tool arguments and outputs are processed in memory. The local index stores pseudonymous IDs, keyed fingerprints, timestamps, agent/model/tool names, durations, sizes and counts. Treat this data as private. Use a separate index directory for each source set. To reset the index, stop the server and remove only its `index-v1.sqlite` files. Browser preferences live in local storage.

Only active session directories are scanned by default. CLI log formats can change. Usage measures observed requests, including reused input. Partial files and unexplained gaps are possible. See [data source notes](docs/data-source.md), [architecture](ARCHITECTURE.md), [roadmap](ROADMAP.md) and [security](SECURITY.md).

## Development

```sh
npm test
npm run build
npm run e2e
npm run bench
```

Local Playwright uses installed Chrome. CI installs Chromium. All tests use fixtures. The benchmark reports initial indexing, one append and a range query for synthetic requests.

Independent community project. [MIT](LICENSE) applies to the project code. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies.
