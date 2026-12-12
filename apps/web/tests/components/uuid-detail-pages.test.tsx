import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "react";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import type { TransferDetail } from "@cashier/shared";
import OrderPage from "../../src/app/orders/detail/page";
import PurchasePage from "../../src/app/purchases/detail/page";
import SupplierPage from "../../src/app/suppliers/statement/page";
import TransferPage from "../../src/app/transfers/detail/page";
import PreparationPage from "../../src/app/recipes/preparations/detail/page";
import { getOrder } from "../../src/services/orders-service";
import { getPurchase } from "../../src/services/purchases-service";
import { getSupplierStatement } from "../../src/services/suppliers-service";
import { getTransfer } from "../../src/services/transfers-service";
import { getPreparation } from "../../src/services/recipes-service";

const nav = vi.hoisted(() => ({ id: null as string | null }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.id ? `id=${nav.id}` : ""),
  usePathname: () => "/detail",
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
  getOrder: vi.fn(),
}));
vi.mock("@/services/purchases-service", async (original) => ({
  ...(await original<typeof import("@/services/purchases-service")>()),
  getPurchase: vi.fn(),
}));
vi.mock("@/services/suppliers-service", async (original) => ({
  ...(await original<typeof import("@/services/suppliers-service")>()),
  getSupplierStatement: vi.fn(),
}));
vi.mock("@/services/transfers-service", async (original) => ({
  ...(await original<typeof import("@/services/transfers-service")>()),
  getTransfer: vi.fn(),
}));
vi.mock("@/services/recipes-service", async (original) => ({
  ...(await original<typeof import("@/services/recipes-service")>()),
  getPreparation: vi.fn(),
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

const cases = [
  { name: "order", Page: OrderPage, request: getOrder },
  { name: "purchase", Page: PurchasePage, request: getPurchase },
  { name: "supplier", Page: SupplierPage, request: getSupplierStatement },
  { name: "transfer", Page: TransferPage, request: getTransfer },
  { name: "preparation", Page: PreparationPage, request: getPreparation },
] as unknown as Array<{
  name: string;
  Page: ComponentType;
  request: ReturnType<typeof vi.fn>;
}>;

const id = "019a1234-5678-7000-8000-000000000301";

beforeEach(() => {
  nav.id = null;
  vi.clearAllMocks();
  for (const { request } of cases)
    vi.mocked(request).mockReturnValue(new Promise<never>(() => {}));
});

afterEach(() => vi.clearAllMocks());

describe("transfer detail costs", () => {
  const transfer: TransferDetail = {
    id: "019a1234-5678-7000-8000-000000000401",
    requestId: null,
    createdBy: "u1",
    approvedBy: "u2",
    createdByName: "أحمد",
    approvedByName: "مدير",
    requestCreatedAt: null,
    requestReviewedAt: null,
    createdAt: "2026-10-15T14:00:00",
    notes: "ملاحظة",
    isNegativeStock: false,
    totalCost: "120.00",
    lines: [
      {
        id: "019a1234-5678-7000-8000-000000000402",
        itemId: "i1",
        itemCode: 1,
        itemName: "حليب",
        quantity: "3.000",
        stockUnit: "لتر",
        unitCost: "40.00",
        lineCost: "120.00",
        sourceBatchId: "019a1234-5678-7000-8000-000000000403",
        cafeBatchId: "019a1234-5678-7000-8000-000000000404",
      },
    ],
  };

  beforeEach(() => {
    nav.id = transfer.id;
    vi.mocked(getTransfer).mockResolvedValue(transfer);
  });

  it("hides unit cost, line cost and the FIFO total from a cashier", async () => {
    renderWithProviders(<TransferPage />, { user: testCashier });

    expect(await screen.findByRole("row", { name: /حليب.*000403/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("columnheader", { name: "تكلفة الوحدة" }),
    ).toBeNull();
    expect(screen.queryByText(/إجمالي تكلفة التحويل/)).toBeNull();
    expect(screen.queryByText(/٤٠٫٠٠|١٢٠٫٠٠/)).toBeNull();
  });

  it("shows unit cost, line cost and the FIFO total to an admin", async () => {
    renderWithProviders(<TransferPage />, { user: testAdmin });

    expect(await screen.findByRole("row", { name: /حليب.*000403/ })).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "تكلفة الوحدة" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/إجمالي تكلفة التحويل/)).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: /٤٠٫٠٠/ })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: /١٢٠٫٠٠/ })).toBeInTheDocument();
  });
});

describe.each(cases)("$name detail UUID navigation", ({ Page, request }) => {
  it("passes the query UUID unchanged to the service", async () => {
    nav.id = id;
    renderWithProviders(<Page />, { user: testAdmin });

    await waitFor(() => expect(request).toHaveBeenCalledWith(id));
  });

  it("shows an error without requesting a fabricated ID when the query is absent", async () => {
    renderWithProviders(<Page />, { user: testAdmin });

    expect(
      await screen.findByRole("alert"),
    ).toHaveTextContent("لم يتم تحديد السجل");
    expect(request).not.toHaveBeenCalled();
  });
});
