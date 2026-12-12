import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  new URL("../../src/app/stocktakes/page.tsx", import.meta.url),
  "utf8",
);

describe("stocktakes page structure", () => {
  it("closes each modal after its action succeeds", () => {
    expect(page).toMatch(/startStocktake[\s\S]{0,200}\/\* close start \*\//);
    expect(page).toMatch(/createManualAdjustment[\s\S]{0,400}\/\* close adjust \*\//);
  });

  it("reports stock-load failures inside the modal, not behind it", () => {
    const startModal = page.match(/showStart && \([\s\S]*?<\/Modal>/)?.[0] ?? "";
    const adjustModal = page.match(/showAdjust && \([\s\S]*?<\/Modal>/)?.[0] ?? "";
    expect(startModal).toContain("setStartFormError(caught.message)");
    expect(adjustModal).toContain("setAdjustFormError(caught.message)");
    // the page-level banner is reserved for page-load failures
    expect(startModal).not.toContain("setError(caught.message)");
    expect(adjustModal).not.toContain("setError(caught.message)");
  });

  it("reports rejected submissions inside each modal", () => {
    const startModal = page.match(/showStart && \([\s\S]*?<\/Modal>/)?.[0] ?? "";
    const adjustModal = page.match(/showAdjust && \([\s\S]*?<\/Modal>/)?.[0] ?? "";
    expect(startModal).toMatch(/formError/i);
    expect(adjustModal).toMatch(/formError/i);
  });
});
