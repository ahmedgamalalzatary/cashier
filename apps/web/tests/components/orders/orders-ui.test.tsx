import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ExternalOrderSummary } from "@cashier/shared";
import { ExternalOrdersPanelView } from "../../../src/components/orders/external-orders-panel";

const order = {
  id: 17,
  customerName: "عميل تجريبي",
  customerPhone: "01000000000",
  subtotal: "100.00",
  discountAmount: "5.00",
  totalAmount: "95.00",
  deliveryFee: "10.00",
  createdAt: "2026-08-17T19:30:00",
  orderStatus: "pending",
  paymentStatus: "unpaid",
  paymentMethod: "cash_on_delivery",
  orderType: "delivery",
  itemCount: 2,
} satisfies ExternalOrderSummary;

function view(
  overrides: Partial<Parameters<typeof ExternalOrdersPanelView>[0]> = {},
) {
  return render(
    <ExternalOrdersPanelView
      orders={[]}
      loading={false}
      error=""
      query=""
      day=""
      onQueryChange={vi.fn()}
      onDayChange={vi.fn()}
      {...overrides}
    />,
  );
}

describe("orders UI", () => {
  it("shows the online loading state", () => {
    view({ loading: true });
    expect(screen.getByText("جارِ تحميل طلبات الأونلاين…")).toBeInTheDocument();
  });

  it("shows an online failure without claiming the list is empty", () => {
    view({ error: "الخدمة غير متاحة" });

    expect(screen.getByRole("alert")).toHaveTextContent("الخدمة غير متاحة");
    expect(screen.queryByText("لا توجد طلبات أونلاين بعد")).toBeNull();
  });

  it("uses the filtered empty message when the server returns no matches", () => {
    view({ query: "missing" });

    expect(
      screen.getByText("لا توجد طلبات تطابق عوامل التصفية الحالية."),
    ).toBeInTheDocument();
    expect(screen.queryByText("لا توجد طلبات أونلاين بعد")).toBeNull();
  });

  it("says the list is empty before any filter is applied", () => {
    view();
    expect(screen.getByText("لا توجد طلبات أونلاين بعد")).toBeInTheDocument();
  });

  it("renders successful online order rows", () => {
    view({ orders: [order] });

    const table = screen.getByRole("table", { name: "طلبات الأونلاين" });
    const row = within(table).getByText("عميل تجريبي").closest("tr");
    expect(row).toHaveTextContent("قيد التنفيذ");
    expect(row).toHaveTextContent(/٩٥/);
  });

  it("shows the customer name only, without the phone", () => {
    view({ orders: [order] });
    expect(screen.queryByText("01000000000")).toBeNull();
  });

  it("offers a print for each online order", () => {
    view({ orders: [order] });

    const table = screen.getByRole("table", { name: "طلبات الأونلاين" });
    expect(
      within(table).getByRole("button", { name: "طباعة الطلب 17" }),
    ).toBeInTheDocument();
  });
});
