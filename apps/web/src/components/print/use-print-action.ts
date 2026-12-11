"use client";

import { useState } from "react";
import { printDocument, printErrorMessage } from "./print-document";

/**
 * For pages whose slip is always on the page: prints it and keeps the
 * printer's message (no printer, printer off…) for the page to show.
 */
export function usePrintAction() {
  const [printError, setPrintError] = useState("");

  const print = () => {
    setPrintError("");
    void printDocument().catch((cause: unknown) =>
      setPrintError(printErrorMessage(cause)),
    );
  };

  return { print, printError };
}
