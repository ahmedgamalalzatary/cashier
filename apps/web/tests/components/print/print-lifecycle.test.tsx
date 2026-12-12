import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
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

  it("keeps a document on the page while the desktop printer picker reads it", async () => {
    print.printDocument.mockResolvedValue("picker");
    const { result } = renderHook(() => usePrintSlip<string>());

    await act(async () => {
      expect(await result.current.print("payslip")).toBe(true);
    });
    expect(result.current.printing).toBe("payslip");

    act(() => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(result.current.printing).toBeNull();
  });

  it("still prints receipts after a cancelled printer picker that never sent afterprint", async () => {
    print.printDocument
      .mockResolvedValueOnce("picker")
      .mockResolvedValue("printed");
    const payslips = renderHook(() => usePrintSlip<string>());
    await act(async () => {
      await payslips.result.current.print("payslip");
    });

    // no afterprint ever arrives
    const pos = renderHook(() => usePrintSlip<string>());
    let printed = false;
    await act(async () => {
      printed = await pos.result.current.print("receipt");
    });

    expect(printed).toBe(true);
    expect(print.printDocument).toHaveBeenCalledTimes(2);
    // the old document no longer rides along with the receipt
    expect(payslips.result.current.printing).toBeNull();
  });

  it("mounts only the active slip across staff and online panels", async () => {
    function Panel({ name }: { name: string }) {
      const { print, printing } = usePrintSlip<string>();
      return <>
        <button onClick={() => void print(name)}>{name}</button>
        {printing && <article>{printing}</article>}
      </>;
    }
    const documents: (string | null)[][] = [];
    print.printDocument.mockImplementation(async () => {
      documents.push(screen.getAllByRole("article").map((el) => el.textContent));
      return documents.length === 1 ? "dialog" : "printed";
    });
    render(<><Panel name="staff" /><Panel name="online" /></>);
    await act(async () => {
      screen.getByRole("button", { name: "staff" }).click();
      screen.getByRole("button", { name: "online" }).click();
    });
    const beforeClose = documents.length;
    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(beforeClose).toBe(1);
    expect(documents).toEqual([["staff"], ["online"]]);
    expect(screen.queryByRole("article")).toBeNull();
  });

  it("cancels queued slips when the owner leaves and releases the next screen", async () => {
    print.printDocument.mockResolvedValueOnce("dialog").mockResolvedValue("printed");
    const old = renderHook(() => usePrintSlip<string>());
    let queued!: Promise<boolean>;
    await act(async () => {
      void old.result.current.print("first");
      queued = old.result.current.print("obsolete");
    });
    old.unmount();
    window.dispatchEvent(new Event("afterprint"));
    expect(await queued).toBe(false);
    const next = renderHook(() => usePrintSlip<string>());
    await act(async () => {
      expect(await next.result.current.print("new")).toBe(true);
    });
    expect(print.printDocument).toHaveBeenCalledTimes(2);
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
