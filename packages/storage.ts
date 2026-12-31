import { DatabaseSync } from "node:sqlite";
import { createReadStream } from "node:fs";
import { stat, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { createZstdDecompress } from "node:zlib";
import { randomBytes } from "node:crypto";
import { decode, initial, mask } from "./codex.ts";
import { decodeClaude } from "./claude.ts";
import type { AgentKind, State, AgentEvent, Source } from "./core.ts";

async function* files(
  path: string,
  onSkip: () => void,
): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch {
    onSkip();
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const file = join(path, entry.name);
    if (entry.isDirectory()) yield* files(file, onSkip);
    else if (entry.isFile() && /\.jsonl(\.zst)?$/.test(entry.name)) yield file;
  }
}

export class Store {
  db: DatabaseSync;
  salt: string;
  source: Source = {
    files: 0,
    unpaired: 0,
    skipped: 0,
    errors: 0,
    updated: 0,
    agents: { codex: 0, claude: 0 },
  };
  constructor(path: string) {
    const db = (this.db = new DatabaseSync(path));
    // The server and `npm run report` may scan the same index concurrently.
    db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
    const ver = Number(
      (db.prepare("PRAGMA user_version").get() as { user_version?: number })
        ?.user_version ?? 0,
    );
    if (ver < 3) {
      db.exec(`DROP TABLE IF EXISTS events;
        DROP TABLE IF EXISTS files;
        PRAGMA user_version=3;`);
    }
    db.exec(`CREATE TABLE IF NOT EXISTS config(salt TEXT);
      CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,bytes INTEGER,modified REAL,offset INTEGER,state TEXT,project TEXT,modern INTEGER,agent TEXT);
      CREATE TABLE IF NOT EXISTS events(file TEXT,key TEXT,sid TEXT,ts INTEGER,kind TEXT,name TEXT,input INTEGER,cached INTEGER,output INTEGER,reasoning INTEGER,size INTEGER,link TEXT,fingerprint TEXT,legacy INTEGER,PRIMARY KEY(file,key));
      CREATE INDEX IF NOT EXISTS timeline ON events(ts);`);
    if (!db.prepare("SELECT * FROM config").get())
      db.prepare("INSERT INTO config VALUES(?)").run(
        randomBytes(32).toString("hex"),
      );
    this.salt = String(db.prepare("SELECT salt FROM config").get()!.salt);
  }
  async scan(input: string | string[]) {
    const dirs = Array.isArray(input) ? input : [input];
    const db = this.db;
    const keep = new Set<string>();
    const summary: Source = {
      files: 0,
      unpaired: 0,
      errors: 0,
      skipped: 0,
      updated: Date.now(),
      agents: { codex: 0, claude: 0 },
    };
    const upsert = db.prepare(
      `INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(file,key) DO UPDATE SET
         ts=MIN(events.ts,excluded.ts),
         name=CASE WHEN excluded.name!='unknown' AND excluded.name!='' THEN excluded.name ELSE events.name END,
         input=MAX(events.input,excluded.input),
         cached=MAX(events.cached,excluded.cached),
         output=MAX(events.output,excluded.output),
         reasoning=MAX(events.reasoning,excluded.reasoning),
         size=MAX(events.size,excluded.size)`,
    );
    for (const dir of dirs) {
      for await (const file of files(dir, () => summary.skipped++)) {
        const id = mask(file, this.salt);
        if (keep.has(id)) continue;
        keep.add(id);
        const agent: AgentKind = /^rollout-/.test(basename(file))
          ? "codex"
          : "claude";
        try {
          const { size, mtimeMs } = await stat(file);
          const old = db.prepare("SELECT * FROM files WHERE id=?").get(id);
          if (old?.bytes === size && old.modified === mtimeMs) {
            const st = JSON.parse(String(old.state)) as State;
            if (st.recognized !== false) {
              summary.unpaired += st.unpaired ?? 0;
              summary.errors += st.errors;
              summary.files++;
              summary.agents[st.agent || agent]++;
            }
            continue;
          }
          const zipped = file.endsWith(".zst");
          const append = old && !zipped && size > Number(old.bytes);
          let offset = append ? Number(old.offset) : 0;
          const s: State = append
            ? (JSON.parse(String(old.state)) as State)
            : initial(id, agent);
          const parse = s.agent === "claude" ? decodeClaude : decode;
          db.exec("BEGIN");
          if (!append) db.prepare("DELETE FROM events WHERE file=?").run(id);
          if (size > 0) {
            const stream = createReadStream(file, {
              start: offset,
              end: size - 1,
            });
            const src = zipped ? stream.pipe(createZstdDecompress()) : stream;
            if (zipped) stream.on("error", (err) => src.destroy(err));
            // Commit offsets only at complete UTF-8 line boundaries. Bound a single line to 64 MiB.
            let chunks: Buffer[] = [],
              length = 0;
            for await (const chunk of src) {
              let start = 0;
              while (start < chunk.length) {
                const n = chunk.indexOf(10, start);
                const part = chunk.subarray(start, n < 0 ? chunk.length : n);
                length += part.length;
                if (length <= 67108864) chunks.push(part);
                if (n < 0) break;
                if (length > 67108864) s.errors++;
                else {
                  const line =
                    chunks.length === 1
                      ? part.toString("utf8")
                      : Buffer.concat(chunks).toString("utf8");
                  for (const e of parse(line, s, this.salt))
                    upsert.run(
                      id,
                      e.key,
                      e.sid,
                      e.ts,
                      e.kind,
                      e.name,
                      e.input,
                      e.cached,
                      e.output,
                      e.reasoning,
                      e.size,
                      e.link,
                      e.fingerprint,
                      e.legacy,
                    );
                }
                offset += length + 1;
                chunks = [];
                length = 0;
                start = n + 1;
              }
            }
            if (zipped && length) s.errors++;
          }
          db.prepare(
            "INSERT OR REPLACE INTO files VALUES(?,?,?,?,?,?,?,?)",
          ).run(
            id,
            size,
            mtimeMs,
            offset,
            JSON.stringify(s),
            s.project,
            +s.modern,
            s.agent,
          );
          db.exec("COMMIT");
          if (s.recognized !== false) {
            summary.unpaired += s.unpaired ?? 0;
            summary.errors += s.errors;
            summary.files++;
            summary.agents[s.agent]++;
          }
        } catch {
          if (db.isTransaction) db.exec("ROLLBACK");
          summary.skipped++;
        }
      }
    }
    for (const row of db.prepare("SELECT id FROM files").all())
      if (!keep.has(String(row.id))) {
        db.prepare("DELETE FROM events WHERE file=?").run(row.id);
        db.prepare("DELETE FROM files WHERE id=?").run(row.id);
      }
    this.source = summary;
  }
  *events(start: number, end: number, focus?: { start: number; end: number }) {
    // Restrict window functions to duplicate keys. Keep the earliest copy's
    // position and metadata, moving results after calls at the same timestamp.
    const q = this.db.prepare(
      `WITH eligible AS NOT MATERIALIZED (
         SELECT e.*, e.rowid AS seq, f.project, f.agent
         FROM events e JOIN files f ON e.file=f.id
         WHERE ts >= $start AND ts < $end AND (legacy=0 OR modern=0)
       ), copies AS (
         SELECT seq, ROW_NUMBER() OVER (PARTITION BY key ORDER BY ts, seq) AS position,
                MAX(input) OVER by_key AS input, MAX(cached) OVER by_key AS cached,
                MAX(output) OVER by_key AS output, MAX(reasoning) OVER by_key AS reasoning,
                MAX(size) OVER by_key AS size
         FROM eligible WHERE key IN (
           SELECT key FROM events WHERE ts >= $start AND ts < $end
           GROUP BY key HAVING COUNT(*) > 1
         )
         WINDOW by_key AS (PARTITION BY key)
       )
       SELECT e.file, e.key, e.sid, e.ts, e.kind, e.name,
              COALESCE(c.input, e.input) AS input, COALESCE(c.cached, e.cached) AS cached,
              COALESCE(c.output, e.output) AS output, COALESCE(c.reasoning, e.reasoning) AS reasoning,
              COALESCE(c.size, e.size) AS size, e.link, e.fingerprint, e.legacy, e.project, e.agent
       FROM eligible e LEFT JOIN copies c ON e.seq=c.seq
       WHERE e.ts >= $from AND e.ts < $until AND (c.position IS NULL OR c.position=1)
       ORDER BY e.ts, e.kind='result', e.seq`,
    );
    for (const row of q.iterate({
      start,
      end,
      from: focus?.start ?? start,
      until: focus?.end ?? end,
    })) {
      yield row as unknown as AgentEvent & {
        project: string;
        agent: AgentKind;
      };
    }
  }
}
