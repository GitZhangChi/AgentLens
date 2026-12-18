export const line = (type: string, payload: unknown, time = Date.now()) =>
  JSON.stringify({ type, timestamp: new Date(time).toISOString(), payload }) +
  "\n";
export const meta = (id = "example") =>
  line("session_meta", { id, cwd: "/private/test-directory" });
export const usage = (n: number) => ({
  input_tokens: n,
  cached_input_tokens: Math.floor(n * 0.75),
  output_tokens: 10,
  reasoning_output_tokens: 5,
  total_tokens: n + 10,
});
export const req = (
  id: string,
  n: number,
  time = Date.now(),
  model = "sample-small",
) =>
  line("token_usage_record", { response_id: id, model, usage: usage(n) }, time);
export const snapshot = (total: number, last: number) =>
  line("event_msg", {
    type: "token_count",
    info: { total_token_usage: usage(total), last_token_usage: usage(last) },
  });
export const tool = (
  i: number,
  t = Date.now(),
  args: unknown = "do not retain these arguments",
) =>
  line(
    "response_item",
    {
      type: "function_call",
      name: "read_file",
      arguments: typeof args === "string" ? args : JSON.stringify(args),
      call_id: String(i),
    },
    t,
  ) +
  line(
    "response_item",
    {
      type: "function_call_output",
      output: "synthetic".repeat(4000),
      call_id: String(i),
    },
    t + 2,
  );
export const claudeAssistant = ({
  id,
  sessionId = "claude-example",
  cwd = "/private/test-directory",
  model = "sample-medium",
  input = 50,
  cacheWrite = 200,
  cacheRead = 1000,
  output = 30,
  tools = [] as Array<{ id: string; name: string; input: unknown }>,
  time = Date.now(),
}: {
  id: string;
  sessionId?: string;
  cwd?: string;
  model?: string;
  input?: number;
  cacheWrite?: number;
  cacheRead?: number;
  output?: number;
  tools?: Array<{ id: string; name: string; input: unknown }>;
  time?: number;
}) =>
  JSON.stringify({
    type: "assistant",
    uuid: "u-" + id + "-" + output,
    timestamp: new Date(time).toISOString(),
    sessionId,
    cwd,
    message: {
      id,
      role: "assistant",
      model,
      content: tools.map((t) => ({
        type: "tool_use",
        id: t.id,
        name: t.name,
        input: t.input,
      })),
      usage: {
        input_tokens: input,
        cache_creation_input_tokens: cacheWrite,
        cache_read_input_tokens: cacheRead,
        output_tokens: output,
      },
    },
  }) + "\n";

export const claudeToolResult = ({
  toolUseId,
  content,
  sessionId = "claude-example",
  cwd = "/private/test-directory",
  time = Date.now(),
}: {
  toolUseId: string;
  content: unknown;
  sessionId?: string;
  cwd?: string;
  time?: number;
}) =>
  JSON.stringify({
    type: "user",
    uuid: "res-" + toolUseId,
    timestamp: new Date(time).toISOString(),
    sessionId,
    cwd,
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: toolUseId,
          content,
        },
      ],
    },
  }) + "\n";

export function demo(): Array<{ name: string; data: string }> {
  const files: Array<{ name: string; data: string }> = [];
  for (let i = 0; i < 5; i++) {
    const id = "fictional-" + i;
    let content = line("session_meta", { id, cwd: "/example/" + i });
    for (let day = 0; day < 7; day++) {
      const d = new Date();
      d.setDate(d.getDate() - 6 + day);
      d.setHours(0, 0, 0, 0);
      for (let j = 0; j < (7 - i) * [3, 8, 6, 13, 5, 8, 10][day]; j++) {
        const key = id + "-" + day + "-" + j,
          t = +d + j * 50;
        const boost = i === 0 && day === 6 && j === 5 ? 22000 : 0;
        content += req(
          key,
          Math.floor(
            13000 + day * 1000 + Math.sin(j * 0.12) * 6000 + j * 90 + boost,
          ),
          t,
          i % 2 ? "sample-medium" : "sample-small",
        );
        if (j % 12 === 0) content += tool(i * 10000 + day * 100 + j, t + 10);
      }
    }
    files.push({ name: "rollout-demo-" + i + ".jsonl", data: content });
  }
  let claude = "";
  for (let day = 0; day < 7; day++) {
    const d = new Date();
    d.setDate(d.getDate() - 6 + day);
    d.setHours(0, 0, 0, 0);
    for (let j = 0; j < 2 * [3, 5, 4, 6, 4, 5, 6][day]; j++) {
      const t = +d + j * 80;
      const callId = `ct-${day}-${j}`;
      claude += claudeAssistant({
        id: `cmsg-${day}-${j}`,
        sessionId: "fictional-claude-5",
        cwd: "/example/0",
        model: "sample-medium",
        input: 400,
        cacheWrite: j === 0 ? 3200 : 300,
        cacheRead: 9000 + j * 500,
        output: 45,
        tools:
          j % 6 === 0
            ? [
                {
                  id: callId,
                  name: "read_file",
                  input: { path: "synthetic.ts", limit: 100 },
                },
              ]
            : [],
        time: t,
      });
      if (j % 6 === 0) {
        claude += claudeToolResult({
          toolUseId: callId,
          content: "synthetic".repeat(4000),
          sessionId: "fictional-claude-5",
          cwd: "/example/0",
          time: t + 18,
        });
      }
    }
  }
  files.push({ name: "claude-demo-5.jsonl", data: claude });
  return files;
}
