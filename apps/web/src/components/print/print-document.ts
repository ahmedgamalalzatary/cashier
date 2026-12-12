/**
 * One way to print for every print button. In the desktop app an 80mm receipt
 * goes straight to the default printer with no window at all; an A4 document
 * opens only the Windows printer picker (the default printer is the receipt
 * printer). In a plain browser the browser's own print window opens.
 */

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

export type PrintEnvironment = {
  /** The desktop app's command bridge; null in a plain browser. */
  invoke: Invoke | null;
  /** Height of the 80mm receipt waiting to print, or null for any other document. */
  measureReceiptPx: () => number | null;
  /** Makes the printed page as long as the receipt instead of a full roll. */
  setReceiptPageHeight: (heightMm: number) => void;
  windowPrint: () => void;
};

/** 80mm thermal paper prints only 72mm wide; a wider page is cut off at the edge. */
const RECEIPT_WIDTH_MM = 72;
/** Blank paper after the last line, so the cut does not touch the text. */
const TEAR_OFF_MM = 8;

export const receiptPageHeightMm = (heightPx: number) =>
  Math.ceil((heightPx * 25.4) / 96) + TEAR_OFF_MM;

/**
 * Resolves "printed" once the printer has the job (the slip can go),
 * "dialog" when the browser's print window has the page (its afterprint
 * says when it is done), or "picker" when the desktop app's printer picker
 * opened. The picker returns at once and may never send afterprint (a
 * cancelled picker), so nothing should wait for it.
 */
export async function printDocument(
  env: PrintEnvironment = browserEnvironment(),
): Promise<"printed" | "dialog" | "picker"> {
  const receiptPx = env.measureReceiptPx();
  const heightMm = receiptPx === null ? null : receiptPageHeightMm(receiptPx);
  if (heightMm !== null) env.setReceiptPageHeight(heightMm);
  if (!env.invoke) {
    env.windowPrint();
    return "dialog";
  }
  if (heightMm !== null) {
    await env.invoke("print_receipt", { widthMm: RECEIPT_WIDTH_MM, heightMm });
    return "printed";
  }
  await env.invoke("print_dialog");
  return "picker";
}

/** The desktop app rejects with its own Arabic message as a plain string. */
export function printErrorMessage(cause: unknown) {
  if (typeof cause === "string" && cause) return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  return "تعذرت الطباعة";
}

const PAGE_SIZE_STYLE_ID = "receipt-page-size";

function browserEnvironment(): PrintEnvironment {
  const bridge = (
    window as { __TAURI__?: { core?: { invoke?: Invoke } } }
  ).__TAURI__?.core?.invoke;
  return {
    invoke: bridge ?? null,
    measureReceiptPx,
    setReceiptPageHeight(heightMm) {
      let style = document.getElementById(PAGE_SIZE_STYLE_ID);
      if (!style) {
        style = document.createElement("style");
        style.id = PAGE_SIZE_STYLE_ID;
        document.head.append(style);
      }
      style.textContent = `@media print { @page receipt { size: ${RECEIPT_WIDTH_MM}mm ${heightMm}mm; margin: 0; } }`;
    },
    windowPrint: () => window.print(),
  };
}

/**
 * The slip is hidden on screen, so it is laid out off-screen at receipt width
 * for a moment to read its height. A page can mount more than one slip (the
 * orders list and its external-orders panel), and an empty one must not hide
 * the receipt that is actually printing.
 */
export function measureReceiptPx() {
  const receipt = [
    ...document.querySelectorAll<HTMLElement>(
      "body > .print-slip .receipt-print-root",
    ),
  ].at(-1);
  const slip = receipt?.closest<HTMLElement>(".print-slip");
  if (!slip || !receipt) return null;
  const previous = slip.getAttribute("style");
  slip.setAttribute(
    "style",
    `display:block;position:fixed;top:0;left:-10000px;width:${RECEIPT_WIDTH_MM}mm;visibility:hidden`,
  );
  const height = receipt.getBoundingClientRect().height;
  if (previous === null) slip.removeAttribute("style");
  else slip.setAttribute("style", previous);
  return height;
}
