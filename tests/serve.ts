import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { demo } from "./fixture.ts";
const root = mkdtempSync(join(tmpdir(), "lens-demo-"));
demo().forEach((data, i) =>
  writeFileSync(join(root, "rollout-demo-" + i + ".jsonl"), data),
);
process.env.AGENTLENS_HOME = join(root + "-index");
process.env.AGENTLENS_SOURCE = root;
process.env.AGENTLENS_DEMO = "1";
process.env.AGENTLENS_PORT = "4329";
await import("../apps/server/index.ts");
