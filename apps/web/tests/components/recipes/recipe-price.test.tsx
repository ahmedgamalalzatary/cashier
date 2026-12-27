import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, Item, Recipe } from "@cashier/shared";
import RecipesPage from "../../../src/app/recipes/page";
import { RecipeFormModal } from "../../../src/components/recipes/recipe-form-modal";

const api = vi.hoisted(() => ({
  updateRecipe: vi.fn(),
  listRecipes: vi.fn(),
}));

vi.mock("@/services/recipes-service", async (original) => ({
  ...(await original<typeof import("@/services/recipes-service")>()),
  updateRecipe: api.updateRecipe,
  listRecipes: api.listRecipes,
  listPreparations: vi.fn(async () => []),
}));
vi.mock("@/services/products-service", async (original) => ({
  ...(await original<typeof import("@/services/products-service")>()),
  listProducts: vi.fn(async () => {
    throw new Error("لا توجد منتجات");
  }),
}));
vi.mock("@/services/categories-service", async (original) => ({
  ...(await original<typeof import("@/services/categories-service")>()),
  listCategories: vi.fn(async () => []),
}));
vi.mock("@/services/items-service", async (original) => ({
  ...(await original<typeof import("@/services/items-service")>()),
  listItems: vi.fn(async () => []),
}));

const recipe = {
  id: "r1",
  type: "prepared",
  name: "كيكة",
  categoryId: "c1",
  categoryName: "حلويات",
  isActive: true,
  outputItemId: "i2",
  outputItemName: "كيكة جاهزة",
  outputStockUnit: "قطعة",
  baseYield: "4.000",
  sellingPrice: "50.00",
  currentCost: "20.00",
  estimatedUnitCost: "5.000000",
  hasSufficientStock: true,
  ingredients: [
    {
      id: "g1",
      itemId: "i1",
      itemCode: 1,
      itemName: "دقيق",
      itemType: "raw",
      stockUnit: "كجم",
      requiredQuantity: "1.000",
      availableQuantity: "10.000",
      currentCost: "20.00",
      costSource: "cafe",
      hasSufficientStock: true,
      itemIsActive: true,
    },
  ],
  createdAt: "2026-12-27T10:00:00",
  updatedAt: "2026-12-27T10:00:00",
} as Recipe;

describe("a recipe's selling price", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.updateRecipe.mockResolvedValue({ ok: true });
  });

  it("is edited per unit of the resulting item, and may be left empty", async () => {
    const user = userEvent.setup();
    render(
      <RecipeFormModal
        editing={recipe}
        categories={
          [
            { id: "c1", name: "حلويات", parentId: null, isActive: true },
          ] as Category[]
        }
        items={
          [
            { id: "i1", code: 1, name: "دقيق", type: "raw", stockUnit: "كجم", isActive: true },
            { id: "i2", code: 2, name: "كيكة جاهزة", type: "prepared", stockUnit: "قطعة", isActive: true },
          ] as Item[]
        }
        onClose={() => undefined}
        onSaved={() => undefined}
      />,
    );
    const price = screen.getByLabelText(/سعر بيع الوحدة \(قطعة\)/);
    expect(price).toHaveValue(50);
    expect(price).not.toBeRequired();

    await user.clear(price);
    await user.click(screen.getByRole("button", { name: "حفظ التعديلات" }));
    await waitFor(() => expect(api.updateRecipe).toHaveBeenCalledOnce());
    expect(api.updateRecipe.mock.calls[0]![1].sellingPrice).toBeNull();
  });

  it("shows cost, price and profit on the recipe, or that it is not sold", async () => {
    api.listRecipes.mockResolvedValue([
      recipe,
      { ...recipe, id: "r2", name: "صوص", sellingPrice: null },
    ]);
    const user = userEvent.setup();
    render(<RecipesPage />);
    await user.click(await screen.findByRole("tab", { name: /الأصناف المُحضّرة/ }));

    const priced = (await screen.findByRole("heading", { name: "كيكة" })).closest("article")!;
    const figure = (card: HTMLElement, term: string) =>
      within(card).getByText(term).nextElementSibling;
    expect(figure(priced, "تكلفة الوحدة")).toHaveTextContent("٥٫٠٠");
    expect(figure(priced, "سعر البيع")).toHaveTextContent("٥٠٫٠٠");
    expect(figure(priced, "الربح")).toHaveTextContent("٤٥٫٠٠");

    const unpriced = screen.getByRole("heading", { name: "صوص" }).closest("article")!;
    expect(figure(unpriced, "سعر البيع")).toHaveTextContent("لا يُباع");
    expect(figure(unpriced, "الربح")).toHaveTextContent("—");
  });
});
