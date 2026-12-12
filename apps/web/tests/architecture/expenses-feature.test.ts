import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../../src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("expenses feature", () => {
  it("clears the form once the expense is created", () => {
    const form = read("components/expenses/expense-entry-form.tsx");
    const created = form.indexOf("await createExpense(");
    const clear = form.indexOf('setAmount("")');

    expect(created).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(created);
  });

  it("reports a refresh failure after a saved expense instead of hiding it", () => {
    const page = read("app/expenses/page.tsx");
    expect(page).not.toContain("load().catch(() => undefined)");
    expect(page).toMatch(
      /onSaved=\{[\s\S]*?load\(\)\.catch\([\s\S]*?تم تسجيل المصروف، لكن تعذر تحديث البيانات/,
    );
  });

});
