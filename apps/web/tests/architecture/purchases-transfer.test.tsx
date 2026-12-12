import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PurchasesPage from "../../src/app/purchases/page";

const api = vi.hoisted(() => ({
  listPurchases: vi.fn(),
  getPurchase: vi.fn(),
  createDirectTransfer: vi.fn(),
  getMainWarehouseStock: vi.fn(),
  getCafeWarehouseStock: vi.fn(),
}));

vi.mock("@/services/purchases-service", async (original) => ({
  ...(await original<typeof import("@/services/purchases-service")>()),
  listPurchases: api.listPurchases,
  getPurchase: api.getPurchase,
}));
vi.mock("@/services/transfers-service", () => ({
  createDirectTransfer: api.createDirectTransfer,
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

  it("transfers the second invoice remainder and removes its action after reload", async () => {
    const user = userEvent.setup();
    const second = invoice({ id: "p2", invoiceNumber: "INV-2" });
    let saved = false;
    api.listPurchases.mockImplementation(async () => [
      invoice(), { ...second, hasStockToTransfer: !saved },
    ]);
    const item = { itemId: "i2", code: 12, name: "حليب", stockUnit: "لتر", isActive: true, quantity: "8.000" };
    api.getCafeWarehouseStock.mockResolvedValue([item]);
    api.getMainWarehouseStock.mockResolvedValue([item]);
    api.getPurchase.mockResolvedValue({
      lines: [{ itemId: item.itemId, itemCode: 12, itemName: item.name, stockUnit: "لتر",
        stockQuantity: "5.000", transferredToCafeQuantity: "2.000" }],
    });
    api.createDirectTransfer.mockImplementation(async () => {
      saved = true;
      return { transferId: "t2" };
    });
    render(<PurchasesPage />);

    const table = await screen.findByRole("table", {
      name: "فواتير الشراء",
    });
    await user.click(
      withinRow(table, /INV-2/).getByRole("button", {
        name: /تحويل رصيد فاتورة INV-2/,
      }),
    );

    const dialog = within(await screen.findByRole("dialog"));
    await user.click(await dialog.findByRole("button", { name: "اعتماد البنود المحددة" }));
    expect(api.getPurchase).toHaveBeenCalledWith("p2");
    await user.click(dialog.getByRole("button", { name: "تنفيذ التحويل" }));
    expect(api.createDirectTransfer).toHaveBeenCalledExactlyOnceWith({
      purchaseInvoiceId: "p2", notes: null, lines: [{ itemId: "i2", quantity: 3 }],
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("button", { name: /تحويل رصيد فاتورة INV-2/ })).toBeNull());
    expect(withinRow(table, /INV-1/).getByRole("button", { name: /تحويل رصيد فاتورة INV-1/ })).toBeEnabled();
  });
});

function withinRow(table: HTMLElement, name: RegExp) {
  return within(within(table).getByRole("row", { name }));
}
