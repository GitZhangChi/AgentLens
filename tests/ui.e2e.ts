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
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    1440,
  );
  if (process.env.UPDATE_DEMO === "1")
    await page.screenshot({ path: "docs/preview.png" });
});
