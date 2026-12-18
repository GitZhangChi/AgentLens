# Architecture

The Node 24 process serves a same-origin React app on loopback. Vite builds the app with Tailwind, TanStack Query and selectively imported ECharts modules. All fonts and charts are local.

1. The scanner visits regular rollout files without following child symlinks. Plain JSONL uses byte offsets at complete lines. Modified Zstandard streams are replayed. A line may occupy up to 64 MiB. Incomplete trailing lines wait for a newline.
2. The Codex adapter converts recognized records to AgentEvent. An installation-specific HMAC masks identifiers and exact tool arguments. SQLite stores normalized observations and cursors in one transaction per file. Errors roll back the file. Changes in size or modification time trigger a refresh. The append path assumes existing bytes have not been overwritten.
3. Analytics deduplicates response and tool keys within the time window, pairs calls with results and groups by local date. Each report uses the observed timestamps. The last model labels the session. The model distribution uses each request's own model.
4. The API exposes only aggregates and one pseudonymous trace at a time. Hash routes and client-side preferences never require a remote service. No auth files, raw messages, tool arguments or output bodies are retained in the index.

Known constraints include polling latency, missing usage in unsupported log formats, no pairing across the selected window, and memory proportional to the number of unique observations in the requested range. This single-user tool assumes a trusted local machine.
