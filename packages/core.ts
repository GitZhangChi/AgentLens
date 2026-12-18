export type AgentEvent = {
  key: string;
  sid: string;
  ts: number;
  kind: "request" | "tool" | "result" | "compact";
  name: string;
  input: number;
  cached: number;
  output: number;
  size: number;
  link: string;
  fingerprint: string;
  legacy: number;
};
export type Usage = { input: number; cached: number; output: number };
export type State = {
  sid: string;
  project: string;
  model: string;
  modern: boolean;
  fork: boolean;
  prev?: Usage;
  unpaired?: number;
  errors: number;
};
export type Source = {
  demo?: boolean;
  files: number;
  skipped: number;
  unpaired: number;
  errors: number;
  updated: number;
};
export type Item = {
  id: string;
  project: string;
  ts: number;
  model: string;
  input: number;
  cached: number;
  output: number;
  total: number;
  count: number;
  tools: number;
  repeat: number;
  large: number;
  peak: number;
  compact: number;
  legacy: number;
};
export type Point = {
  label: string;
  input: number;
  cached: number;
  output: number;
  total: number;
  count: number;
};
export type Tool = {
  name: string;
  calls: number;
  repeat: number;
  bytes: number;
  large: number;
};
export type Trace = {
  ts: number;
  kind: string;
  name: string;
  input: number;
  cached: number;
  output: number;
  bytes: number | null;
  ms: number | null;
  repeat: boolean;
};
export type Report = {
  source: Source;
  points: Point[];
  sessions: Item[];
  tools: Tool[];
  models: Record<string, Usage>;
  projects: Record<string, number>;
  trace: Trace[];
  selection?: string;
};
