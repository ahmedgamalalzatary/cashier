import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderWithProviders,
  testAdmin,
} from "@cashier/web-core/test-support";
import { WasteEntryForm } from "../../../src/components/waste/waste-entry-form";
import { createWaste } from "../../../src/services/waste-service";

const service = vi.hoisted(() => ({
  getWasteCatalog: vi.fn(),
}));

vi.mock("@/services/waste-service", async (original) => ({
  ...(await original<typeof import("@/services/waste-service")>()),
  getWasteCatalog: service.getWasteCatalog,
  createWaste: vi.fn(),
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

const catalog = {
  items: [
    { id: "i1", name: "قهوة", stockUnit: "غرام" },
    { id: "i2", name: "حليب", stockUnit: "لتر" },
  ],
  recipes: [],
  products: [],
};

async function fillOneEntry() {
  const user = userEvent.setup();
  await user.click(
    await screen.findByPlaceholderText("اختر الصنف أو منتج الوصفة"),
  );
  await user.click(screen.getByRole("option", { name: /قهوة/ }));
  await user.type(screen.getByLabelText("الكمية"), "1");
  return user;
}

describe("waste entry form presets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.getWasteCatalog.mockResolvedValue(catalog);
  });

  it("limits the target list to the allowed keys", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <WasteEntryForm onSaved={vi.fn()} allowedTargetKeys={["item:i1"]} />,
      { user: testAdmin },
    );

    await user.click(
      await screen.findByPlaceholderText("اختر الصنف أو منتج الوصفة"),
    );

    expect(
      screen.getByRole("option", { name: /قهوة/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /حليب/ })).toBeNull();
  });

  it("locks the warehouse to the preset instead of offering a choice", async () => {
    renderWithProviders(<WasteEntryForm onSaved={vi.fn()} presetWarehouse="cafe" />, {
      user: testAdmin,
    });

    await screen.findByPlaceholderText("اختر الصنف أو منتج الوصفة");
    expect(screen.queryByLabelText("المخزن")).toBeNull();
  });

  it("offers the warehouse to an admin when no preset is given", async () => {
    renderWithProviders(<WasteEntryForm onSaved={vi.fn()} />, {
      user: testAdmin,
    });

    expect(await screen.findByLabelText("المخزن")).toBeInTheDocument();
  });

  it("reuses the same request id across retries and starts a new one after a save", async () => {
    const onSaved = vi.fn();
    vi.mocked(createWaste)
      .mockRejectedValueOnce(new Error("تعذر تسجيل الهالك"))
      .mockResolvedValue({ id: "w1" } as never);
    renderWithProviders(<WasteEntryForm onSaved={onSaved} />, {
      user: testAdmin,
    });

    const user = await fillOneEntry();
    await user.click(screen.getByRole("button", { name: "تسجيل الهالك" }));
    await screen.findByText("تعذر تسجيل الهالك");
    const firstId = vi.mocked(createWaste).mock.calls[0][0].clientRequestId;

    await user.click(screen.getByRole("button", { name: "تسجيل الهالك" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    const retryId = vi.mocked(createWaste).mock.calls[1][0].clientRequestId;
    expect(retryId).toBe(firstId);
    // the retry carries the entry that was asked for, not a scaled one
    expect(vi.mocked(createWaste).mock.calls[1]![0]).toMatchObject({
      warehouse: "cafe",
      target: { type: "item", itemId: "i1" },
      quantity: 1,
      reason: "damaged",
      note: null,
    });

    await fillOneEntry();
    await user.click(screen.getByRole("button", { name: "تسجيل الهالك" }));
    await waitFor(() => expect(createWaste).toHaveBeenCalledTimes(3));
    const nextId = vi.mocked(createWaste).mock.calls[2][0].clientRequestId;
    expect(nextId).not.toBe(firstId);
  });
});
