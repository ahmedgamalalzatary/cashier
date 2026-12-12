import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail } from "@cashier/shared";
import { OrderPrintButton } from "../../../src/components/orders/order-print-button";
import { getOrder } from "../../../src/services/orders-service";

vi.mock("@/services/orders-service", () => ({ getOrder: vi.fn() }));

const order = {
  id: "o1",
  orderNumber: "55",
} as unknown as OrderDetail;

describe("printing a receipt from an order row", () => {
  beforeEach(() => vi.clearAllMocks());

  it("carries a per-row print icon", () => {
    render(
      <OrderPrintButton
        orderId="o1"
        orderNumber="55"
        onFail={vi.fn()}
        onOrder={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "طباعة الطلب 55" }),
    ).toBeInTheDocument();
  });

  it("hands the loaded order to the list for printing", async () => {
    const user = userEvent.setup();
    vi.mocked(getOrder).mockResolvedValue(order);
    const onOrder = vi.fn();
    render(
      <OrderPrintButton
        orderId="o1"
        orderNumber="55"
        onFail={vi.fn()}
        onOrder={onOrder}
      />,
    );

    await user.click(screen.getByRole("button", { name: "طباعة الطلب 55" }));

    expect(getOrder).toHaveBeenCalledExactlyOnceWith("o1");
    expect(onOrder).toHaveBeenCalledExactlyOnceWith(order);
  });

  it("reports a load failure to the page banner", async () => {
    const user = userEvent.setup();
    vi.mocked(getOrder).mockRejectedValue(new Error("تعذر تحميل الطلب"));
    const onFail = vi.fn();
    render(
      <OrderPrintButton
        orderId="o1"
        orderNumber="55"
        onFail={onFail}
        onOrder={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "طباعة الطلب 55" }));

    expect(onFail).toHaveBeenCalledWith("تعذر تحميل الطلب");
  });

  it("cannot be pressed again while the order is loading", async () => {
    const user = userEvent.setup();
    let finish: (value: OrderDetail) => void = () => undefined;
    vi.mocked(getOrder).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const onOrder = vi.fn();
    render(
      <OrderPrintButton
        orderId="o1"
        orderNumber="55"
        onFail={vi.fn()}
        onOrder={onOrder}
      />,
    );

    const button = screen.getByRole("button", { name: "طباعة الطلب 55" });
    await user.click(button);
    expect(button).toBeDisabled();
    await user.click(button);
    expect(getOrder).toHaveBeenCalledOnce();

    finish(order);
    await waitFor(() => expect(onOrder).toHaveBeenCalledOnce());
    expect(button).toBeEnabled();
  });
});
