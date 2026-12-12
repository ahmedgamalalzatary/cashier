import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relative), "utf8");

describe("purchase payment allocation", () => {
  it("offers the payment action only while the supplier owes money", () => {
    expect(read("src/app/purchases/detail/page.tsx")).toContain(
      "supplierHasBalance &&",
    );
    expect(read("src/app/suppliers/page.tsx")).toContain(
      "Number(s.balance) > 0 &&",
    );
    expect(read("src/app/suppliers/statement/page.tsx")).toContain(
      "Number(supplier.balance) > 0 &&",
    );
  });
});
