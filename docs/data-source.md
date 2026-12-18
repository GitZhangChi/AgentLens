# 数据源核查

只读扫描活动会话目录，识别 Codex 的 `rollout-*.jsonl` / `rollout-*.jsonl.zst` 与 Claude Code 的 `*.jsonl`（含 `subagents/*.jsonl`）。默认自动发现存在的 `CODEX_HOME/sessions`（或 `~/.codex/sessions`）与 `CLAUDE_CONFIG_DIR/projects`（或 `~/.claude/projects`）。可用 `AGENTLENS_SOURCE` 指定单个或多个目录（使用系统路径分隔符分隔）。归档目录不在默认范围内。

- **项目与会话匿名统一**：Codex `session_meta` 与 Claude Code 记录内的 `cwd` 使用同一本机随机密钥做 HMAC，同一工作目录在双端映射为相同的 6 位匿名项目编号。
- **Codex 计数口径**：`token_usage_record.usage` 为单次请求，按 `response_id` 去重，优先使用记录内的 `model`；`thread_token_usage` 与 `turn_token_usage` 不再叠加，紧随其后的 `event_msg.token_count` 不重复计入。缺少新记录且非分支文件时，才从 `token_count.info.total_token_usage` 做相邻差分，忽略重复快照，重置后回退 `last_token_usage`。缓存输入包含在 `input_tokens` 内，`reasoning_output_tokens` 作为 `output_tokens` 的推理子集单独记录，不重复计入总量。[上游计数定义](https://github.com/openai/codex/blob/main/codex-rs/tui/src/token_usage.rs)。
- **Claude Code 计数口径**：读取 `type: "assistant"` 的 `message.usage`，将 `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` 归一化为总输入 `input`，将 `cache_read_input_tokens` 记为缓存命中 `cached`，与 Codex 保持同一命中率与总量（`input + output`）口径。同一 `message.id` 的多行流式分片按最大值收敛，忽略 0 Token 合成占位记录；`compact_boundary` 与 `isCompactSummary` 记为上下文压缩。
- **工具配对与归一化指纹**：Codex 取 `response_item` 下的 `function_call` / `custom_tool_call` 与对应 `*_output`（按 `call_id` 配对）；Claude Code 取 `tool_use` 与 `tool_result`（按 `tool_use_id` 配对）。参数若为 JSON 字符串或对象，先递归排序键名再做 HMAC 指纹，消除键序与空白差异；返回大小按 UTF-8 字节统计，耗时按配对时间戳非负差值统计。
- **上下文突变启发式**：同一会话连续两次请求输入增长达到 16,384 Token 记为单步输入暴增；非压缩轮次后，若上一轮输入至少 8,192 Token 且缓存命中率不低于 50%，下一轮命中率跌破 25% 且未缓存输入至少 8,192 Token，记为缓存命中骤降。
- 使用本机时区和事件时间。请求输入可近似反映上下文大小。无法恢复完整上下文正文、实际订阅账单或真实节省金额。
