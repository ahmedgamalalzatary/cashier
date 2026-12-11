"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import type { Shift } from "@cashier/shared";
import { shiftAutoCloseWarning } from "@cashier/shared";
import { Button } from "@cashier/web-core/components/ui/button";
import { Modal } from "@cashier/web-core/components/ui/modal";
import { ErrorBanner } from "@cashier/web-core/components/ui/states";
import { PrintSlip } from "@/components/print/print-slip";
import { usePrintAction } from "@/components/print/use-print-action";
import { ShiftActionModal } from "./shift-action-modal";
import { ShiftCloseReport } from "./shift-close-report";
import { ShiftHistory } from "./shift-history";
import { closeShift, openShift } from "../../services/shifts-service";

export function CashierShiftControls({
  current,
  onChanged,
  disabled = false,
}: {
  current: Shift | null;
  onChanged: (current: Shift | null) => void;
  disabled?: boolean;
}) {
  const [action, setAction] = useState<
    { mode: "open" } | { mode: "close"; shift: Shift } | null
  >(null);
  const [closed, setClosed] = useState<Shift | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { print, printError } = usePrintAction();
  const autoCloseWarning = shiftAutoCloseWarning(current);

  return (
    <div className="space-y-2">
      {autoCloseWarning && (
        <p
          role="alert"
          className="rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-danger"
        >
          {autoCloseWarning.text}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
      <Button
        disabled={disabled}
        onClick={() =>
          setAction(
            current ? { mode: "close", shift: current } : { mode: "open" },
          )
        }
      >
        {current ? "إغلاق وعدّ الدرج" : "فتح وردية"}
      </Button>
      <Button variant="ghost" onClick={() => setHistoryOpen(true)}>
        سجل وردياتي
      </Button>
      {action && (
        <ShiftActionModal
          mode={action.mode}
          shift={action.mode === "close" ? action.shift : undefined}
          onClose={() => setAction(null)}
          onSubmit={async (values) => {
            if (action.mode === "open") {
              const opened = await openShift(values.openingFloat!);
              onChanged(opened);
            } else {
              const report = await closeShift(
                action.shift.id,
                values.actualCash!,
              );
              onChanged(null);
              setClosed(report);
            }
            setAction(null);
          }}
        />
      )}
      {historyOpen && (
        <Modal
          open
          title="سجل وردياتي"
          size="xl"
          onClose={() => setHistoryOpen(false)}
        >
          <ShiftHistory />
        </Modal>
      )}
      {closed && (
        <Modal
          open
          title="تم إغلاق الوردية"
          onClose={() => setClosed(null)}
          panelClassName="pos-receipt-dialog"
        >
          <ShiftCloseReport shift={closed} />
          {printError && <ErrorBanner className="mt-4">{printError}</ErrorBanner>}
          <Button className="mt-4 w-full justify-center" onClick={print}>
            <Printer className="size-4" /> طباعة تقرير الوردية
          </Button>
        </Modal>
      )}
      {closed && (
        // The printed copy: an 80mm slip goes straight to the receipt printer.
        <PrintSlip>
          <ShiftCloseReport shift={closed} />
        </PrintSlip>
      )}
      </div>
    </div>
  );
}
