# AgentLens

[![CI](https://github.com/GitZhangChi/AgentLens/actions/workflows/ci.yml/badge.svg)](https://github.com/GitZhangChi/AgentLens/actions/workflows/ci.yml) · [MIT](LICENSE)

A local-first Codex profiler with a Chinese UI. Follow an unusual day down to a session, inspect request size and review repeated tool calls. No API keys or cloud service.

AgentLens 让你从一天的用量峰值找到具体会话，对照输入增长、重复工具调用与大段返回，决定下一轮该怎样缩小上下文。

![AgentLens dashboard with synthetic sessions](docs/preview.png)

*The screenshot uses synthetic sessions. 截图由独立测试目录中的合成数据生成。*

## Run locally

Use Node.js 24. Install dependencies once, build and start the local server.

```sh
npm ci
npm run build
npm start
```

Open [127.0.0.1:4317](http://127.0.0.1:4317/). Stop with Ctrl+C. The first scan completes before the server listens. Later scans check for changes every 15 seconds. With no logs the UI shows an empty state.

To try only synthetic data after building, run `npm run demo` and visit [127.0.0.1:4329](http://127.0.0.1:4329/). The demo runs independently in a temporary directory.

## 用法

- **用量概览**。选择今天、近 7 天或近 30 天，切换项目或模型分布。当日尚未结束，请留意部分日期的用量。
- **会话列表 → 调用时间线**。用 Ctrl+K 按匿名编号或模型搜索，点会话查看每次请求的输入和工具返回。会话上的模型是最后一次请求的模型。
- **工具检查 → 上下文诊断**。筛选相同参数调用与至少 32 KiB 的返回。检查轮询是否必要，在下一次相似任务中限制返回字段或行数。重复不一定意味着浪费。
- **设置 → Token 分析**。可输入统一的每百万 Token 单价模拟 API 费用。缓存输入包含在输入中，推理输出包含在输出中。模拟值无法反映订阅账单。

## Data and privacy

The server listens on IPv4 loopback only. No account or menu permissions are required. Other processes on the same computer may reach the local port. Do not expose it over a network.

| Variable | Default |
| --- | --- |
| AGENTLENS_SOURCE | CODEX_HOME/sessions or ~/.codex/sessions |
| AGENTLENS_HOME | ~/.agentlens (local SQLite index) |
| AGENTLENS_PORT | 4317 |

The source is read-only. Session text, tool arguments and outputs are processed in memory. The local index stores pseudonymous IDs, keyed fingerprints, timestamps, model and tool names, sizes and counts. Treat this data as private. Use a separate index directory for each source. To reset the index, stop the server and remove only its index-v1.sqlite files. Browser preferences live in local storage.

Only the active sessions directory is scanned. CLI log formats can change. Usage measures observed requests, including reused input. Partial files and unexplained gaps are possible. See [data source notes](docs/data-source.md), [architecture](ARCHITECTURE.md), [roadmap](ROADMAP.md) and [security](SECURITY.md).

## Development

```sh
npm test
npm run build
npm run e2e
npm run bench
```

Local Playwright uses installed Chrome. CI installs Chromium. All tests use fixtures. The benchmark reports initial indexing, one append and a range query for synthetic requests.

Independent community project. [MIT](LICENSE) applies to the project code. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies.
