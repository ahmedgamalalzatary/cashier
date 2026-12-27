import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail, OrderSummary } from "@cashier/shared";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import PosPage from "../../../src/app/pos/page";
import { shiftFixture } from "../../fixtures/shift";

const api = vi.hoisted(() => ({
  listCatalog: vi.fn(),
  listOrders: vi.fn(),
  createOrder: vi.fn(),
  getOrder: vi.fn(),
  getCurrentShift: vi.fn(),
  getCafeWarehouseStock: vi.fn(),
  printDocument: vi.fn(),
  printed: [] as string[],
}));

const catalog = {
  products: [],
  categories: [],
  stale: false,
  lastSuccessfulSyncAt: null,
  syncError: null,
  localCategories: [],
  localProducts: [
    {
      id: "00000000-0000-7000-8000-000000000009",
      name: "تركي سنجل",
      categoryId: null,
      sellingPrice: "35.00",
      stockUnit: "فنجان",
    },
  ],
};

const savedOrder: OrderDetail = {
  id: "o1",
  orderNumber: "1001",
  cashierId: "c1",
  cashierName: "أحمد",
  shiftId: null,
  shiftNumber: 1,
  shiftOrderNumber: 1,
  kitchenNote: "بدون سكر",
  subtotal: "35.00",
  discountType: null,
  discountValue: null,
  discountAmount: "0.00",
  total: "35.00",
  cashReceived: "50.00",
  changeAmount: "15.00",
  totalCost: "20.00",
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
      itemId: "00000000-0000-7000-8000-000000000009",
      externalProductId: null,
      externalSizeId: null,
      productName: "تركي سنجل",
      sizeName: null,
      quantity: "1",
      unitPrice: "35.00",
      lineSubtotal: "35.00",
      totalCost: "20.00",
      hasStockDeficit: false,
      note: null,
      refundedQuantity: "0.000",
      modifiers: [],
      allocations: [],
    },
  ],
};

const savedSummary = savedOrder as OrderSummary;

vi.mock("@/services/orders-service", async (original) => ({
  ...(await original<typeof import("@/services/orders-service")>()),
  listCatalog: api.listCatalog,
  listOrders: api.listOrders,
  createOrder: api.createOrder,
  getOrder: api.getOrder,
}));
vi.mock("@/services/shifts-service", async (original) => ({
  ...(await original<typeof import("@/services/shifts-service")>()),
  getCurrentShift: api.getCurrentShift,
}));
vi.mock("@/services/inventory-service", async (original) => ({
  ...(await original<typeof import("@/services/inventory-service")>()),
  getCafeWarehouseStock: api.getCafeWarehouseStock,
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
vi.mock("@/services/note-presets-service", () => ({
  listNotePresets: vi.fn(async () => [
    { id: "n1", text: "بدون سكر", isActive: true, createdAt: "2026-12-14T10:00:00" },
    { id: "n2", text: "قديمة", isActive: false, createdAt: "2026-12-14T10:00:00" },
  ]),
  createNotePreset: vi.fn(),
  updateNotePreset: vi.fn(),
}));

/** Gives the cart's only line the ready-made "بدون سكر" note. */
async function noteTheLine(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "ملاحظة تركي سنجل" }));
  const presets = screen.getByRole("group", { name: "ملاحظات جاهزة" });
  // only the active ready-made notes are offered
  expect(within(presets).queryByRole("button", { name: "قديمة" })).not.toBeInTheDocument();
  await user.click(within(presets).getByRole("button", { name: "بدون سكر" }));
  await user.click(screen.getByRole("button", { name: "تم" }));
}

async function sellOne() {
  const userEventApi = userEvent.setup();
  await screen.findByText("تركي سنجل");
  await userEventApi.click(screen.getByText("تركي سنجل"));
  await noteTheLine(userEventApi);
  await userEventApi.type(screen.getByLabelText("النقد المستلم"), "50");
  await userEventApi.click(
    screen.getByRole("button", { name: "إتمام البيع" }),
  );
  return userEventApi;
}

