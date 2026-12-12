import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  renderWithProviders,
  testCashier,
} from "@cashier/web-core/test-support";
import PosPage from "../../../src/app/pos/page";

const data = vi.hoisted(() => ({
  catalog: {
    products: [],
    categories: [],
    stale: false,
    lastSuccessfulSyncAt: null,
    syncError: null,
    localCategories: [],
    localProducts: [],
  },
  resolveCatalog: null as null | (() => void),
}));

vi.mock("@/services/orders-service", async (original) => ({
  ...(await original<typeof import("@/services/orders-service")>()),
  listCatalog: vi.fn(
    () =>
      new Promise((resolve) => {
        data.resolveCatalog = () => resolve(data.catalog);
      }),
  ),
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

describe("cashier POS shift entry points", () => {
  it("keeps the shift controls disabled until the POS finishes loading", async () => {
    renderWithProviders(<PosPage />, { user: testCashier });

    const open = await screen.findByRole("button", { name: "فتح وردية" });
    expect(open).toBeDisabled();
    expect(screen.getByRole("button", { name: "سجل وردياتي" })).toBeEnabled();
    expect(screen.queryByRole("link", { name: /سجل الورديات/ })).toBeNull();

    await waitFor(() => expect(data.resolveCatalog).toBeTypeOf("function"));
    data.resolveCatalog!();

    await waitFor(() => expect(open).toBeEnabled());
  });
});
