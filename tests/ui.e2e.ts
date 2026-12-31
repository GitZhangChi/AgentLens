import { test, expect } from "@playwright/test";
import type { Report } from "../packages/core";

test("open a trend column, rank that day and keep it through comparison", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const full: Report = await (await request.get("/api/report")).json();
  const selected = full.points[3];
  const url = "/api/report?days=7&bucket=" + selected.bucket;
  const day: Report = await (await request.get(url)).json();
  expect(day.points).toEqual([selected]);
  expect(day.sessions.reduce((n, s) => n + s.total, 0)).toBe(selected.total);
  expect(day.sessions[0].total).toBeLessThan(full.sessions[0].total);
  expect((await (await request.get("/api/report")).json()).points).toEqual(
    full.points,
  );
  expect((await request.get(url + "T08")).status()).toBe(400);
  expect((await request.get("/api/report?bucket=invalid")).status()).toBe(400);
  await page.goto("/");
  await page.getByLabel("趋势口径").selectOption({ label: "输出 Token" });
  const chart = page.locator(".trend .chart");
  await expect(chart.locator("svg")).toBeVisible();
  // Click the middle column away from its symbol.
  await chart.click();
  const scope = page.getByRole("region", { name: "选中时段" });
  await expect(scope).toContainText(selected.bucket);
  await expect(scope).toContainText(
    "输出 Token " + selected.output.toLocaleString("en"),
  );
  await expect(page.getByLabel("会话排序")).toHaveValue("output");
  await expect(page.locator("th[aria-sort=descending]")).toContainText(
    "输出 Token",
  );
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(day.sessions.length);
  expect(
    await rows
      .locator("td:nth-child(2)")
      .evaluateAll((cells) => cells.map((cell) => cell.getAttribute("title"))),
  ).toEqual(
    day.sessions
      .map((s) => s.output)
      .sort((a, b) => b - a)
      .map((n) => n.toLocaleString("en")),
  );
  await page.locator(".cell").first().click();
  await page.getByLabel("对比会话").selectOption({ index: 1 });
  await expect(page.getByText("会话对比")).toBeVisible();
  await page.getByRole("button", { name: "互换视角" }).click();
  await expect(scope).toContainText(selected.bucket);
  await page.reload();
  await expect(page.getByText("会话对比")).toBeVisible();
  await expect(scope).toContainText(selected.bucket);
  await page.getByRole("button", { name: "返回会话" }).click();
  await expect(page.getByLabel("会话排序")).toHaveValue("output");
  await page.getByRole("link", { name: "清除时段" }).click();
  await expect(scope).toHaveCount(0);
  await expect(rows.first().locator("td:nth-child(2)")).toHaveAttribute(
    "title",
    full.sessions[0].total.toLocaleString("en"),
  );
  expect(errors).toEqual([]);
});

test("history restores the trend ranking and keeps shares relative to the whole period", async ({
  page,
}) => {
  await page.goto("/");
  const metric = page.getByLabel("趋势口径");
  const picker = page.getByLabel("按时段查看会话");
  const sort = page.getByLabel("会话排序");
  await metric.selectOption({ label: "未缓存输入" });
  await picker.selectOption({ index: 3 });
  await expect(sort).toHaveValue("uncached");
  const shares = page.locator(".share");
  await expect(shares).toHaveCount(6);
  const percentages = (await shares.allTextContents()).map(parseFloat);
  expect(
    Math.abs(percentages.reduce((sum, n) => sum + n, 0) - 100),
  ).toBeLessThan(0.31);
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect(shares).toHaveCount(1);
  expect(parseFloat(await shares.innerText())).toBeLessThan(100);
  await page.getByRole("link", { name: "返回趋势" }).click();
  await metric.selectOption({ label: "缓存命中率 (%)" });
  await picker.selectOption({ index: 5 });
  await expect(sort).toHaveValue("hit");
  await expect(shares).toHaveCount(0);
  await sort.selectOption("tools");
  await page.getByRole("button", { name: "Codex", exact: true }).click();
  await page.goBack();
  await expect(picker).toBeVisible();
  await page.goBack();
  await expect(sort).toHaveValue("uncached");
  await expect(shares).toHaveCount(6);
});

test("peak shortcut, hourly picker, empty buckets and stale links on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#tokens");
  await page.getByRole("button", { name: "今天" }).click();
  const picker = page.getByLabel("按时段查看会话");
  await expect(picker.locator("option")).toHaveCount(25);
  const peak = page.getByRole("button", { name: /峰值/ });
  await peak.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".scope")).toContainText("00:00 – 00:59");
  await expect(page.locator(".cell")).toHaveCount(6);
  await expect(page.locator(".list tbody td").nth(1)).toBeInViewport({
    ratio: 1,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole("link", { name: "返回趋势" }).click();
  await expect(page.getByRole("heading", { name: "Token 分析" })).toBeVisible();
  await picker.selectOption({ index: 2 });
  await expect(page.getByText(/该时段暂无活动/)).toBeVisible();
  await page.getByRole("button", { name: "近 30 天" }).click();
  await expect(page.locator(".cell")).toHaveCount(6);
  await expect(page.locator(".scope")).toHaveCount(0);
  await page.goto("/#sessions?days=1&bucket=2000-01-01T09");
  await expect(page.getByText(/该时段已不在当前范围内/)).toBeVisible();
  await page.getByRole("link", { name: "返回趋势" }).click();
  await expect(picker.locator("option")).toHaveCount(25);
});

