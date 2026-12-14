import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail, OrderSummary } from "@cashier/shared";
import { formatMoney } from "@cashier/web-core/lib/format";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import OrdersPage from "../../../src/app/orders/page";

const api = vi.hoisted(() => ({
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  listExternalOrders: vi.fn(),
  getRefundedQuantities: vi.fn(),
  createRefund: vi.fn(),
  getWasteCatalog: vi.fn(),
  createWaste: vi.fn(),
  printDocument: vi.fn(),
}));

vi.mock("@/services/orders-service", async (original) => ({
  ...(await original<typeof import("@/services/orders-service")>()),
  listOrders: api.listOrders,
  getOrder: api.getOrder,
  listExternalOrders: api.listExternalOrders,
}));
vi.mock("@/services/refunds-service", async (original) => ({
  ...(await original<typeof import("@/services/refunds-service")>()),
  getRefundedQuantities: api.getRefundedQuantities,
  createRefund: api.createRefund,
}));
vi.mock("@/services/waste-service", async (original) => ({
  ...(await original<typeof import("@/services/waste-service")>()),
  getWasteCatalog: api.getWasteCatalog,
  createWaste: api.createWaste,
}));
vi.mock("@/components/print/print-document", async (original) => ({
  ...(await original<typeof import("@/components/print/print-document")>()),
  printDocument: api.printDocument,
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

function summary(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: "o1",
    orderNumber: "1001",
    cashierId: "c1",
    cashierName: "أحمد",
    shiftId: null,
    shiftNumber: 1,
    shiftOrderNumber: 1,
    kitchenNote: null,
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
    ...overrides,
  };
}

function detail(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    ...summary(overrides),
    lines: [
      {
        id: "l1",
        type: "item",
        recipeId: null,
        recipeSizeId: null,
        itemId: "i1",
        externalProductId: null,
        externalSizeId: null,
        productName: "حليب",
        sizeName: null,
        quantity: "1",
        unitPrice: "10.00",
        lineSubtotal: "10.00",
        totalCost: "6.00",
        hasStockDeficit: false,
        note: null,
        refundedQuantity: "0.000",
        modifiers: [],
        allocations: [],
      },
    ],
    refunds: [],
  };
}

const rows = [
  summary({ id: "o1", orderNumber: "1001", refundStatus: "none" }),
  summary({ id: "o2", orderNumber: "1002", refundStatus: "partial" }),
  summary({ id: "o3", orderNumber: "1003", refundStatus: "full" }),
];

const details: Record<string, OrderDetail> = {
  o1: detail({ id: "o1", orderNumber: "1001" }),
  o2: detail({ id: "o2", orderNumber: "1002", refundStatus: "partial" }),
  o3: detail({ id: "o3", orderNumber: "1003", refundStatus: "full" }),
};

async function openList(user = testAdmin) {
  renderWithProviders(<OrdersPage />, { user });
  const table = await screen.findByRole("table", {
    name: "سجل طلبات الكاشير",
  });
  return table;
}

describe("orders list visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listOrders.mockResolvedValue(rows);
    api.getOrder.mockImplementation(async (id: string) => details[id]);
    api.getRefundedQuantities.mockResolvedValue([]);
    api.listExternalOrders.mockResolvedValue({
      data: [],
      pagination: {
        currentPage: 1,
        pageSize: 25,
        totalCount: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      totals: { count: 0, sales: "0.00", discounts: "0.00", pending: 0 },
    });
    api.getWasteCatalog.mockResolvedValue({
      items: [{ id: "i1", name: "حليب", stockUnit: "لتر" }],
      products: [],
      recipes: [],
    });
  });

  it("keeps cost and profit out of the cashier's list", async () => {
    const table = await openList(testCashier);

    expect(
      within(table).queryByRole("columnheader", { name: "التكلفة" }),
    ).toBeNull();
    expect(
      within(table).queryByRole("columnheader", { name: "الربح" }),
    ).toBeNull();
    expect(within(table).queryByText(formatMoney("60.00"))).toBeNull();
  });

  it("shows cost and profit to an admin", async () => {
    const table = await openList(testAdmin);

    expect(
      within(table).getByRole("columnheader", { name: "التكلفة" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "الربح" }),
    ).toBeInTheDocument();
  });

  it("labels each refund state on its own row", async () => {
    const table = await openList();

    const partial = within(table).getByRole("row", { name: /1002/ });
    const full = within(table).getByRole("row", { name: /1003/ });
    expect(within(partial).getByText("مرتجع جزئي")).toBeInTheDocument();
    expect(within(full).getByText("مرتجع بالكامل")).toBeInTheDocument();
  });

  it("marks an admin sale on the row", async () => {
    api.listOrders.mockResolvedValue([
      summary({ id: "o4", orderNumber: "1004", isAdminSale: true }),
    ]);
    const table = await openList();

    const row = within(table).getByRole("row", { name: /1004/ });
    expect(within(row).getByText("إداري")).toBeInTheDocument();
  });
});

