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
export const tool = (i: number, t = Date.now()) =>
  line(
    "response_item",
    {
      type: "function_call",
      name: "read_file",
      arguments: "do not retain these arguments",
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
export function demo() {
  const data = [];
  for (let i = 0; i < 6; i++) {
    const id = "fictional-" + i;
    let content = line("session_meta", { id, cwd: "/example/" + i });
    for (let day = 0; day < 7; day++) {
      const d = new Date();
      d.setDate(d.getDate() - 6 + day);
      d.setHours(0, 0, 0, 0);
      for (let j = 0; j < (7 - i) * [3, 8, 6, 13, 5, 8, 10][day]; j++) {
        const key = id + "-" + day + "-" + j,
          t = +d + j * 50;
        content += req(
          key,
          Math.floor(13000 + day * 1000 + Math.sin(j * 0.12) * 6000 + j * 90),
          t,
          i % 2 ? "sample-medium" : "sample-small",
        );
        if (j % 12 === 0) content += tool(i * 10000 + day * 100 + j, t + 10);
      }
    }
    data.push(content);
  }
  return data;
}
