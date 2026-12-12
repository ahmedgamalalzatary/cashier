import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePrintSlip } from "../../../src/components/print/use-print-slip";
import { usePrintAction } from "../../../src/components/print/use-print-action";

const print = vi.hoisted(() => ({ printDocument: vi.fn() }));

vi.mock("@/components/print/print-document", async (original) => ({
  ...(await original<typeof import("@/components/print/print-document")>()),
  printDocument: print.printDocument,
}));

describe("usePrintSlip", () => {
  beforeEach(() => vi.clearAllMocks());

  it("clears a receipt the printer already took", async () => {
    print.printDocument.mockResolvedValue("printed");
    const { result } = renderHook(() => usePrintSlip<string>());

    await act(async () => {
      await result.current.print("receipt");
    });

    expect(result.current.printing).toBeNull();
    expect(result.current.printError).toBe("");
  });

  it("keeps a slip a print window is still reading until afterprint", async () => {
    print.printDocument.mockResolvedValue("dialog");
    const { result } = renderHook(() => usePrintSlip<string>());

    let done!: Promise<boolean>;
    act(() => {
      done = result.current.print("receipt");
    });
    expect(result.current.printing).toBe("receipt");

    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
      await done;
    });
    expect(result.current.printing).toBeNull();
  });

  it("does not replace the slip a print window is still reading with the next one", async () => {
    print.printDocument.mockResolvedValue("dialog");
    const { result } = renderHook(() => usePrintSlip<string>());

    let first!: Promise<boolean>;
    act(() => {
      first = result.current.print("customer");
    });
    // the kitchen ticket is asked for while the customer slip is still in
    // the print window; it must wait rather than overwrite that slip
    act(() => {
      void result.current.print("kitchen");
    });
    expect(result.current.printing).toBe("customer");

    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
      await Promise.resolve();
    });
    expect(result.current.printing).toBe("kitchen");

    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
      await first;
    });
    expect(result.current.printing).toBeNull();
  });

  it("drops the slip and keeps the printer's message when printing fails", async () => {
    print.printDocument.mockRejectedValue("الطابعة غير متصلة");
    const { result } = renderHook(() => usePrintSlip<string>());

    await act(async () => {
      await result.current.print("receipt");
    });

    expect(result.current.printing).toBeNull();
    expect(result.current.printError).toBe("الطابعة غير متصلة");
  });
});

describe("usePrintAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports a printer failure", async () => {
    print.printDocument.mockRejectedValue(new Error("لا توجد طابعة"));
    const { result } = renderHook(() => usePrintAction());

    act(() => result.current.print());

    await waitFor(() => expect(result.current.printError).toBe("لا توجد طابعة"));
  });

  it("clears the previous error on the next print", async () => {
    print.printDocument
      .mockRejectedValueOnce("الطابعة غير متصلة")
      .mockResolvedValueOnce("printed");
    const { result } = renderHook(() => usePrintAction());

    act(() => result.current.print());
    await waitFor(() =>
      expect(result.current.printError).toBe("الطابعة غير متصلة"),
    );

    act(() => result.current.print());
    await waitFor(() => expect(result.current.printError).toBe(""));
  });
});
