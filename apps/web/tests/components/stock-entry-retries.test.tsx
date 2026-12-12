import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { PurchaseInvoiceForm } from "../../src/components/purchases/purchase-invoice-form";
import { TransferFormModal } from "../../src/components/transfers/transfer-form-modal";

const api = vi.hoisted(() => ({
  purchase: vi.fn(),
  request: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("supplier=s1"),
  useRouter: () => ({ push: api.push }),
}));
vi.mock("@/services/suppliers-service", () => ({
  listSuppliers: async () => [{ id: "s1", name: "المورد", isActive: true }],
}));
vi.mock("@/services/items-service", () => ({
  listItems: async () => [
    { id: "i1", code: 101, name: "حليب", stockUnit: "لتر", type: "raw", isActive: true },
  ],
}));
vi.mock("@/services/categories-service", () => ({ listCategories: async () => [] }));
vi.mock("@/services/purchases-service", () => ({ createPurchase: api.purchase }));
vi.mock("@/services/transfers-service", () => ({ createTransferRequest: api.request }));

async function enterMilk() {
  const user = userEvent.setup();
  await user.click(await screen.findByPlaceholderText("اختر الصنف"));
  await user.click(await screen.findByRole("option", { name: /حليب/ }));
  await user.type(screen.getByRole("spinbutton", { name: /^الكمية/ }), "3");
  return user;
}

it("retries a purchase without receiving the same invoice twice", async () => {
  api.purchase.mockRejectedValueOnce(new Error("انقطع الاتصال")).mockResolvedValue({ id: "p1" });
  render(<PurchaseInvoiceForm />);
  const user = await enterMilk();
  await user.type(screen.getByLabelText("سعر الوحدة"), "25");
  const save = screen.getByRole("button", { name: "تأكيد وإضافة للمخزن" });
  await user.click(save);
  expect(await screen.findByText("انقطع الاتصال")).toBeInTheDocument();
  expect(api.push).not.toHaveBeenCalled();
  await user.click(save);
  await waitFor(() => expect(api.push).toHaveBeenCalledWith("/purchases/detail?id=p1"));
  const first = api.purchase.mock.calls[0][0];
  expect(first).toMatchObject({
    clientRequestId: expect.any(String), supplierId: "s1", paidAmount: 0,
    lines: [{ itemId: "i1", quantity: 3, unitMode: "stock", unitPrice: 25, toCafeQuantity: 0 }],
  });
  expect(api.purchase.mock.calls).toEqual([[first], [first]]);
});

it("reuses the transfer request ID after a lost response", async () => {
  api.request.mockRejectedValueOnce(new Error("انقطع الاتصال")).mockResolvedValue({ id: "r1" });
  const saved = vi.fn();
  render(
    <TransferFormModal mode="request" mainStock={[]} onSaved={saved} onClose={vi.fn()}
      items={[{
        itemId: "i1", code: 101, name: "حليب", stockUnit: "لتر", type: "raw",
        categoryId: "c1", categoryName: "مشروبات", isActive: true, quantity: "1.000",
        stockValue: "25.00", minimumLevel: "0", isLowStock: false, isNegativeStock: false,
      }]}
    />,
  );
  const user = await enterMilk();
  const save = screen.getByRole("button", { name: "إرسال الطلب" });
  await user.click(save);
  expect(await screen.findByText("انقطع الاتصال")).toBeInTheDocument();
  expect(saved).not.toHaveBeenCalled();
  await user.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  const first = api.request.mock.calls[0][0];
  expect(first).toEqual({
    clientRequestId: expect.any(String), notes: null, lines: [{ itemId: "i1", quantity: 3 }],
  });
  expect(api.request.mock.calls).toEqual([[first], [first]]);
});