describe("POS checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.printed.length = 0;
    api.listCatalog.mockResolvedValue(catalog);
    api.listOrders.mockResolvedValue([]);
    api.createOrder.mockResolvedValue(savedOrder);
    api.getOrder.mockResolvedValue(savedOrder);
    api.getCurrentShift.mockResolvedValue(null);
    api.getCafeWarehouseStock.mockResolvedValue([]);
    api.printDocument.mockImplementation(async () => {
      const slip = screen.getByRole("article", { name: /إيصال العميل|تذكرة التجهيز/ });
      api.printed.push(slip.getAttribute("aria-label")!);
      // the desktop receipt print resolves once the printer has the job
      return "printed";
    });
  });

  it("saves the sale with its note and prints the customer slip before the kitchen ticket", async () => {
    renderWithProviders(<PosPage />, { user: testAdmin });

    await sellOne();

    await waitFor(() => expect(api.createOrder).toHaveBeenCalledOnce());
    const payload = api.createOrder.mock.calls[0][0];
    expect(payload).toMatchObject({ cashReceived: 50 });
    expect(payload).not.toHaveProperty("kitchenNote");
    // one product, one unit, its own id and its own note, no phantom extras
    expect(payload.lines).toEqual([
      {
        type: "item",
        itemId: catalog.localProducts[0]!.id,
        quantity: 1,
        note: "بدون سكر",
      },
    ]);

    await waitFor(() => expect(api.printed).toHaveLength(2));
    expect(api.printed[0]).toMatch(/إيصال العميل/);
    expect(api.printed[1]).toMatch(/تذكرة التجهيز/);
  });

  it("sells a recipe with none ready without calling it sold out", async () => {
    const [plain] = catalog.localProducts;
    api.listCatalog.mockResolvedValue({
      ...catalog,
      localProducts: [
        { ...plain!, id: "cake", name: "كيكة", fromRecipe: true },
        { ...plain!, id: "cola", name: "كولا" },
      ],
    });
    const none = { quantity: "0.000", stockUnit: "قطعة", isLowStock: false };
    api.getCafeWarehouseStock.mockResolvedValue([
      { ...none, itemId: "cake" },
      { ...none, itemId: "cola" },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<PosPage />, { user: testAdmin });

    const cake = await screen.findByRole("button", { name: /كيكة/ });
    const cola = screen.getByRole("button", { name: /كولا/ });
    expect(await within(cola).findByText("نفد من الكافيه")).toBeInTheDocument();
    expect(within(cake).queryByText("نفد من الكافيه")).not.toBeInTheDocument();
    expect(within(cake).getByText(/الجاهز/)).toBeInTheDocument();

    await user.click(cake);
    await user.type(screen.getByLabelText("النقد المستلم"), "50");
    await user.click(screen.getByRole("button", { name: "إتمام البيع" }));
    await waitFor(() => expect(api.createOrder).toHaveBeenCalledOnce());
    expect(api.createOrder.mock.calls[0]![0].lines).toEqual([
      { type: "item", itemId: "cake", quantity: 1 },
    ]);
  });

  it("reuses the request id when the same sale is retried", async () => {
    api.createOrder.mockRejectedValueOnce(new Error("انقطع الاتصال"));
    renderWithProviders(<PosPage />, { user: testAdmin });

    const user = await sellOne();
    await waitFor(() => expect(api.createOrder).toHaveBeenCalledOnce());

    await user.click(screen.getByRole("button", { name: "إتمام البيع" }));
    await waitFor(() => expect(api.createOrder).toHaveBeenCalledTimes(2));

    const [first, retry] = api.createOrder.mock.calls;
    expect(retry![0].clientRequestId).toBe(first![0].clientRequestId);
  });

  it("uses a new request id for an identical sale after a successful one", async () => {
    renderWithProviders(<PosPage />, { user: testAdmin });

    const user = await sellOne();
    await waitFor(() => expect(api.createOrder).toHaveBeenCalledOnce());

    // the same cart, note and cash again: a new sale, not the old retry
    await user.click(screen.getByText("تركي سنجل"));
    await noteTheLine(user);
    await user.type(screen.getByLabelText("النقد المستلم"), "50");
    await user.click(screen.getByRole("button", { name: "إتمام البيع" }));
    await waitFor(() => expect(api.createOrder).toHaveBeenCalledTimes(2));

    const [first, second] = api.createOrder.mock.calls;
    expect(second![0].clientRequestId).not.toBe(first![0].clientRequestId);
  });

  it("accepts a cashier sale once while the payment is in flight", async () => {
    api.getCurrentShift.mockResolvedValue(
      shiftFixture({ status: "open", cashierUserId: testCashier.id }),
    );
    let finish!: (order: OrderDetail) => void;
    api.createOrder.mockReturnValueOnce(new Promise<OrderDetail>((resolve) => {
      finish = resolve;
    }));
    renderWithProviders(<PosPage />, { user: testCashier });
    const user = await sellOne();
    const submit = screen.getByRole("button", { name: "جارِ الحفظ…" });
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(api.createOrder).toHaveBeenCalledOnce();
    expect(api.printDocument).not.toHaveBeenCalled();
    finish(savedOrder);
    await waitFor(() => expect(api.printed).toHaveLength(2));
    expect(api.createOrder).toHaveBeenCalledOnce();
    // the cart, notes included, is cleared for the next customer
    expect(screen.getByText("الطلب فارغ")).toBeInTheDocument();
  });

  it("blocks checkout when the cashier's shift closed while the cart was open", async () => {
    api.getCurrentShift.mockResolvedValue(
      shiftFixture({
        status: "open",
        cashierUserId: testCashier.id,
        cashierName: testCashier.name,
      }),
    );
    renderWithProviders(<PosPage />, { user: testCashier });
    await screen.findByText("تركي سنجل");

    api.getCurrentShift.mockResolvedValue(null);
    await sellOne();

    expect(
      await screen.findByText(
        "تغيرت حالة الوردية — تحقق منها قبل إتمام البيع",
      ),
    ).toBeInTheDocument();
    expect(api.createOrder).not.toHaveBeenCalled();
  });

  it("keeps the sale when the customer print fails, and reprints without a second order", async () => {
    api.printDocument
      .mockRejectedValueOnce("الطابعة غير متصلة")
      .mockResolvedValue("printed");
    api.listOrders.mockResolvedValueOnce([]).mockResolvedValue([savedSummary]);
    renderWithProviders(<PosPage />, { user: testAdmin });

    const user = await sellOne();

    expect(await screen.findByText("الطابعة غير متصلة")).toBeInTheDocument();
    expect(api.createOrder).toHaveBeenCalledOnce();
    expect(api.printDocument).toHaveBeenCalledOnce();

    await user.click(
      await screen.findByRole("button", { name: /1001/ }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "طباعة إيصال العميل" }),
    );

    await waitFor(() => expect(api.printDocument).toHaveBeenCalledTimes(2));
    expect(api.createOrder).toHaveBeenCalledOnce();
  });

  it("says the catalog has never synced instead of formatting a missing timestamp", async () => {
    api.listCatalog.mockResolvedValue({
      ...catalog,
      stale: true,
      lastSuccessfulSyncAt: null,
    });
    renderWithProviders(<PosPage />, { user: testAdmin });

    expect(
      await screen.findByText(/لم تتم المزامنة بعد/),
    ).toBeInTheDocument();
  });
});

describe("POS shift polling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    api.listCatalog.mockResolvedValue(catalog);
    api.listOrders.mockResolvedValue([]);
    api.getCurrentShift.mockResolvedValue(null);
    api.getCafeWarehouseStock.mockResolvedValue([]);
    api.printDocument.mockResolvedValue("printed");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("checks the shift every 30 seconds and when the window regains focus", async () => {
    renderWithProviders(<PosPage />, { user: testAdmin });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const afterLoad = api.getCurrentShift.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    const afterPoll = api.getCurrentShift.mock.calls.length;
    expect(afterPoll).toBeGreaterThan(afterLoad);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(api.getCurrentShift.mock.calls.length).toBeGreaterThan(afterPoll);
  });
});
