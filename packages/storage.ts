import { DatabaseSync } from "node:sqlite";
import { createReadStream } from "node:fs";
import { stat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createZstdDecompress } from "node:zlib";
import { randomBytes } from "node:crypto";
import { decode, initial, mask } from "./codex.ts";
import type { State, AgentEvent, Source } from "./core.ts";

async function* files(path: string): AsyncGenerator<string> {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const file = join(path, entry.name);
    if (entry.isDirectory()) yield* files(file);
    else if (entry.isFile() && /^rollout-.*\.jsonl(\.zst)?$/.test(entry.name))
      yield file;
  }
}
export class Store {
  db: DatabaseSync;
  salt: string;
  source: Source = { files: 0, unpaired: 0, skipped: 0, errors: 0, updated: 0 };
  constructor(path: string) {
    const db = (this.db = new DatabaseSync(path));
    db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS config(salt TEXT);
 CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,bytes INTEGER,modified REAL,offset INTEGER,state TEXT,project TEXT,modern INTEGER);
 CREATE TABLE IF NOT EXISTS events(file TEXT,key TEXT,sid TEXT,ts INTEGER,kind TEXT,name TEXT,input INTEGER,cached INTEGER,output INTEGER,size INTEGER,link TEXT,fingerprint TEXT,legacy INTEGER,PRIMARY KEY(file,key));
 CREATE INDEX IF NOT EXISTS timeline ON events(ts);`);
    if (!db.prepare("SELECT * FROM config").get())
      db.prepare("INSERT INTO config VALUES(?)").run(
        randomBytes(32).toString("hex"),
      );
    this.salt = String(db.prepare("SELECT salt FROM config").get()!.salt);
  }
  async scan(dir: string) {
    const db = this.db;
    const keep = new Set<string>();
    const summary = {
      files: 0,
      unpaired: 0,
      errors: 0,
      skipped: 0,
      updated: Date.now(),
    };
    const insert = db.prepare(
      "INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    );
    try {
      for await (const file of files(dir)) {
        const id = mask(file, this.salt);
        keep.add(id);
        try {
          const { size, mtimeMs } = await stat(file);
          const old = db.prepare("SELECT * FROM files WHERE id=?").get(id);
          if (old?.bytes === size && old.modified === mtimeMs) {
            summary.unpaired += JSON.parse(String(old.state)).unpaired ?? 0;
            summary.errors += JSON.parse(String(old.state)).errors;
            summary.files++;
            continue;
          }
          const zipped = file.endsWith(".zst");
          const append = old && !zipped && size > Number(old.bytes);
          let offset = append ? Number(old.offset) : 0;
          const s: State = append ? JSON.parse(String(old.state)) : initial(id);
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
                  const e = decode(line, s, this.salt);
                  if (e)
                    insert.run(
                      id,
                      e.key,
                      e.sid,
                      e.ts,
                      e.kind,
                      e.name,
                      e.input,
                      e.cached,
                      e.output,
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
          db.prepare("INSERT OR REPLACE INTO files VALUES(?,?,?,?,?,?,?)").run(
            id,
            size,
            mtimeMs,
            offset,
            JSON.stringify(s),
            s.project,
            +s.modern,
          );
          db.exec("COMMIT");
          summary.unpaired += s.unpaired ?? 0;
          summary.errors += s.errors;
          summary.files++;
        } catch {
          if (db.isTransaction) db.exec("ROLLBACK");
          summary.skipped++;
        }
      }
      for (const row of db.prepare("SELECT id FROM files").all())
        if (!keep.has(String(row.id))) {
          db.prepare("DELETE FROM events WHERE file=?").run(row.id);
          db.prepare("DELETE FROM files WHERE id=?").run(row.id);
        }
    } catch {
      summary.skipped++;
    }
    this.source = summary;
  }
  *events(start: number, end: number) {
    const q = this.db.prepare(
      "SELECT e.*,f.project FROM events e JOIN files f ON e.file=f.id WHERE ts>=? AND ts<? AND (legacy=0 OR modern=0) ORDER BY ts,e.rowid",
    );
    const seen = new Set();
    for (const row of q.iterate(start, end)) {
      if (seen.has(row.key)) continue;
      seen.add(row.key);
      yield row as unknown as AgentEvent & { project: string };
    }
  }
}
