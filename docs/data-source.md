# 数据源核查

本机 Windows，Codex CLI 0.178.0，Node 24。只读抽查活动日志，识别出 rollout-*.jsonl 和 rollout-*.jsonl.zst。默认 CODEX_HOME/sessions 或 ~/.codex/sessions。可用 AGENTLENS_SOURCE 指定测试目录。归档目录不在范围内。

- session_meta 给出会话 ID、目录及分支来源。turn_context 和 thread_settings_applied 提供模型提示。
- token_usage_record.usage 是单次请求。按 response_id 去重，优先使用记录内的 model。thread_token_usage 和 turn_token_usage 不再叠加。抽样发现 event_msg.token_count 经常紧随其后，重复描述同一次请求。
- 文件缺少上述记录时，才从 token_count.info.total_token_usage 做差，忽略重复快照。首条或重置后用 last_token_usage，缺失时取当前累计。旧分支文件不猜测继承量。缓存输入在输入内，推理输出在输出内。[上游计数定义](https://github.com/openai/codex/blob/main/codex-rs/tui/src/token_usage.rs)。
- 工具取 response_item 下的 function_call、custom_tool_call 和对应 output，按 call_id 配对。返回大小指 UTF-8 字节。相同参数指纹仅用于提示核查。
- 使用本机时区和事件时间。请求输入可近似反映上下文大小。无法恢复完整上下文、实际账单或真实节省金额。
