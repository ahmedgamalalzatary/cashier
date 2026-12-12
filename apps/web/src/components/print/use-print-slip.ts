"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { printDocument, printErrorMessage } from "./print-document";

/**
 * Mounts a slip for printing and keeps it on the page until the print
 * lifecycle ends. A receipt the printer already took is removed at once, so
 * the next one can follow. A print window can still be reading the document
 * after its call returns, so that slip is removed on `afterprint`, and the
 * next slip waits for that too: two slips must never share one print window.
 */
export function usePrintSlip<T>() {
  const [printing, setPrinting] = useState<T | null>(null);
  const [printError, setPrintError] = useState("");
  // Prints run one at a time, each waiting for the previous slip's lifecycle.
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  // True when the print window that was open has already fired `afterprint`.
  const ended = useRef(true);

  useEffect(() => {
    const clear = () => {
      ended.current = true;
      setPrinting(null);
    };
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);

  const windowClosed = useCallback(() => {
    if (ended.current) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const onEnd = () => {
        window.removeEventListener("afterprint", onEnd);
        resolve();
      };
      window.addEventListener("afterprint", onEnd);
    });
  }, []);

  /** Resolves false when the printer refused; the message is in printError. */
  const print = useCallback(
    (value: T) => {
      const run = async (): Promise<boolean> => {
        setPrintError("");
        ended.current = false;
        // The slip must be on the page before it is measured and printed.
        flushSync(() => setPrinting(value));
        try {
          const outcome = await printDocument();
          if (outcome === "printed") setPrinting(null);
          // A print window may still be reading the page; do not put another
          // slip in front of it, and do not report success before it closes.
          else await windowClosed();
          return true;
        } catch (cause) {
          setPrinting(null);
          setPrintError(printErrorMessage(cause));
          return false;
        }
      };
      const result =
        pending.current === 0
          ? run()
          : tail.current.then(run, run);
      pending.current += 1;
      tail.current = result.then(
        () => {
          pending.current -= 1;
        },
        () => {
          pending.current -= 1;
        },
      );
      return result;
    },
    [windowClosed],
  );

  return { printing, print, printError };
}
