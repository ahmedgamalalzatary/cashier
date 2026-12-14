import { render, screen, within } from "@testing-library/react";
import { testId } from "@cashier/shared/test-support";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OrderDetail } from "@cashier/shared";
import {
  CustomerReceipt,
  KitchenTicket,
} from "../../../src/components/pos/order-receipt";

const order: OrderDetail = {
  id: testId(1),
  orderNumber: "POS-20261211-ABC12345",
  cashierId: testId(2),
  cashierName: "سارة",
  shiftId: testId(5),
  shiftNumber: 110649,
  shiftOrderNumber: 132,
  kitchenNote: null,
  subtotal: "105.00",
  discountType: null,
  discountValue: null,
  discountAmount: "0.00",
  total: "105.00",
  cashReceived: "200.00",
  changeAmount: "95.00",
  totalCost: "20.00",
  isNegativeStock: false,
  isAdminSale: false,
  refundedAmount: "0.00",
  refundStatus: "none",
  // 02:15:09 in Cairo on 11 December 2026
  createdAt: "2026-12-11T00:15:09.000Z",
  refunds: [],
  lines: [
    {
      id: testId(3),
      type: "external_product",
      recipeId: null,
      recipeSizeId: null,
      itemId: null,
      externalProductId: 5,
      externalSizeId: 6,
      productName: "لاتيه",
      sizeName: "كبير",
      quantity: "2.000",
      unitPrice: "40.00",
      lineSubtotal: "80.00",
      totalCost: "20.00",
      hasStockDeficit: false,
      note: null,
      refundedQuantity: "0.000",
      modifiers: [
        {
          id: testId(1),
          externalModifierGroupId: 10,
          externalModifierOptionId: 11,
          groupName: "إضافات",
          optionName: "شوت إضافي",
          quantity: 1,
          unitExtraPrice: "5.00",
        },
      ],
      allocations: [],
    },
    {
      id: testId(4),
      type: "item",
      recipeId: null,
      recipeSizeId: null,
      itemId: testId(8),
      externalProductId: null,
      externalSizeId: null,
      productName: "مياه",
      sizeName: null,
      quantity: "2.500",
      unitPrice: "10.00",
      lineSubtotal: "25.00",
      totalCost: "12.00",
      hasStockDeficit: false,
      note: null,
      refundedQuantity: "0.000",
      modifiers: [],
      allocations: [],
    },
  ],
};

// Printed a minute after the sale.
const printedAt = new Date("2026-12-11T00:16:30.000Z");

describe("customer receipt", () => {
  const html = renderToStaticMarkup(
    <CustomerReceipt order={order} printedAt={printedAt} />,
  );

  it("is labelled for screen readers with the order number", () => {
    expect(html).toContain('aria-label="إيصال العميل 132"');
  });

  it("includes the print date and time", () => {
    expect(html).toContain("11/12/2026");
    expect(html).toContain("2:16:30AM");
  });

  it("shows the shift number and the order number within the shift", () => {
    expect(html).toContain("وردية");
    expect(html).toContain("110649");
    expect(html).toContain("رقم الاوردر");
    expect(html).toContain(">132<");
  });

  it("marks itself as the customer's copy", () => {
    expect(html).toContain("مستند خاص بالعميل فقط");
  });

  it("keeps the quantities, prices and amounts with their own product", () => {
    render(<CustomerReceipt order={order} printedAt={printedAt} />);
    const table = within(screen.getByRole("table"));
    expect(table.getAllByRole("columnheader").map((cell) => cell.textContent))
      .toEqual(["الصنف", "كمية", "سعر", "إجمالي"]);
    for (const [name, values] of [
      [/لاتيه/, ["2.00", "40.00", "80.00"]],
      [/مياه/, ["2.50", "10.00", "25.00"]],
    ] as const) {
      const row = table.getByRole("row", { name });
      expect(within(row).getAllByRole("cell").slice(1).map((cell) => cell.textContent))
        .toEqual(values);
    }
    expect(table.getByRole("row", { name: /لاتيه/ })).toHaveTextContent("شوت إضافي");
    expect(screen.getByText("105.00")).toBeInTheDocument();
    expect(screen.getByLabelText("رمز QR")).toBeInTheDocument();
  });

  it("shows the discount only when the order has one", () => {
    expect(html).not.toContain("الخصم");
    const discounted = renderToStaticMarkup(
      <CustomerReceipt
        order={{
          ...order,
          discountType: "fixed",
          discountValue: "5.00",
          discountAmount: "5.00",
          total: "100.00",
        }}
        printedAt={printedAt}
      />,
    );
    expect(discounted).toContain("الإجمالي قبل الخصم");
    expect(discounted).toContain("الخصم");
    expect(discounted).toContain("5.00");
    expect(discounted).toContain("100.00");
  });

  it("shows a dash for the numbers of an admin sale, which has no shift", () => {
    const admin = renderToStaticMarkup(
      <CustomerReceipt
        order={{
          ...order,
          shiftId: null,
          shiftNumber: null,
          shiftOrderNumber: null,
          isAdminSale: true,
        }}
        printedAt={printedAt}
      />,
    );
    expect(admin).not.toContain("110649");
    expect(admin).toContain("—");
  });

  it("renders the last row of a 100-line order", () => {
    const lines = Array.from({ length: 100 }, (_, index) => ({
      ...order.lines[1],
      id: testId(index + 100),
      productName: `منتج-${index + 1}`,
    }));
    expect(
      renderToStaticMarkup(
        <CustomerReceipt order={{ ...order, lines }} printedAt={printedAt} />,
      ),
    ).toContain("منتج-100");
  });
});

