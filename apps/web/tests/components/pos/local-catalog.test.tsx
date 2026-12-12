import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@cashier/web-core/test-support";
import PosPage from "../../../src/app/pos/page";

const data = vi.hoisted(() => ({
  catalog: {
    products: [],
    categories: [],
    stale: false,
    lastSuccessfulSyncAt: null,
    syncError: null,
    localCategories: [
      {
        id: "00000000-0000-7000-8000-000000000001",
        name: "مشروبات",
        parentId: null,
      },
      {
        id: "00000000-0000-7000-8000-000000000002",
        name: "قهوة",
        parentId: "00000000-0000-7000-8000-000000000001",
      },
    ],
    localProducts: [
      {
        id: "00000000-0000-7000-8000-000000000009",
        name: "تركي سنجل",
        categoryId: "00000000-0000-7000-8000-000000000002",
        sellingPrice: "35.00",
        stockUnit: "فنجان",
      },
    ],
  },
}));

vi.mock("@/services/orders-service", async (original) => ({
  ...(await original<typeof import("@/services/orders-service")>()),
  listCatalog: vi.fn(async () => data.catalog),
  listOrders: vi.fn(async () => []),
}));
vi.mock("@/services/shifts-service", async (original) => ({
  ...(await original<typeof import("@/services/shifts-service")>()),
  getCurrentShift: vi.fn(async () => null),
}));
vi.mock("@/services/inventory-service", async (original) => ({
  ...(await original<typeof import("@/services/inventory-service")>()),
  getCafeWarehouseStock: vi.fn(async () => []),
}));
vi.mock("@cashier/web-core/services/auth-service", () => ({
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  currentUser: vi.fn(async () => {
    throw new Error("currentUser is not stubbed");
  }),
}));
vi.mock("@cashier/web-core/services/branches-service", () => ({
  listBranches: vi.fn(async () => []),
}));

describe("local POS catalog", () => {
  it("shows the local menu product, selling price, stock unit and main-category controls", async () => {
    renderWithProviders(<PosPage />);

    const name = await screen.findByText("تركي سنجل");
    const tile = name.closest("button");
    expect(tile).toHaveTextContent("فنجان");
    expect(tile).toHaveTextContent(/٣٥/);
    expect(screen.getByRole("button", { name: "مشروبات" })).toBeInTheDocument();
  });
});
