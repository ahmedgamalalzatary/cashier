import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  new URL("../../src/app/purchases/page.tsx", import.meta.url),
  "utf8",
);

describe("purchases page transfer action", () => {
  it("shows the transfer icon only when stock is left to transfer", () => {
    expect(page).toMatch(/hasStockToTransfer && \(/);
    expect(page).toContain("setTransferringId(invoice.id)");
  });

  it("refreshes the list after the transfer saves", () => {
    const modal = page.slice(page.indexOf("transferringId && ("));
    expect(modal).toMatch(/setTransferringId\(null\);\s*void load\(\)/);
  });
});
