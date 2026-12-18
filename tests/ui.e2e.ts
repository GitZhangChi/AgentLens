import { test, expect } from "@playwright/test";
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