describe("orders list actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listOrders.mockResolvedValue(rows);
    api.getOrder.mockImplementation(async (id: string) => details[id]);
    api.getRefundedQuantities.mockResolvedValue([]);
    api.listExternalOrders.mockResolvedValue({
      data: [],
      pagination: {
        currentPage: 1,
        pageSize: 25,
        totalCount: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      totals: { count: 0, sales: "0.00", discounts: "0.00", pending: 0 },
    });
    api.getWasteCatalog.mockResolvedValue({
      items: [{ id: "i1", name: "حليب", stockUnit: "لتر" }],
      products: [],
      recipes: [],
    });
  });

  it("offers refund on open and partly refunded rows, never on a full one", async () => {
    const table = await openList();

    expect(
      within(within(table).getByRole("row", { name: /1001/ })).getByRole(
        "button",
        { name: "مرتجع" },
      ),
    ).toBeInTheDocument();
    expect(
      within(within(table).getByRole("row", { name: /1002/ })).getByRole(
        "button",
        { name: "مرتجع" },
      ),
    ).toBeInTheDocument();
    expect(
      within(within(table).getByRole("row", { name: /1003/ })).queryByRole(
        "button",
        { name: "مرتجع" },
      ),
    ).toBeNull();
  });

  it.each(["1001", "1002"])("opens the refund dialog for order %s", async (number) => {
    const user = userEvent.setup();
    const table = await openList();

    await user.click(
      within(within(table).getByRole("row", { name: new RegExp(number) })).getByRole(
        "button",
        { name: "مرتجع" },
      ),
    );

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(new RegExp(`مرتجع الطلب ${number}`))).toBeInTheDocument();
  });

  it("records waste from the row and shows the refreshed list", async () => {
    const user = userEvent.setup();
    api.listOrders
      .mockResolvedValueOnce(rows)
      .mockResolvedValueOnce(
        rows.map((row) => ({ ...row, cashierName: "سارة" })),
      );
    api.createWaste.mockResolvedValue({ id: "w1" });
    const table = await openList();

    await user.click(
      within(within(table).getByRole("row", { name: /1001/ })).getByRole(
        "button",
        { name: "هالك" },
      ),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByPlaceholderText("اختر الصنف أو منتج الوصفة"),
    );
    await user.click(within(dialog).getByRole("option", { name: /حليب/ }));
    await user.type(within(dialog).getByLabelText("الكمية"), "1");
    await user.click(
      within(dialog).getByRole("button", { name: "تسجيل الهالك" }),
    );

    expect(api.createWaste).toHaveBeenCalledOnce();
    expect(api.listOrders).toHaveBeenCalledTimes(2);
    expect((await screen.findAllByText("سارة")).length).toBeGreaterThan(0);
  });

  it("prints the clicked row and forgets the old error on the next print", async () => {
    const user = userEvent.setup();
    api.getOrder.mockResolvedValue(detail({ id: "o2", orderNumber: "1002" }));
    api.printDocument
      .mockRejectedValueOnce("الطابعة غير متصلة")
      .mockResolvedValueOnce("printed");
    const table = await openList();

    const printButton = within(
      within(table).getByRole("row", { name: /1002/ }),
    ).getByRole("button", { name: "طباعة الطلب 1002" });

    await user.click(printButton);
    expect(api.getOrder).toHaveBeenCalledWith("o2");
    expect(
      await screen.findByText("الطابعة غير متصلة"),
    ).toBeInTheDocument();

    await user.click(printButton);

    expect(api.printDocument).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(screen.queryByText("الطابعة غير متصلة")).not.toBeInTheDocument(),
    );
  });
});

describe("online orders tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listOrders.mockResolvedValue([]);
    api.listExternalOrders.mockResolvedValue({
      data: [],
      pagination: {
        currentPage: 1,
        pageSize: 25,
        totalCount: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
      totals: { count: 0, sales: "0.00", discounts: "0.00", pending: 0 },
    });
  });

  it("switches to the online panel when its tab is chosen", async () => {
    const user = userEvent.setup();
    renderWithProviders(<OrdersPage />);

    await user.click(
      await screen.findByRole("tab", { name: "طلبات الأونلاين" }),
    );

    expect(
      screen.getByRole("tab", { name: "طلبات الأونلاين" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("tab", { name: "طلبات الكاشير" }),
    ).toHaveAttribute("aria-selected", "false");
  });

  it("asks for the next page and shows the server totals", async () => {
    const user = userEvent.setup();
    const first = {
      id: 1,
      customerName: "عميل",
      customerPhone: null,
      subtotal: "100.00",
      discountAmount: "0.00",
      totalAmount: "100.00",
      deliveryFee: "0.00",
      createdAt: "2026-08-17T19:30:00",
      orderStatus: "pending",
      paymentStatus: "unpaid",
      paymentMethod: "cash_on_delivery",
      orderType: "delivery",
      itemCount: 1,
    };
    api.listExternalOrders
      .mockResolvedValueOnce({
        data: [first],
        pagination: {
          currentPage: 1,
          pageSize: 25,
          totalCount: 30,
          totalPages: 2,
          hasNextPage: true,
          hasPreviousPage: false,
        },
        totals: { count: 30, sales: "120.00", discounts: "0.00", pending: 3 },
      })
      .mockResolvedValue({
        data: [{ ...first, id: 26, customerName: "عميل آخر" }],
        pagination: {
          currentPage: 2,
          pageSize: 25,
          totalCount: 30,
          totalPages: 2,
          hasNextPage: false,
          hasPreviousPage: true,
        },
        totals: { count: 30, sales: "120.00", discounts: "0.00", pending: 3 },
      });
    renderWithProviders(<OrdersPage />);

    expect(await screen.findByText(/١٢٠/)).toBeInTheDocument();
    await user.click(
      screen.getByRole("tab", { name: "طلبات الأونلاين" }),
    );
    const online = () => within(screen.getByRole("table", { name: "طلبات الأونلاين" }));
    expect(online().getByText("عميل")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "التالي" }));
    await waitFor(() => expect(online().getByText("عميل آخر")).toBeInTheDocument());
    expect(screen.queryByText("عميل")).toBeNull();

    expect(api.listExternalOrders).toHaveBeenLastCalledWith({
      search: "",
      day: "",
      page: 2,
      pageSize: 25,
    });
  });
});

