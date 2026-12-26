import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RecipesPage from "../../src/app/recipes/page";

const api = vi.hoisted(() => ({
  listProducts: vi.fn(),
  listRecipes: vi.fn(),
  listPreparations: vi.fn(),
  listCategories: vi.fn(),
  listItems: vi.fn(),
}));

vi.mock("@/services/products-service", async (original) => ({
  ...(await original<typeof import("@/services/products-service")>()),
  listProducts: api.listProducts,
}));
vi.mock("@/services/recipes-service", async (original) => ({
  ...(await original<typeof import("@/services/recipes-service")>()),
  listRecipes: api.listRecipes,
  listPreparations: api.listPreparations,
}));
vi.mock("@/services/categories-service", async (original) => ({
  ...(await original<typeof import("@/services/categories-service")>()),
  listCategories: api.listCategories,
}));
vi.mock("@/services/items-service", async (original) => ({
  ...(await original<typeof import("@/services/items-service")>()),
  listItems: api.listItems,
}));

const noCatalog = "لا توجد نسخة صالحة من المنتجات الخارجية متاحة للبيع";

describe("recipes page on a PC with no external products", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listProducts.mockRejectedValue(new Error(noCatalog));
    api.listRecipes.mockResolvedValue([]);
    api.listPreparations.mockResolvedValue([]);
    api.listCategories.mockResolvedValue([
      { id: "c1", name: "خامات", parentId: null, isActive: true },
    ]);
    api.listItems.mockResolvedValue([
      {
        id: "i1",
        code: 1,
        name: "كاكاو",
        type: "raw",
        stockUnit: "جم",
        isActive: true,
      },
    ]);
  });

  it("still offers the branch's categories and items in the recipe form", async () => {
    const user = userEvent.setup();
    render(<RecipesPage />);
    await screen.findByText(noCatalog);

    await user.click(screen.getByRole("button", { name: "إضافة وصفة تحضير" }));
    const form = screen.getByRole("dialog");
    expect(
      within(form).getByRole("option", { name: "خامات" }),
    ).toBeInTheDocument();

    await user.click(within(form).getByPlaceholderText("اختر الصنف"));
    expect(
      within(form).getByRole("option", { name: /كاكاو/ }),
    ).toBeInTheDocument();
  });

  it("shows the products error only on the products tab", async () => {
    const user = userEvent.setup();
    render(<RecipesPage />);
    await screen.findByText(noCatalog);

    await user.click(screen.getByRole("tab", { name: /الأصناف المُحضّرة/ }));

    expect(screen.queryByText(noCatalog)).toBeNull();
  });

  it("still reports a failure to load the recipes themselves", async () => {
    api.listRecipes.mockRejectedValue(new Error("تعذر الاتصال"));
    render(<RecipesPage />);

    expect(await screen.findByText("تعذر الاتصال")).toBeInTheDocument();
  });
});
