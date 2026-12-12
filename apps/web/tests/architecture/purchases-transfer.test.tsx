import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PurchasesPage from "../../src/app/purchases/page";

const api = vi.hoisted(() => ({
  listPurchases: vi.fn(),
  getMainWarehouseStock: vi.fn(),
  getCafeWarehouseStock: vi.fn(),
}));

vi.mock("@/services/purchases-service", async (original) => ({
  ...(await original<typeof import("@/services/purchases-service")>()),
  listPurchases: api.listPurchases,
}));
vi.mock("@/services/inventory-service", async (original) => ({
  ...(await original<typeof import("@/services/inventory-service")>()),
  getMainWarehouseStock: api.getMainWarehouseStock,
  getCafeWarehouseStock: api.getCafeWarehouseStock,
}));

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    invoiceNumber: "INV-1",
    supplierId: "s1",
    supplierName: "المورد",
    purchasedAt: "2026-10-01",
    totalAmount: "100.00",
    paidAmount: "0.00",
    coveredAmount: "0.00",
    remainingAmount: "100.00",
    status: "unpaid",
    hasStockToTransfer: true,
    ...overrides,
  };
}

describe("purchases page transfer action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getMainWarehouseStock.mockResolvedValue([]);
    api.getCafeWarehouseStock.mockResolvedValue([]);
  });

  it("shows the transfer action only when stock is left to transfer", async () => {
    api.listPurchases.mockResolvedValue([
      invoice({ id: "p1", invoiceNumber: "INV-1", hasStockToTransfer: true }),
      invoice({ id: "p2", invoiceNumber: "INV-2", hasStockToTransfer: false }),
    ]);
    render(<PurchasesPage />);

    const table = await screen.findByRole("table", {
      name: "فواتير الشراء",
    });
    expect(
      withinRow(table, /INV-1/).getByRole("button", {
        name: /تحويل رصيد فاتورة INV-1/,
      }),
    ).toBeInTheDocument();
    expect(
      withinRow(table, /INV-2/).queryByRole("button", {
        name: /تحويل رصيد فاتورة INV-2/,
      }),
    ).toBeNull();
  });

  it("opens the direct transfer dialog for the invoice that was clicked", async () => {
    const user = userEvent.setup();
    api.listPurchases.mockResolvedValue([invoice()]);
    render(<PurchasesPage />);

    const table = await screen.findByRole("table", {
      name: "فواتير الشراء",
    });
    await user.click(
      withinRow(table, /INV-1/).getByRole("button", {
        name: /تحويل رصيد فاتورة INV-1/,
      }),
    );

    expect(
      await screen.findByRole("dialog", {
        name: "تحويل مباشر إلى الكافيه",
      }),
    ).toBeInTheDocument();
  });
});

function withinRow(table: HTMLElement, name: RegExp) {
  const row = Array.from(table.querySelectorAll("tr")).find((candidate) =>
    name.test(candidate.textContent ?? ""),
  );
  if (!row) throw new Error(`row ${name} not found`);
  return within(row);
}