test("inspect a usage spike, filter tools and change theme", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".pie-wrap svg")).toBeVisible();
  await page.getByRole("button", { name: "模型", exact: true }).click();
  await expect(page.locator(".keys")).toContainText("sample-small");
  await page.getByRole("button", { name: "近 30 天" }).click();
  await page.locator(".cell").first().click();
  await expect(page.getByText("每次请求的输入 Token")).toBeVisible();
  await page.getByRole("button", { name: "重复", exact: true }).click();
  await expect(page.locator("tbody tr").first()).toContainText("read_file");
  await page.getByTitle("切换主题").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("link", { name: "设置" }).click();
  await expect(page.getByRole("spinbutton")).toHaveCount(3);
  for (const input of await page.locator("input[type=number]").all())
    await input.fill("1");
  await page.getByText("查看 Token 分析").click();
  await expect(page.locator(".data")).toContainText("$");
  expect(errors).toEqual([]);
  expect(
    (
      await request.get("/api/report", {
        headers: { Origin: "https://example.org" },
      })
    ).status(),
  ).toBe(403);
  expect((await request.get("/api/report?days=999")).status()).toBe(400);
  expect((await request.get("/api/report?compare=invalid")).status()).toBe(400);
});
test("mobile navigation and search", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "打开菜单" }).click();
  await page.getByRole("link", { name: "会话列表" }).click();
  await page.getByPlaceholder("会话、项目或模型").fill("no results");
  await expect(page.getByText("没有符合条件的会话")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("synthetic overview renders without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1090 });
  await page.goto("/");
  await expect(page.locator(".pie-wrap svg")).toBeVisible();
  await expect(page.locator(".cell")).toHaveCount(5);
  const data = await (await page.request.get("/api/report")).json();
  expect(Object.keys(data.models).sort()).toEqual([
    "sample-medium",
    "sample-small",
  ]);
  expect(data.source.files).toBe(6);
  expect(data.source.demo).toBe(true);
  expect(data.source.agents).toEqual({ codex: 5, claude: 1 });
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    1440,
  );
  if (process.env.UPDATE_DEMO === "1")
    await page.screenshot({ path: "docs/preview.png" });
});

test("multi-agent filtering, session comparison, context spikes and rate presets", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 1090 });
  await page.goto("/");

  // Agent source breakdown on overview
  await page.getByRole("button", { name: "来源", exact: true }).click();
  await expect(page.locator(".keys")).toContainText("Codex");
  await expect(page.locator(".keys")).toContainText("Claude Code");

  // Filter Claude Code session in session list without affecting trace filter
  await page.getByRole("link", { name: "会话列表" }).click();
  await page.getByRole("button", { name: "Claude", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr").first()).toContainText("Claude Code");
  await page.getByRole("button", { name: "全部", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(6);

  // Open top session trace, inspect context spike and compare against another session
  await page.locator(".cell").first().click();
  await page.getByRole("button", { name: "暴增", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr").first()).toContainText("暴增");

  const compareSelect = page.getByLabel("对比会话");
  const secondOption = await compareSelect
    .locator("option")
    .nth(1)
    .getAttribute("value");
  expect(secondOption).toMatch(/^[a-f0-9]{24}$/);
  await compareSelect.selectOption(secondOption!);
  await expect(page.getByText("会话对比")).toBeVisible();
  await expect(page.locator(".compare-cell")).toHaveCount(6);
  await page.getByRole("button", { name: "互换视角" }).click();
  await expect(page.getByText("会话对比")).toBeVisible();

  // Tool latency sorting
  await page.getByRole("link", { name: "工具检查" }).click();
  await page.getByLabel("工具排序").selectOption("4");
  await expect(page.locator("tbody tr").first()).toContainText("read_file");

  // Rate preset and simulated cache savings
  await page.getByRole("link", { name: "设置" }).click();
  await page.getByRole("button", { name: "常规参考" }).click();
  await page.getByText("查看 Token 分析").click();
  await expect(page.locator(".data")).toContainText("缓存约省 $");
  await expect(page.locator(".data")).toContainText("含推理");

  // Pseudonymous JSON snapshot download
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出脱敏摘要" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("agentlens-7d-summary.json");

  // Mobile 390px overflow verification across comparison, tools, context and settings
  await page.setViewportSize({ width: 390, height: 844 });
  for (const hash of [
    `#trace/${secondOption}`,
    "#tokens",
    "#tools",
    "#context",
    "#settings",
  ]) {
    await page.goto("/" + hash);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
  }
  expect(errors).toEqual([]);
});
