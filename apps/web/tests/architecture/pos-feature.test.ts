import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("POS feature boundaries", () => {
  it("prints the customer receipt then the kitchen ticket after a sale, with no receipt window", () => {
    const page = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/pos/page.tsx"),
      "utf8",
    );
    const checkout = page.slice(
      page.indexOf("async function completeOrder"),
      page.indexOf("async function openReceipt"),
    );
    expect(checkout).toContain("printSale(saved)");
    expect(checkout).not.toContain("setReceipt(saved)");
    const printSale = page.slice(page.indexOf("async function printSale"));
    expect(printSale.indexOf('"customer"')).toBeGreaterThan(-1);
    expect(printSale.indexOf('"kitchen"')).toBeGreaterThan(
      printSale.indexOf('"customer"'),
    );
  });

  it("does not format a missing catalog synchronization timestamp", () => {
    const page = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/pos/page.tsx"),
      "utf8",
    );
    expect(page).toMatch(/catalog\.lastSuccessfulSyncAt\s*\?/);
    expect(page).toContain("لم تتم المزامنة بعد");
  });

  it("polls the current shift and refreshes on window focus", () => {
    const page = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/pos/page.tsx"),
      "utf8",
    );
    expect(page).toContain("refreshShift");
    expect(page).toContain("30_000");
    expect(page).toContain('addEventListener("focus"');
  });

  it("re-checks the shift inside checkout before creating the order", () => {
    const page = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/pos/page.tsx"),
      "utf8",
    );
    expect(page).toMatch(
      /async function completeOrder[\s\S]{0,600}getCurrentShift/,
    );
  });
});