describe("kitchen ticket (تجهيز)", () => {
  const html = renderToStaticMarkup(
    <KitchenTicket order={order} printedAt={printedAt} />,
  );

  it("is labelled for screen readers with the order number", () => {
    expect(html).toContain('aria-label="تذكرة التجهيز 132"');
  });

  it("is titled for preparation and marks the take-away point", () => {
    expect(html).toContain("تجهيز");
    expect(html).toContain("نقطة التجهيز");
    expect(html).toContain("تيك أواي");
    expect(html).toContain("11/12/2026");
    expect(html).toContain("2:16:30AM");
  });

  it("has a customer name line, the order time and the order number", () => {
    expect(html).toContain("اسم العميل");
    expect(html).toContain("وقت طلب الأوردر");
    expect(html).toContain("02:15:09");
    expect(html).toContain("رقم الاوردر");
    expect(html).toContain(">132<");
  });

  it("shows the ticket number, shift and cashier", () => {
    expect(html).toContain("رقم البون");
    expect(html).toContain("POS-20261211-ABC12345");
    expect(html).toContain("وردية");
    expect(html).toContain("110649");
    expect(html).toContain("اسم الكاشير");
    expect(html).toContain("سارة");
  });

  it("lists the products and the grand total", () => {
    for (const header of ["الصنف", "كمية", "سعر", "إجمالي"])
      expect(html).toContain(header);
    expect(html).toContain("لاتيه");
    expect(html).toContain("+ شوت إضافي");
    expect(html).toContain("مياه");
    expect(html).toContain("الإجمالي العام");
    expect(html).toContain("105.00");
  });

  it("prints the kitchen note only when the order has one", () => {
    expect(html).not.toContain("ملاحظة");
    const noted = renderToStaticMarkup(
      <KitchenTicket
        order={{ ...order, kitchenNote: "بدون سكر" }}
        printedAt={printedAt}
      />,
    );
    expect(noted).toContain("ملاحظة");
    expect(noted).toContain("بدون سكر");
  });
});

describe("kitchen note privacy", () => {
  it("never prints the kitchen note on the customer receipt", () => {
    const html = renderToStaticMarkup(
      <CustomerReceipt
        order={{ ...order, kitchenNote: "بدون سكر" }}
        printedAt={printedAt}
      />,
    );
    expect(html).not.toContain("بدون سكر");
    expect(html).not.toContain("ملاحظة");
  });
});

describe("line notes", () => {
  const noted = {
    ...order,
    lines: order.lines.map((line, index) =>
      index === 0 ? { ...line, note: "بدون سكر · ثلج زيادة" } : line,
    ),
  };

  it("prints each line's note under that line on the kitchen ticket", () => {
    const html = renderToStaticMarkup(
      <KitchenTicket order={noted} printedAt={printedAt} />,
    );
    expect(html).toContain("بدون سكر · ثلج زيادة");
    // inside the item's own row, not as a separate block after the table
    const firstRow = html.slice(
      html.indexOf(order.lines[0]!.productName),
      html.indexOf("</tr>", html.indexOf(order.lines[0]!.productName)),
    );
    expect(firstRow).toContain("بدون سكر · ثلج زيادة");
  });

  it("never prints line notes on the customer receipt", () => {
    const html = renderToStaticMarkup(
      <CustomerReceipt order={noted} printedAt={printedAt} />,
    );
    expect(html).not.toContain("بدون سكر");
  });
});
