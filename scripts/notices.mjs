import { readFileSync, writeFileSync } from "node:fs";
const packages = [
  "react",
  "react-dom",
  "scheduler",
  "@tanstack/react-query",
  "@tanstack/query-core",
  "lucide-react",
  "echarts",
  "zrender",
  "tailwindcss",
  "@fontsource-variable/inter",
  "@fontsource/ibm-plex-mono",
  "tslib",
];
const notices = packages.map((name) => {
  const dir = "node_modules/" + name + "/";
  const files =
    name === "tslib"
      ? ["LICENSE.txt", "CopyrightNotice.txt"]
      : name === "echarts"
        ? ["LICENSE", "NOTICE"]
        : ["LICENSE"];
  return [name, ...files.map((f) => readFileSync(dir + f, "utf8"))].join("\n");
});
writeFileSync("dist/THIRD_PARTY_NOTICES.txt", notices.join("\n\n"));
