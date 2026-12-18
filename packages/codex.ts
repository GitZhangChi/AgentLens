import { createHmac } from "node:crypto";
import type { State, AgentEvent, Usage } from "./core.ts";
export const mask = (s: string, salt: string) =>
  createHmac("sha256", salt).update(s).digest("hex").slice(0, 24);
export const initial = (id: string): State => ({
  sid: id,
  project: id.slice(0, 6),
  model: "unknown",
  modern: false,
  fork: false,
  errors: 0,
});
const name = (s: unknown) =>
  typeof s === "string" && /^[\w.:-]{1,90}$/.test(s) ? s : "unknown";
function usage(x: any): Usage | undefined {
  if (!x) return;
  const {
    input_tokens: input,
    cached_input_tokens: cached = 0,
    output_tokens: output,
  } = x;
  if (
    ![input, cached, output].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    cached > input
  )
    return;
  return { input, cached, output };
}
export function decode(
  line: string,
  s: State,
  salt: string,
): AgentEvent | undefined {
  if (!line.trim()) return;
  try {
    const d = JSON.parse(line),
      p = d.payload;
    if (!p || typeof p !== "object") throw Error();
    const hash = (x: string) => mask(x, salt);
    if (d.type === "session_meta") {
      if (typeof p.id === "string") s.sid = hash(p.id);
      s.project = hash(String(p.cwd || "unknown")).slice(0, 6);
      s.fork = !!p.forked_from_id;
      return;
    }
    if (
      d.type === "turn_context" ||
      (d.type === "event_msg" && p.type === "thread_settings_applied")
    ) {
      const m = p.model ?? p.thread_settings?.model;
      if (m) s.model = name(m);
      return;
    }
    const ts = Date.parse(d.timestamp);
    if (!Number.isFinite(ts)) throw Error();
    const e: AgentEvent = {
      ts,
      sid: s.sid,
      kind: "request",
      key: "",
      name: s.model,
      input: 0,
      cached: 0,
      output: 0,
      size: 0,
      link: "",
      fingerprint: "",
      legacy: 0,
    };
    if (d.type === "token_usage_record") {
      const u = usage(p.usage);
      if (!u || !p.response_id) throw Error();
      if (p.thread_id && hash(p.thread_id) !== s.sid) return;
      s.modern = true;
      return {
        ...e,
        ...u,
        name: name(p.model ?? s.model),
        key: hash("req:" + p.response_id),
      };
    }
    if (
      d.type === "event_msg" &&
      p.type === "token_count" &&
      !s.modern &&
      !s.fork &&
      p.info
    ) {
      const t = usage(p.info.total_token_usage),
        prev = s.prev;
      if (!t) throw Error();
      s.prev = t;
      let diff = usage(p.info.last_token_usage) ?? t;
      if (prev && t.input >= prev.input && t.output >= prev.output) {
        diff = {
          input: t.input - prev.input,
          cached: t.cached - prev.cached,
          output: t.output - prev.output,
        };
        if (diff.input + diff.output === 0) return;
        if (diff.cached < 0 || diff.cached > diff.input) throw Error();
      }
      return {
        ...e,
        ...diff,
        legacy: 1,
        key: hash(s.sid + ":snapshot:" + ts + ":" + JSON.stringify(t)),
      };
    }
    if (d.type === "compacted")
      return { ...e, kind: "compact", key: hash(s.sid + ":compact:" + ts) };
    if (
      d.type !== "response_item" ||
      !/^(function|custom_tool)_call(_output)?$/.test(p.type)
    )
      return;
    if (!p.call_id) {
      if (p.type.endsWith("_output")) {
        s.unpaired = (s.unpaired ?? 0) + 1;
        return;
      }
      throw Error();
    }
    e.link = hash("call:" + p.call_id);
    if (p.type.endsWith("_output"))
      return {
        ...e,
        key: "r" + e.link,
        kind: "result",
        name: "",
        size: Buffer.byteLength(
          typeof p.output === "string"
            ? p.output
            : JSON.stringify(p.output ?? ""),
        ),
      };
    const tool = name(p.name);
    const arg = p.arguments ?? p.input;
    return {
      ...e,
      key: "t" + e.link,
      kind: "tool",
      name: tool,
      fingerprint: arg ? hash(s.sid + tool + JSON.stringify(arg)) : "",
    };
  } catch {
    s.errors++;
    return;
  }
}
