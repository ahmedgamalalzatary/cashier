// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  measureReceiptPx,
  printDocument,
  printErrorMessage,
  receiptPageHeightMm,
  type PrintEnvironment,
} from "../../../src/components/print/print-document";

function environment(overrides: Partial<PrintEnvironment> = {}) {
  return {
    invoke: null,
    measureReceiptPx: () => null,
    setReceiptPageHeight: vi.fn(),
    windowPrint: vi.fn(),
    ...overrides,
  } satisfies PrintEnvironment;
}

describe("receipt page height", () => {
  it("turns the measured receipt into millimetres plus a little paper to tear", () => {
    // 96 CSS pixels are one inch (25.4mm)
    expect(receiptPageHeightMm(960)).toBe(254 + 8);
    expect(receiptPageHeightMm(100.5)).toBe(Math.ceil((100.5 * 25.4) / 96) + 8);
  });
});

describe("measuring the slip to print", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("ignores an empty slip and measures the receipt that is printing", () => {
    document.body.innerHTML = `
      <div class="print-slip"></div>
      <div class="print-slip"><article class="receipt-print-root"></article></div>`;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      height: 240,
    } as DOMRect);

    expect(measureReceiptPx()).toBe(240);
  });
});

describe("printing a document", () => {
  it("sends a receipt straight to the printer in the desktop app, sized to the receipt", async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const env = environment({ invoke, measureReceiptPx: () => 960 });

    await expect(printDocument(env)).resolves.toBe("printed");

    expect(env.setReceiptPageHeight).toHaveBeenCalledWith(262);
    expect(invoke).toHaveBeenCalledExactlyOnceWith("print_receipt", {
      // 80mm paper prints only 72mm wide; a wider page is cut off at the edge.
      widthMm: 72,
      heightMm: 262,
    });
    expect(env.windowPrint).not.toHaveBeenCalled();
  });

  it("opens only the Windows printer picker for an A4 document in the desktop app", async () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    const env = environment({ invoke });

    // the picker returns at once; Windows reads the page after it closes
    await expect(printDocument(env)).resolves.toBe("picker");

    expect(invoke).toHaveBeenCalledExactlyOnceWith("print_dialog");
    expect(env.windowPrint).not.toHaveBeenCalled();
  });

  it("falls back to the browser's print window outside the desktop app", async () => {
    const env = environment({ measureReceiptPx: () => 960 });

    await expect(printDocument(env)).resolves.toBe("dialog");

    // the page still gets the receipt's real length instead of a full A4 roll
    expect(env.setReceiptPageHeight).toHaveBeenCalledWith(262);
    expect(env.windowPrint).toHaveBeenCalledOnce();
  });

  it("passes the printer's own message on when printing fails", async () => {
    const invoke = vi
      .fn()
      .mockRejectedValue("الطابعة غير متصلة أو غير مضبوطة كطابعة افتراضية");
    const env = environment({ invoke, measureReceiptPx: () => 500 });

    await expect(printDocument(env)).rejects.toBe(
      "الطابعة غير متصلة أو غير مضبوطة كطابعة افتراضية",
    );
  });
});

describe("print error message", () => {
  it("shows the desktop app's message, an Error's message, or a general one", () => {
    expect(printErrorMessage("تعذرت الطباعة")).toBe("تعذرت الطباعة");
    expect(printErrorMessage(new Error("boom"))).toBe("boom");
    expect(printErrorMessage(undefined)).toBe("تعذرت الطباعة");
  });
});
