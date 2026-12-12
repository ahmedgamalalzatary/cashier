import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import type { OrderDetail } from "@cashier/shared";
import OrderDetailPage from "../../../src/app/orders/detail/page";

const ORDER_ID = "019a-order";

const services = vi.hoisted(() => ({
  getOrder: vi.fn(),
  getRefundedQuantities: vi.fn(),
  createRefund: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(`id=${ORDER_ID}`),
  usePathname: () => "/orders/detail",
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("@/services/orders-service", () => ({
  getOrder: services.getOrder,
}));
vi.mock("@/services/refunds-service", () => ({
  getRefundedQuantities: services.getRefundedQuantities,
  createRefund: services.createRefund,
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

const order = {
  id: ORDER_ID,
  orderNumber: "1012",
  cashierId: "c1",
  cashierName: "كاشير",
  shiftId: null,
  subtotal: "100.00",
  discountType: null,
  discountValue: null,
  discountAmount: "0.00",
  total: "100.00",
  cashReceived: "100.00",
  changeAmount: "0.00",
  totalCost: "60.00",
  isNegativeStock: false,
  isAdminSale: false,
  refundedAmount: "0.00",
  refundStatus: "none",
  createdAt: "2026-10-15T14:00:00",
  refunds: [],
  lines: [
    {
      id: "l1",
      type: "item",
      recipeId: null,
      recipeSizeId: null,
      itemId: "i1",
      externalProductId: null,
      externalSizeId: null,
      productName: "قهوة",
      sizeName: null,
      quantity: "1",
      unitPrice: "100.00",
      lineSubtotal: "100.00",
      totalCost: "60.00",
      hasStockDeficit: false,
      refundedQuantity: "0.000",
      modifiers: [],
      allocations: [],
    },
  ],
} as unknown as OrderDetail;

describe("refund on the order page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    services.getOrder.mockResolvedValue(order);
    services.getRefundedQuantities.mockResolvedValue([]);
  });

  it("hides cost, profit and stock costing from a cashier", async () => {
    renderWithProviders(<OrderDetailPage />, { user: testCashier });

    expect(
      await screen.findByRole("heading", { name: "الطلب" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /قهوة.*١٠٠٫٠٠/ })).toBeInTheDocument();
    expect(screen.queryByText(/٦٠٫٠٠|٤٠٫٠٠/)).toBeNull();
    expect(screen.queryByText("التكلفة")).toBeNull();
    expect(screen.queryByText("الربح")).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "ما خرج من المخزون" }),
    ).toBeNull();
    expect(
      screen.queryByRole("columnheader", { name: "التكلفة" }),
    ).toBeNull();
  });

  it("shows cost, profit and stock costing to an admin", async () => {
    renderWithProviders(<OrderDetailPage />, { user: testAdmin });

    expect(
      await screen.findByRole("heading", { name: "الطلب" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "التكلفة" }),
    ).toBeInTheDocument();
    expect(screen.getByText("الربح")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: /٦٠٫٠٠/ })).toBeInTheDocument();
    expect(screen.getByText(/٤٠٫٠٠/)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "ما خرج من المخزون" }),
    ).toBeInTheDocument();
  });

  it("links both refunds and reports the quantity returned on the original line", async () => {
    services.getOrder.mockResolvedValue({
      ...order,
      refundedAmount: "50.00",
      refundStatus: "partial",
      lines: [{ ...order.lines[0], quantity: "4", unitPrice: "25.00", refundedQuantity: "2" }],
      refunds: [
        { id: "r1", amount: "25.00", createdAt: "2026-10-16T12:00:00" },
        { id: "r2", amount: "25.00", createdAt: "2026-10-17T12:00:00" },
      ],
    });
    renderWithProviders(<OrderDetailPage />, { user: testCashier });
    expect(await screen.findByRole("cell", { name: "٢ من ٤" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^مرتجع / }).map(
      (link) => link.getAttribute("href"),
    ).sort()).toEqual(["/refunds?refund=r1", "/refunds?refund=r2"]);
  });

  it("offers the refund action while the order has something left to refund", async () => {
    renderWithProviders(<OrderDetailPage />);

    expect(
      await screen.findByRole("button", { name: /مرتجع/ }),
    ).toBeInTheDocument();
  });

  it("does not offer it once the whole order is refunded", async () => {
    services.getOrder.mockResolvedValue({ ...order, refundStatus: "full" });
    renderWithProviders(<OrderDetailPage />);

    expect(
      await screen.findByRole("heading", { name: "الطلب" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /مرتجع/ })).toBeNull();
  });

  it("opens the refund dialog when the admin asks for it", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OrderDetailPage />);

    await user.click(await screen.findByRole("button", { name: /مرتجع/ }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/مرتجع الطلب 1012/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole("spinbutton", { name: /كمية مرتجع قهوة/ }),
    ).toBeInTheDocument();
  });
});
