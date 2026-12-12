import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  RecipeFlowRail,
  RecipeHeaderActions,
} from "../../../src/components/recipes/recipe-controls";
import { CatalogSyncStatus } from "../../../src/components/recipes/catalog-sync-status";

describe("recipe UI controls", () => {
  it("renders the never-synchronized catalog message", () => {
    const html = renderToStaticMarkup(
      <CatalogSyncStatus
        catalog={{
          categories: [],
          products: [],
          lastSuccessfulSyncAt: null,
          stale: false,
          syncError: null,
        }}
      />,
    );
    expect(html).toContain("لم تتم مزامنة الكتالوج بنجاح بعد");
  });
  it("expresses the ingredient-to-output-to-cost flow without relying on color", () => {
    const html = renderToStaticMarkup(
      createElement(RecipeFlowRail, {
        ingredientLabel: "2 مكوّن",
        outputLabel: "كبير",
        costLabel: "18.00 ج.م",
        available: false,
      }),
    );
    expect(html).toContain("2 مكوّن");
    expect(html).toContain("كبير");
    expect(html).toContain("18.00 ج.م");
    expect(html).toContain("رصيد غير كافٍ");
  });

  it("keeps prepared-recipe creation and external catalog refresh actions", () => {
    const html = renderToStaticMarkup(
      createElement(RecipeHeaderActions, {
        onPrepared: vi.fn(),
        onRefresh: vi.fn(),
        refreshing: false,
      }),
    );
    expect(html).toContain("إضافة وصفة تحضير");
    expect(html).toContain("تحديث المنتجات");
    expect(html).not.toContain("إضافة منتج وصفة");
  });
});
