"use client";

import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { printDocument, printErrorMessage } from "./print-document";

/**
 * Mounts a slip for printing and keeps it on the page until the print
 * lifecycle ends. A receipt the printer already took is removed at once, so
 * the next one can follow. A print window can still be reading the document
 * after its call returns, so that slip is removed on `afterprint`, never
 * right after the call.
 */
export function usePrintSlip<T>() {
  const [printing, setPrinting] = useState<T | null>(null);
  const [printError, setPrintError] = useState("");

  useEffect(() => {
    const clear = () => setPrinting(null);
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);

  /** Resolves false when the printer refused; the message is in printError. */
  const print = useCallback(async (value: T) => {
    setPrintError("");
    // The slip must be on the page before it is measured and printed.
    flushSync(() => setPrinting(value));
    try {
      const outcome = await printDocument();
      if (outcome === "printed") setPrinting(null);
      return true;
    } catch (cause) {
      setPrinting(null);
      setPrintError(printErrorMessage(cause));
      return false;
    }
  }, []);

  return { printing, print, printError };
}
