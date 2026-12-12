import path from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const tab = readFileSync(
  path.resolve(process.cwd(), "src/components/salaries/salaries-tab.tsx"),
  "utf8",
);

describe("salaries tab: advance modal and figures", () => {
  it("reports a rejected submission inside the modal", () => {
    const modal = tab.match(/logging && \([\s\S]*?<\/Modal>/)?.[0] ?? "";
    expect(modal).toContain("formError");
  });
});
