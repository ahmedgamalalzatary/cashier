"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { printDocument, printErrorMessage } from "./print-document";

// Every portal in this window shares the same document and afterprint event.
let tail: Promise<boolean> | null = null;

function enqueue(run: () => Promise<boolean>) {
  const job = tail ? tail.then(run, run) : run();
  tail = job;
  const release = () => {
    if (tail === job) tail = null;
  };
  void job.then(release, release);
  return job;
}

// A document left on the page for the desktop printer picker. The picker is
// modal, so by the time the next print starts it is closed even if it never
// sent afterprint; that document must not print along with the next one.
let dropPickerSlip: (() => void) | null = null;

export function usePrintSlip<T>() {
  const [printing, setPrinting] = useState<T | null>(null);
  const [printError, setPrintError] = useState("");
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const print = useCallback(
    (value: T) =>
      enqueue(async () => {
        dropPickerSlip?.();
        if (!mounted.current) return false;
        setPrintError("");
        // Mount before measurement. Listen before window.print(), which can
        // fire afterprint synchronously or after the call returns.
        flushSync(() => setPrinting(value));
        let ended = false;
        let onEnd!: () => void;
        const closed = new Promise<void>((resolve) => {
          onEnd = () => {
            ended = true;
            resolve();
          };
        });
        window.addEventListener("afterprint", onEnd, { once: true });
        let keepForPicker = false;
        try {
          const outcome = await printDocument();
          if (outcome === "dialog") await closed;
          if (outcome === "picker" && !ended) {
            // Windows reads the page after the picker closes: keep it until
            // afterprint or the next print, without holding the queue.
            keepForPicker = true;
            const drop = () => {
              window.removeEventListener("afterprint", drop);
              if (dropPickerSlip === drop) dropPickerSlip = null;
              if (mounted.current) setPrinting(null);
            };
            window.addEventListener("afterprint", drop, { once: true });
            dropPickerSlip = drop;
          }
          return mounted.current;
        } catch (cause) {
          if (mounted.current) setPrintError(printErrorMessage(cause));
          return false;
        } finally {
          window.removeEventListener("afterprint", onEnd);
          if (!keepForPicker && mounted.current) setPrinting(null);
        }
      }),
    [],
  );

  return { printing, print, printError };
}
