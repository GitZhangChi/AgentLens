# Changelog

## Unreleased

- Open the sessions behind a day or hour from either trend chart. Rank by the selected measure and keep the period when comparing traces.
- Preserve same-millisecond request order and merge split usage across files before assigning events to a time period.

## 0.2.0

- Multi-agent indexing for Codex rollout logs and Claude Code project JSONL streams with unified pseudonymous project hashes and automatic SQLite v2 schema migration.
- Side-by-side two-session comparison with overlaid input growth curves and metric deltas.
- Canonical key-sorted JSON tool argument fingerprinting, paired tool latency tracking (`ms` / `maxMs`), reasoning output token subset accounting, single-step context spike (≥16K) and mid-session cache drop diagnostics.
- Session and tool multi-criteria sorting, separate trace event filters, simulated cache savings, rate presets, pseudonymous JSON snapshot export and headless `npm run report` CLI (`--days`, `--json`).

## 0.1.0

- Local Codex JSONL and Zstandard indexing with SQLite checkpoints.
- Token and cache breakdown, anonymous session drill-down and tool diagnostics.
- Responsive Chinese interface, local rates, dark mode and synthetic tests.
