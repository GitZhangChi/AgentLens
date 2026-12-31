import { ArrowRight, ChevronDown } from "lucide-react";
import type { Item, Point } from "../../packages/core";
import { Chart, fmt, pct } from "./charts";

// Keep the plot, peak shortcut and session ranking on the same measure.
type Measure = {
  key: string;
  label: string;
  option?: string;
  value: (row: Point | Item) => number;
  format?: (n: number) => string;
};
export const metrics: Measure[] = [
  {
    key: "total",
    label: "Token 总量",
    option: "全部 Token",
    value: (x) => x.total,
  },
  { key: "uncached", label: "未缓存输入", value: (x) => x.input - x.cached },
  { key: "output", label: "输出 Token", value: (x) => x.output },
  { key: "count", label: "请求次数", value: (x) => x.count },
  {
    key: "hit",
    label: "缓存命中率",
    option: "缓存命中率 (%)",
    value: (x) => (x.input ? (100 * x.cached) / x.input : 0),
    format: (n) => pct(n / 100),
  },
  { key: "reasoning", label: "推理输出", value: (x) => x.reasoning },
];

export function Trend({
  points,
  metric,
  onMetric,
  onOpen,
}: {
  points: Point[];
  metric: number;
  onMetric: (metric: number) => void;
  onOpen: (bucket: string) => void;
}) {
  const measure = metrics[metric];
  const values = points.map(measure.value);
  const peak = values.indexOf(Math.max(...values));
  const hourly = points[0].bucket.includes("T");
  const format = measure.format ?? fmt;
  return (
    <section className="card pad trend">
      <div className="row">
        <h2>Token 用量趋势</h2>
        <label className="select">
          <select
            aria-label="趋势口径"
            value={metric}
            onChange={(e) => onMetric(+e.target.value)}
          >
            {metrics.map(({ label, option }, i) => (
              <option value={i} key={label}>
                {option ?? label}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      <Chart
        values={values}
        labels={points.map((p) => p.label)}
        onSelect={(i) => onOpen(points[i].bucket)}
      />
      <div className="row trend-actions wrap-controls">
        <label className="select">
          <select
            aria-label="按时段查看会话"
            value=""
            onChange={(e) => onOpen(e.target.value)}
          >
            <option value="" disabled>
              {hourly ? "按小时" : "按日期"}查看会话
            </option>
            {points.map((point, i) => (
              <option key={point.bucket} value={point.bucket}>
                {point.label} ·{" "}
                {measure.key === "hit" && !point.input
                  ? "—"
                  : format(values[i])}
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
        {values[peak] > 0 && (
          <button className="link" onClick={() => onOpen(points[peak].bucket)}>
            峰值 {points[peak].label} · {format(values[peak])} <ArrowRight />
          </button>
        )}
      </div>
    </section>
  );
}
