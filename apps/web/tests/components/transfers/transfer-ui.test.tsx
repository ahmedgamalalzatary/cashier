import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PurchaseInvoiceDetail } from "@cashier/shared";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import TransfersPage from "../../../src/app/transfers/page";
import PurchaseDetailPage from "../../../src/app/purchases/detail/page";

const api = vi.hoisted(() => ({
  listTransferRequests: vi.fn(),
  listTransfers: vi.fn(),
  getCafeWarehouseStock: vi.fn(),
  getMainWarehouseStock: vi.fn(),
  getPurchase: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("id=p1"),
  usePathname: () => "/transfers",
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("@/services/transfers-service", async (original) => ({
  ...(await original<typeof import("@/services/transfers-service")>()),
  listTransferRequests: api.listTransferRequests,
  listTransfers: api.listTransfers,
}));
vi.mock("@/services/inventory-service", async (original) => ({
  ...(await original<typeof import("@/services/inventory-service")>()),
  getCafeWarehouseStock: api.getCafeWarehouseStock,
  getMainWarehouseStock: api.getMainWarehouseStock,
}));
vi.mock("@/services/purchases-service", async (original) => ({
  ...(await original<typeof import("@/services/purchases-service")>()),
  getPurchase: api.getPurchase,
}));
vi.mock("@/services/suppliers-service", async (original) => ({
  ...(await original<typeof import("@/services/suppliers-service")>()),
  getSupplierStatement: vi.fn(),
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

function invoice(
  overrides: Partial<PurchaseInvoiceDetail> = {},
): PurchaseInvoiceDetail {
  return {
    id: "p1",
    invoiceNumber: "INV-1",
    supplierId: "s1",
    supplierName: "المورد",
    supplierBalance: "100.00",
    purchasedAt: "2026-10-01",
    createdByName: "أحمد",
    totalAmount: "100.00",
    paidAmount: "0.00",
    coveredAmount: "0.00",
    remainingAmount: "100.00",
    status: "unpaid",
    notes: null,
    transfers: [],
    lines: [
      {
        id: "l1",
        itemId: "i1",
        itemCode: 7,
        itemName: "بن",
        quantity: "10.000",
        unitMode: "stock",
        unitName: "كجم",
        unitPrice: "10.00",
        stockQuantity: "10.000",
        stockUnit: "كجم",
        transferredToCafeQuantity: "4.000",
        unitCost: "10.00",
        lineTotal: "100.00",
      },
    ],
    ...overrides,
  } as unknown as PurchaseInvoiceDetail;
}

describe("transfer UI accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listTransferRequests.mockResolvedValue([]);
    api.listTransfers.mockResolvedValue([]);
    api.getCafeWarehouseStock.mockResolvedValue([]);
    api.getMainWarehouseStock.mockResolvedValue([]);
  });

  it("offers the direct transfer only to admins", async () => {
    const admin = renderWithProviders(<TransfersPage />, { user: testAdmin });
    expect(
      await screen.findByRole("button", { name: "تحويل مباشر" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "طلب تحويل" }),
    ).toBeInTheDocument();
    admin.unmount();

    renderWithProviders(<TransfersPage />, { user: testCashier });

    expect(
      await screen.findByRole("button", { name: "طلب تحويل" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "تحويل مباشر" }),
    ).toBeNull();
  });
});

describe("purchase invoice to cafe transfer link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getPurchase.mockResolvedValue(invoice());
  });

  it("shows what the invoice sent to the cafe, what is left and its transfers", async () => {
    renderWithProviders(<PurchaseDetailPage />, { user: testAdmin });

    expect(await screen.findByText("حُوِّل للكافيه")).toBeInTheDocument();
    expect(screen.getByText("المتبقي للكافيه")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "تحويل إلى الكافيه" }),
    ).toBeInTheDocument();
  });

  it("stops offering the transfer once every line is fully transferred", async () => {
    api.getPurchase.mockResolvedValue(
      invoice({
        lines: [
          {
            id: "l1",
            itemId: "i1",
            itemCode: 7,
            itemName: "بن",
            quantity: "4.000",
            unitMode: "stock",
            unitName: "كجم",
            unitPrice: "10.00",
            stockQuantity: "4.000",
            stockUnit: "كجم",
            transferredToCafeQuantity: "4.000",
            unitCost: "10.00",
            lineTotal: "40.00",
          } as never,
        ],
      }),
    );
    renderWithProviders(<PurchaseDetailPage />, { user: testAdmin });

    expect(
      await screen.findByText("لم يتبقَّ رصيد للتحويل للكافيه"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "تحويل إلى الكافيه" }),
    ).toBeNull();
  });

  it("lists the transfers the invoice paid for, linking to each one", async () => {
    api.getPurchase.mockResolvedValue(
      invoice({
        transfers: [{ id: "t1", notes: "صباحي" } as never],
      }),
    );
    renderWithProviders(<PurchaseDetailPage />, { user: testAdmin });

    const link = await screen.findByRole("link", { name: "تحويل #t1" });
    expect(link).toHaveAttribute("href", "/transfers/detail?id=t1");
  });
});
