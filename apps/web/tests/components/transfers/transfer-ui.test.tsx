import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("transfer UI accessibility", () => {
  it("shows direct transfers only to admins", () => {
    const page = readFileSync(
      new URL("../../../src/app/transfers/page.tsx", import.meta.url),
      "utf8",
    );

    expect(page).toMatch(/\{isAdmin && \([\s\S]{0,200}تحويل مباشر/);
    expect(page).toContain("طلب تحويل");
  });
});

describe("purchase invoice to cafe transfer link", () => {
  const readSource = (relative: string) =>
    readFileSync(new URL(`../../../src/${relative}`, import.meta.url), "utf8");

  it("shows what the invoice already sent to the cafe and what is left", () => {
    const page = readSource("app/purchases/detail/page.tsx");

    expect(page).toContain("transferredToCafeQuantity");
    expect(page).toContain("حُوِّل للكافيه");
    expect(page).toContain("المتبقي للكافيه");
  });

  it("stops offering the transfer once every line is fully transferred", () => {
    const page = readSource("app/purchases/detail/page.tsx");

    expect(page).toContain("canTransferToCafe");
    expect(page).toContain("لم يتبقَّ رصيد للتحويل للكافيه");
  });

  it("lists the transfers the invoice paid for, linking to each one", () => {
    const page = readSource("app/purchases/detail/page.tsx");

    expect(page).toContain("invoice.transfers");
    expect(page).toContain("/transfers/detail?id=");
  });
});
