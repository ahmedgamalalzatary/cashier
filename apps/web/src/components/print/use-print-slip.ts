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
        if (!mounted.current) return false;
        setPrintError("");
        // Mount before measurement. Listen before window.print(), which can
        // fire afterprint synchronously or after the call returns.
        flushSync(() => setPrinting(value));
        let onEnd!: () => void;
        const closed = new Promise<void>((resolve) => {
          onEnd = resolve;
        });
        window.addEventListener("afterprint", onEnd, { once: true });
        try {
          if ((await printDocument()) === "dialog") await closed;
          return mounted.current;
        } catch (cause) {
          if (mounted.current) setPrintError(printErrorMessage(cause));
          return false;
        } finally {
          window.removeEventListener("afterprint", onEnd);
          if (mounted.current) setPrinting(null);
        }
      }),
    [],
  );

  return { printing, print, printError };
}
