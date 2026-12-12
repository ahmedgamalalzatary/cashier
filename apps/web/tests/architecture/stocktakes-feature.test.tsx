import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import StocktakesPage from "../../src/app/stocktakes/page";

const api = vi.hoisted(() => ({
  listStocktakes: vi.fn(),
  listCategories: vi.fn(),
  getMainWarehouseStock: vi.fn(),
  getCafeWarehouseStock: vi.fn(),
  startStocktake: vi.fn(),
  createManualAdjustment: vi.fn(),
}));

vi.mock("@/services/stocktakes-service", async (original) => ({
  ...(await original<typeof import("@/services/stocktakes-service")>()),
  listStocktakes: api.listStocktakes,
  startStocktake: api.startStocktake,
  createManualAdjustment: api.createManualAdjustment,
}));
vi.mock("@/services/categories-service", async (original) => ({
  ...(await original<typeof import("@/services/categories-service")>()),
  listCategories: api.listCategories,
}));
vi.mock("@/services/inventory-service", async (original) => ({
  ...(await original<typeof import("@/services/inventory-service")>()),
  getMainWarehouseStock: api.getMainWarehouseStock,
  getCafeWarehouseStock: api.getCafeWarehouseStock,
}));

const stockRow = {
  itemId: "i1",
  name: "قهوة",
  quantity: "10.000",
  stockUnit: "غرام",
};

const draft = {
  id: "s1",
  kind: "session",
  warehouse: "main",
  categoryId: null,
  status: "draft",
  note: null,
  createdBy: "u1",
  createdByName: "أحمد",
  createdAt: "2026-10-01T09:00:00",
  confirmedAt: null,
  lines: [],
};

describe("stocktakes feature", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listStocktakes.mockResolvedValue([]);
    api.listCategories.mockResolvedValue([]);
    api.getMainWarehouseStock.mockResolvedValue([stockRow]);
    api.getCafeWarehouseStock.mockResolvedValue([stockRow]);
    api.startStocktake.mockResolvedValue(draft);
    api.createManualAdjustment.mockResolvedValue({});
  });

  it("closes the start modal once the session is created", async () => {
    const user = userEvent.setup();
    render(<StocktakesPage />);

    await user.click(await screen.findByRole("button", { name: /جرد جديد/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /بدء الجرد/ }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.startStocktake).toHaveBeenCalledOnce();
  });

  it("closes the adjustment modal once it saves", async () => {
    const user = userEvent.setup();
    render(<StocktakesPage />);

    await user.click(
      await screen.findByRole("button", { name: /تسوية صنف/ }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByPlaceholderText("اختر الصنف"));
    await user.click(within(dialog).getByRole("option", { name: /قهوة/ }));
    await user.type(within(dialog).getByLabelText("الكمية الفعلية"), "5");
    await user.type(
      within(dialog).getByLabelText("سبب التسوية"),
      "جرد يدوي",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "حفظ التسوية" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.createManualAdjustment).toHaveBeenCalledWith({
      warehouse: "main",
      itemId: "i1",
      countedQuantity: 5,
      note: "جرد يدوي",
    });
  });

  it("reports a rejected start inside the start dialog", async () => {
    const user = userEvent.setup();
    api.startStocktake.mockRejectedValue(new Error("تعذر بدء الجرد"));
    render(<StocktakesPage />);

    await user.click(await screen.findByRole("button", { name: /جرد جديد/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /بدء الجرد/ }));

    expect(
      await within(dialog).findByText("تعذر بدء الجرد"),
    ).toBeInTheDocument();
  });

  it("reports a rejected adjustment inside the adjustment dialog", async () => {
    const user = userEvent.setup();
    api.createManualAdjustment.mockRejectedValue(
      new Error("تعذر حفظ التسوية"),
    );
    render(<StocktakesPage />);

    await user.click(
      await screen.findByRole("button", { name: /تسوية صنف/ }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByPlaceholderText("اختر الصنف"));
    await user.click(within(dialog).getByRole("option", { name: /قهوة/ }));
    await user.type(within(dialog).getByLabelText("الكمية الفعلية"), "5");
    await user.type(
      within(dialog).getByLabelText("سبب التسوية"),
      "جرد يدوي",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "حفظ التسوية" }),
    );

    expect(
      await within(dialog).findByText("تعذر حفظ التسوية"),
    ).toBeInTheDocument();
  });
});
