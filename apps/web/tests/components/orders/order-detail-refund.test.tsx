import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@cashier/web-core/test-support";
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
