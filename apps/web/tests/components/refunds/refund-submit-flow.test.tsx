import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail, OrderSummary, RefundDetail } from "@cashier/shared";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import RefundsPage from "../../../src/app/refunds/page";

const api = vi.hoisted(() => ({
  listOrders: vi.fn(),
  listRefunds: vi.fn(),
  getRefund: vi.fn(),
  getOrder: vi.fn(),
  getRefundedQuantities: vi.fn(),
  createRefund: vi.fn(),
  getRefundPasswordStatus: vi.fn(),
  setRefundPassword: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/refunds",
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("@/services/orders-service", async (original) => ({
  ...(await original<typeof import("@/services/orders-service")>()),
  listOrders: api.listOrders,
  getOrder: api.getOrder,
}));
vi.mock("@/services/refunds-service", async (original) => ({
  ...(await original<typeof import("@/services/refunds-service")>()),
  listRefunds: api.listRefunds,
  getRefund: api.getRefund,
  getRefundedQuantities: api.getRefundedQuantities,
  createRefund: api.createRefund,
  getRefundPasswordStatus: api.getRefundPasswordStatus,
  setRefundPassword: api.setRefundPassword,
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

const summary: OrderSummary = {
  id: "o1",
  orderNumber: "1001",
  cashierId: "c1",
  cashierName: "أحمد",
  shiftId: null,
  shiftNumber: 1,
  shiftOrderNumber: 1,
  kitchenNote: null,
  subtotal: "35.00",
  discountType: null,
  discountValue: null,
  discountAmount: "0.00",
  total: "35.00",
  cashReceived: "35.00",
  changeAmount: "0.00",
  totalCost: "20.00",
  isNegativeStock: false,
  isAdminSale: false,
  refundedAmount: "0.00",
  refundStatus: "none",
  createdAt: "2026-10-15T14:00:00",
};

const order: OrderDetail = {
  ...summary,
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
      quantity: "2",
      unitPrice: "17.50",
      lineSubtotal: "35.00",
      totalCost: "20.00",
      hasStockDeficit: false,
      note: null,
      refundedQuantity: "0.000",
      modifiers: [],
      allocations: [],
    },
  ],
  refunds: [],
};

const refund: RefundDetail = {
  id: "r1",
  orderId: "o1",
  orderNumber: "1001",
  cashierName: "أحمد",
  reason: "خطأ في الطلب",
  amount: "17.50",
  createdAt: "2026-10-15T15:00:00",
  lines: [
    {
      id: "rl1",
      orderLineId: "l1",
      productName: "قهوة",
      sizeName: null,
      quantity: "1",
      refundAmount: "17.50",
    },
  ],
} as RefundDetail;

async function pickFirstOrder() {
  const user = userEvent.setup();
  const table = await screen.findByRole("table", {
    name: "اختيار طلب للارتجاع",
  });
  const row = within(table).getByRole("row", { name: /1001/ });
  await user.click(within(row).getByRole("button", { name: "اختيار" }));
  return user;
}

describe("refund submission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listOrders.mockResolvedValue([summary]);
    api.listRefunds.mockResolvedValue([]);
    api.getOrder.mockResolvedValue(order);
    api.getRefundedQuantities.mockResolvedValue([]);
    api.createRefund.mockResolvedValue(refund);
    api.getRefundPasswordStatus.mockResolvedValue({ isSet: true });
    api.setRefundPassword.mockResolvedValue(undefined);
  });

  it("never asks an admin for the refund password", async () => {
    renderWithProviders(<RefundsPage />, { user: testAdmin });
    await pickFirstOrder();
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.queryByLabelText("كلمة سر المرتجع")).not.toBeInTheDocument();
  });

  it("reports a saved refund whose list reload failed, and keeps the data on screen", async () => {
    api.listOrders
      .mockResolvedValueOnce([summary])
      .mockRejectedValueOnce(new Error("انقطع الاتصال"));
    renderWithProviders(<RefundsPage />, { user: testAdmin });

    const user = await pickFirstOrder();
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByLabelText(/كمية مرتجع قهوة/),
      "1",
    );
    await user.type(
      within(dialog).getByLabelText("سبب المرتجع"),
      "خطأ في الطلب",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "تأكيد رد النقد" }),
    );

    expect(
      await screen.findByText("تم تسجيل المرتجع، لكن تعذر تحديث البيانات"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/مرتجع 1001/),
    ).toBeInTheDocument();
    expect(api.createRefund).toHaveBeenCalledOnce();
    // the quantity the cashier typed, on the line they picked
    expect(api.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "o1",
        reason: "خطأ في الطلب",
        lines: [
          expect.objectContaining({ orderLineId: "l1", quantity: 1 }),
        ],
      }),
    );
  });

  it("lets a cashier retry the same refund without a second transaction", async () => {
    api.createRefund.mockRejectedValueOnce(new Error("انقطع الاتصال"));
    renderWithProviders(<RefundsPage />, { user: testCashier });
    const user = await pickFirstOrder();
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText(/كمية مرتجع قهوة/), "1");
    await user.type(dialog.getByLabelText("سبب المرتجع"), "تالف");
    await user.selectOptions(dialog.getByLabelText(/معالجة مخزون قهوة/), "not_returnable");
    const submit = dialog.getByRole("button", { name: "تأكيد رد النقد" });
    // a cashier cannot refund without the admin's refund password
    expect(submit).toBeDisabled();
    const password = dialog.getByLabelText("كلمة سر المرتجع");
    await user.type(password, "4321");
    await user.click(submit);
    expect(await dialog.findByText("انقطع الاتصال")).toBeInTheDocument();
    // never kept after a failed attempt: typed again for the retry
    expect(password).toHaveValue("");
    expect(submit).toBeDisabled();
    await user.type(password, "4321");
    await user.click(submit);
    expect(await screen.findByRole("dialog", { name: "مرتجع 1001" })).toBeInTheDocument();
    expect(api.createRefund).toHaveBeenCalledTimes(2);
    const first = api.createRefund.mock.calls[0][0];
    expect(first).toEqual({
      clientRequestId: expect.any(String),
      orderId: "o1",
      reason: "تالف",
      lines: [{ orderLineId: "l1", quantity: 1, stockAction: "not_returnable" }],
      adminPassword: "4321",
    });
    expect(api.createRefund.mock.calls[1][0]).toEqual(first);
  });
});

