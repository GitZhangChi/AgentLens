import { useEffect, useEffectEvent, useRef } from "react";
import * as ec from "echarts/core";
import { LineChart, PieChart } from "echarts/charts";
import { TooltipComponent, GridComponent } from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
ec.use([LineChart, PieChart, GridComponent, TooltipComponent, SVGRenderer]);
export const colors = ["#7356f8", "#4295fa", "#17bda1", "#ffac47", "#e580b6"];
export const fmt = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 2,
}).format;
export const pct = (n: number) =>
  n > 0 && n < 0.001 ? "<0.1%" : (n * 100).toFixed(1) + "%";
export const bytes = (n: number) =>
  n >= 1048576
    ? (n / 1048576).toFixed(1) + " MiB"
    : n >= 1024
      ? (n / 1024).toFixed(1) + " KiB"
      : n + " B";
export const dur = (ms: number) =>
  ms >= 60000
    ? (ms / 60000).toFixed(1) + " m"
    : ms >= 1000
      ? (ms / 1000).toFixed(2) + " s"
      : ms + " ms";
export function Chart({
  values,
  compareValues,
  names,
  labels = [],
  mini = false,
  color = colors[0],
  pie = false,
  onSelect,
}: {
  values: number[];
  compareValues?: number[];
  names?: [string, string];
  labels?: string[];
  mini?: boolean;
  color?: string;
  pie?: boolean;
  onSelect?: (index: number) => void;
}) {
  const div = useRef<HTMLDivElement>(null);
  const selectPoint = useEffectEvent((i: number) => onSelect?.(i));
  const interactive = !!onSelect;
  const theme = document.documentElement.dataset.theme;
  useEffect(() => {
    const el = div.current!,
      chart = ec.init(el, undefined, { renderer: "svg" });
    const css = getComputedStyle(el);
    const edge = css.getPropertyValue("--edge"),
      bg = css.getPropertyValue("--panel"),
      ink = css.getPropertyValue("--sub");
    const tick = {
      color: ink,
      fontFamily: "Inter",
      fontSize: 11,
      hideOverlap: true,
    };
    const tooltip = {
      renderMode: "richText" as const,
      trigger: (pie ? "item" : "axis") as "item" | "axis",
      backgroundColor: bg,
      textStyle: { color: ink },
      borderColor: edge,
      confine: true,
      valueFormatter: (n: unknown) =>
        typeof n === "number" ? n.toLocaleString("en") : String(n ?? ""),
    };
    const hasCompare = !!(compareValues && compareValues.length);
    const maxLen = hasCompare
      ? Math.max(values.length, compareValues!.length)
      : values.length;
    const xData = labels.length
      ? labels
      : Array.from({ length: maxLen }, (_, i) => i + 1);
    const lineSeries = [
      {
        name: names?.[0] || "当前",
        type: "line",
        smooth: 0.27,
        smoothMonotone: "x",
        symbol: "circle",
        showSymbol: !mini && maxLen < 12,
        symbolSize: 8,
        data: values,
        sampling: "lttb",
        lineStyle: { width: mini ? 1.8 : 3, color },
        itemStyle: { color, borderColor: bg, borderWidth: 2 },
        areaStyle: {
          color: new ec.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: color + "54" },
            { offset: 1, color: color + "02" },
          ]),
        },
      },
      ...(hasCompare
        ? [
            {
              name: names?.[1] || "对比",
              type: "line",
              smooth: 0.27,
              smoothMonotone: "x",
              symbol: "circle",
              showSymbol: maxLen < 12,
              symbolSize: 7,
              data: compareValues,
              sampling: "lttb",
              lineStyle: {
                width: 2.5,
                color: colors[2],
                type: "dashed" as const,
              },
              itemStyle: { color: colors[2], borderColor: bg, borderWidth: 2 },
              areaStyle: {
                color: new ec.graphic.LinearGradient(0, 0, 0, 1, [
                  { offset: 0, color: colors[2] + "24" },
                  { offset: 1, color: colors[2] + "02" },
                ]),
              },
            },
          ]
        : []),
    ];
    chart.setOption({
      animation: false,
      tooltip: mini ? undefined : tooltip,
      ...(pie
        ? {
            color: colors,
            series: [
              {
                type: "pie",
                radius: ["70%", "92%"],
                label: { show: false },
                itemStyle: { borderColor: bg, borderWidth: 3, borderRadius: 4 },
                data: values.map((value, i) => ({ value, name: labels[i] })),
              },
            ],
          }
        : {
            grid: mini
              ? { left: 2, right: 2, top: 4, bottom: 0 }
              : { left: 52, top: 18, right: 20, bottom: 30 },
            xAxis: {
              type: "category",
              show: !mini,
              data: xData,
              boundaryGap: false,
              axisLabel: { ...tick, margin: 14 },
              axisLine: { show: false },
              axisTick: { show: false },
            },
            yAxis: {
              type: "value",
              show: !mini,
              scale: mini,
              splitNumber: 4,
              axisLabel: { ...tick, formatter: fmt },
              splitLine: { lineStyle: { color: edge, type: "dashed" } },
            },
            series: lineSeries,
          }),
    });
    if (interactive) {
      // Use the entire column so dense charts work even when symbols are hidden.
      chart.getZr().on("click", ({ offsetX }) => {
        // Extend through the axis labels, leaving the y-axis scale alone.
        if (offsetX < chart.convertToPixel({ xAxisIndex: 0 }, 0) - 12) return;
        const i = chart.convertFromPixel({ xAxisIndex: 0 }, offsetX);
        if (Number.isInteger(i) && i >= 0 && i < values.length) selectPoint(i);
      });
    }
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [
    JSON.stringify(values),
    JSON.stringify(compareValues),
    JSON.stringify(names),
    JSON.stringify(labels),
    color,
    mini,
    pie,
    interactive,
    theme,
  ]);
  return (
    <div
      aria-hidden="true"
      className={
        mini
          ? "spark"
          : pie
            ? "pie"
            : interactive
              ? "chart interactive"
              : "chart"
      }
      ref={div}
    />
  );
}
export function Split({
  data,
  label,
}: {
  data: Record<string, number>;
  label: string;
}) {
  const list = Object.entries(data).sort((a, b) => b[1] - a[1]),
    total = list.reduce((a, b) => a + b[1], 0);
  if (!total) return <p className="empty">暂无分布数据</p>;
  const groups =
    list.length <= 5
      ? list
      : [
          ...list.slice(0, 4),
          ["其他", list.slice(4).reduce((a, b) => a + b[1], 0)] as [
            string,
            number,
          ],
        ];
  return (
    <div className="split">
      <div className="pie-wrap">
        <Chart
          pie
          labels={groups.map((a) => a[0])}
          values={groups.map((a) => a[1])}
        />
        <div>
          <b>{list.length}</b>
          <small>{label}</small>
        </div>
      </div>
      <div className="keys">
        {groups.map(([n, v], i) => (
          <div key={n} title={v.toLocaleString("en")}>
            <i style={{ background: colors[i] }} />
            {n}
            <strong>{pct(v / total)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
