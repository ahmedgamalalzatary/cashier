import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (relative: string) =>
  readFileSync(path.resolve(process.cwd(), relative), "utf8");

describe("transfer UI accessibility", () => {
  it("shows direct transfers only to admins", () => {
    const page = read("src/app/transfers/page.tsx");

    expect(page).toMatch(/\{isAdmin && \([\s\S]{0,200}تحويل مباشر/);
    expect(page).toContain("طلب تحويل");
  });
});

describe("purchase invoice to cafe transfer link", () => {
  it("shows what the invoice already sent to the cafe and what is left", () => {
    const page = read("src/app/purchases/detail/page.tsx");

    expect(page).toContain("transferredToCafeQuantity");
    expect(page).toContain("حُوِّل للكافيه");
    expect(page).toContain("المتبقي للكافيه");
  });

  it("stops offering the transfer once every line is fully transferred", () => {
    const page = read("src/app/purchases/detail/page.tsx");

    expect(page).toContain("canTransferToCafe");
    expect(page).toContain("لم يتبقَّ رصيد للتحويل للكافيه");
  });

  it("lists the transfers the invoice paid for, linking to each one", () => {
    const page = read("src/app/purchases/detail/page.tsx");

    expect(page).toContain("invoice.transfers");
    expect(page).toContain("/transfers/detail?id=");
  });
});