describe("refund password card", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listOrders.mockResolvedValue([summary]);
    api.listRefunds.mockResolvedValue([]);
    api.setRefundPassword.mockResolvedValue(undefined);
  });

  it("is shown to admins only", async () => {
    api.getRefundPasswordStatus.mockResolvedValue({ isSet: true });
    const { unmount } = renderWithProviders(<RefundsPage />, { user: testCashier });
    await screen.findByRole("table", { name: "اختيار طلب للارتجاع" });
    expect(
      screen.queryByRole("heading", { name: "كلمة سر المرتجع" }),
    ).not.toBeInTheDocument();
    unmount();

    renderWithProviders(<RefundsPage />, { user: testAdmin });
    expect(
      await screen.findByRole("heading", { name: "كلمة سر المرتجع" }),
    ).toBeInTheDocument();
  });

  it("warns that cashiers cannot refund until it is set, then saves it", async () => {
    api.getRefundPasswordStatus.mockResolvedValue({ isSet: false });
    renderWithProviders(<RefundsPage />, { user: testAdmin });
    const user = userEvent.setup();

    expect(
      await screen.findByText(/لن يستطيع الكاشير تسجيل أي مرتجع/),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText("كلمة السر"), "4321");
    await user.type(screen.getByLabelText("تأكيد كلمة السر"), "4321");
    await user.click(screen.getByRole("button", { name: "حفظ" }));

    expect(api.setRefundPassword).toHaveBeenCalledWith("4321");
    expect(await screen.findByText("تم حفظ كلمة سر المرتجع.")).toBeInTheDocument();
  });

  it("refuses two passwords that differ", async () => {
    api.getRefundPasswordStatus.mockResolvedValue({ isSet: true });
    renderWithProviders(<RefundsPage />, { user: testAdmin });
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("كلمة السر الجديدة"), "4321");
    await user.type(screen.getByLabelText("تأكيد كلمة السر"), "4322");
    await user.click(screen.getByRole("button", { name: "تغيير" }));

    expect(await screen.findByText("كلمتا السر غير متطابقتين")).toBeInTheDocument();
    expect(api.setRefundPassword).not.toHaveBeenCalled();
  });
});
