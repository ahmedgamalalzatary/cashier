import { describe, expect, it } from "vitest";
import {
  receiptAmount,
  receiptClock,
  receiptDate,
  receiptLineDetails,
  receiptQuantity,
  receiptTime,
} from "../../src/models/receipt-model";

// 02:15:09 in Cairo (UTC+2) on 11 December 2026.
const sold = new Date("2026-12-11T00:15:09.000Z");

describe("receipt formatting (the shop's paper receipts)", () => {
  it("prints the Cairo day as day/month/year", () => {
    expect(receiptDate(sold)).toBe("11/12/2026");
  });

  it("prints the Cairo time with seconds and AM/PM, like 2:15:09AM", () => {
    expect(receiptTime(sold)).toBe("2:15:09AM");
    expect(receiptTime(new Date("2026-12-11T12:05:00.000Z"))).toBe(
      "2:05:00PM",
    );
  });

  it("prints the order time as a 24-hour clock for the kitchen", () => {
    expect(receiptClock(sold)).toBe("02:15:09");
    expect(receiptClock(new Date("2026-12-11T12:05:00.000Z"))).toBe(
      "14:05:00",
    );
  });

  it("prints amounts and quantities with two decimals and plain digits", () => {
    expect(receiptAmount("100")).toBe("100.00");
    expect(receiptAmount("1234.5")).toBe("1,234.50");
    expect(receiptQuantity("1.000")).toBe("1.00");
    expect(receiptQuantity("2.500")).toBe("2.50");
  });

  it("lists a line's size and each extra under the product name", () => {
    expect(
      receiptLineDetails({
        sizeName: "كبير",
        modifiers: [
          { id: "a", optionName: "شوت إضافي", quantity: 1 },
          { id: "b", optionName: "صوص", quantity: 2 },
        ],
      }),
    ).toEqual(["كبير", "+ شوت إضافي", "+ صوص × 2"]);
    expect(receiptLineDetails({ sizeName: null, modifiers: [] })).toEqual([]);
  });
});
