import { fingerprintArg, mask, safeName } from "./codex.ts";
import type { AgentEvent, State } from "./core.ts";

function contentBytes(content: unknown): number {
  if (typeof content === "string") return Buffer.byteLength(content);
  if (Array.isArray(content)) {
    let sum = 0;
    for (const part of content) {
      if (typeof part === "string") sum += Buffer.byteLength(part);
      else if (
        part &&
        typeof part === "object" &&
        typeof (part as any).text === "string"
      )
        sum += Buffer.byteLength((part as any).text);
      else sum += Buffer.byteLength(JSON.stringify(part ?? ""));
    }
    return sum;
  }
  return Buffer.byteLength(JSON.stringify(content ?? ""));
}

export function decodeClaude(
  line: string,
  s: State,
  salt: string,
): AgentEvent[] {
  if (!line.trim()) return [];
  try {
    const d = JSON.parse(line);
    if (!d || typeof d !== "object") throw Error();
    const hash = (x: string) => mask(x, salt);
    if (typeof d.sessionId === "string" && d.sessionId) {
      s.sid = hash("claude:" + d.sessionId);
      s.recognized = true;
    }
    if (typeof d.cwd === "string" && d.cwd) s.project = hash(d.cwd).slice(0, 6);

    if (
      d.type === "summary" ||
      d.type === "file-history-snapshot" ||
      d.type === "queue-operation" ||
      d.type === "progress"
    ) {
      if (
        (d.type === "summary" && typeof d.summary === "string") ||
        typeof d.messageId === "string"
      )
        s.recognized = true;
      return [];
    }

    if (d.type === "system") {
      if (d.subtype !== "compact_boundary") return [];
      const ts = Date.parse(d.timestamp);
      if (!Number.isFinite(ts)) throw Error();
      s.recognized = true;
      return [
        {
          ts,
          sid: s.sid,
          kind: "compact",
          key: hash(s.sid + ":compact:" + (d.uuid ?? ts)),
          name: s.model,
          input: 0,
          cached: 0,
          output: 0,
          reasoning: 0,
          size: 0,
          link: "",
          fingerprint: "",
          legacy: 0,
        },
      ];
    }

    if (d.type !== "assistant" && d.type !== "user") return [];
    const m = d.message;
    if (!m || typeof m !== "object") return [];
    const ts = Date.parse(d.timestamp);
    if (!Number.isFinite(ts)) throw Error();
    s.recognized = true;

    const base: AgentEvent = {
      ts,
      sid: s.sid,
      kind: "request",
      key: "",
      name: s.model,
      input: 0,
      cached: 0,
      output: 0,
      reasoning: 0,
      size: 0,
      link: "",
      fingerprint: "",
      legacy: 0,
    };
    const out: AgentEvent[] = [];

    if (d.type === "assistant") {
      if (typeof m.model === "string" && m.model !== "<synthetic>")
        s.model = safeName(m.model);
      if (m.usage && typeof m.usage === "object") {
        const rawIn = m.usage.input_tokens ?? 0;
        const cacheWrite = m.usage.cache_creation_input_tokens ?? 0;
        const cacheRead = m.usage.cache_read_input_tokens ?? 0;
        const output = m.usage.output_tokens ?? 0;
        if (
          ![rawIn, cacheWrite, cacheRead, output].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          )
        )
          throw Error();
        const input = rawIn + cacheWrite + cacheRead;
        if (input + output > 0) {
          const reqId =
            (typeof m.id === "string" && m.id) ||
            (typeof d.requestId === "string" && d.requestId) ||
            (typeof d.uuid === "string" && d.uuid);
          if (!reqId) throw Error();
          s.modern = true;
          out.push({
            ...base,
            name:
              typeof m.model === "string" && m.model !== "<synthetic>"
                ? safeName(m.model)
                : s.model,
            input,
            cached: cacheRead,
            output,
            key: hash("claude:req:" + reqId),
          });
        }
      }
      if (Array.isArray(m.content)) {
        for (const block of m.content) {
          if (!block || typeof block !== "object" || block.type !== "tool_use")
            continue;
          // Keep the request usage from this line; only drop the malformed block.
          if (!block.id || typeof block.id !== "string") {
            s.errors++;
            continue;
          }
          const link = hash("claude:call:" + block.id);
          const tool = safeName(block.name);
          out.push({
            ...base,
            kind: "tool",
            key: "t" + link,
            name: tool,
            link,
            fingerprint: fingerprintArg(s.sid, tool, block.input, salt),
          });
        }
      }
      return out;
    }

    // A compaction writes a system compact_boundary followed by an isCompactSummary user
    // message. Count only the boundary so one compaction is not recorded twice.
    if (Array.isArray(m.content)) {
      for (const block of m.content) {
        if (!block || typeof block !== "object" || block.type !== "tool_result")
          continue;
        if (!block.tool_use_id || typeof block.tool_use_id !== "string") {
          s.unpaired = (s.unpaired ?? 0) + 1;
          continue;
        }
        const link = hash("claude:call:" + block.tool_use_id);
        out.push({
          ...base,
          kind: "result",
          key: "r" + link,
          name: "",
          link,
          size: contentBytes(block.content),
        });
      }
    }
    return out;
  } catch {
    s.errors++;
    return [];
  }
}
