"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { PurchaseInvoiceDetail, Supplier } from "@cashier/shared";
import { Printer, Route } from "lucide-react";
import { Badge } from "@cashier/web-core/components/ui/badge";
import { Button } from "@cashier/web-core/components/ui/button";
import { PageHeader } from "@cashier/web-core/components/ui/page-header";
import { PaymentModal } from "@/components/suppliers/payment-modal";
import { PurchaseInvoiceSlip } from "@/components/purchases/purchase-invoice-slip";
import { PrintSlip } from "@/components/print/print-slip";
import { usePrintAction } from "@/components/print/use-print-action";
import { purchaseStatusLabel, purchaseStatusTone } from "@/models/purchase-model";
import { Stat, StatStrip } from "@cashier/web-core/components/ui/stat";
import { Table } from "@cashier/web-core/components/ui/table";
import { ErrorBanner, LoadingState } from "@cashier/web-core/components/ui/states";
import { formatMoney, itemLabel } from "@cashier/web-core/lib/format";
import { getPurchase } from "@/services/purchases-service";
import { getSupplierStatement } from "@/services/suppliers-service";

export default function PurchaseDetailPage() {
  return (
    <Suspense fallback={<LoadingState label="جارِ تحميل الفاتورة…" />}>
      <PurchaseDetailView />
    </Suspense>
  );
}

function PurchaseDetailView() {
  const id = useSearchParams().get("id");
  const [invoice, setInvoice] = useState<PurchaseInvoiceDetail | null>(null);
  const [paying, setPaying] = useState<Supplier | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const [paymentSaved, setPaymentSaved] = useState(false);
  const [error, setError] = useState("");
  const { print, printError } = usePrintAction();

  const load = useCallback(async () => {
    try {
      if (!id) throw new Error("لم يتم تحديد السجل");
      setInvoice(await getPurchase(id));
      setError("");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "تعذر تحميل فاتورة الشراء",
      );
    }
  }, [id]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (error) return <ErrorBanner>{error}</ErrorBanner>;
  if (!invoice) return <LoadingState label="جارِ تحميل الفاتورة…" />;

  async function openPayment() {
    if (!invoice) return;
    try {
      const statement = await getSupplierStatement(invoice.supplierId);
      setPaymentError("");
      setPaying(statement.supplier);
    } catch (caught) {
      setPaymentError(
        caught instanceof Error ? caught.message : "تعذر تحميل بيانات المورد",
      );
    }
  }

  const supplierHasBalance = Number(invoice.supplierBalance) > 0;
  // every line already fully sent to the cafe: the button would only ever
  // offer quantities the API rejects
  const canTransferToCafe = invoice.lines.some(
    (line) =>
      Number(line.stockQuantity) - Number(line.transferredToCafeQuantity) > 0,
  );

  return (
    <div>
      <PageHeader
        back={{ href: "/purchases", label: "رجوع إلى المشتريات" }}
        title={`فاتورة شراء ${invoice.invoiceNumber || `#${invoice.id}`}`}
        actions={
          <>
            {canTransferToCafe ? (
              <Link
                href={`/transfers?direct=1&invoice=${invoice.id}`}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-strong"
              >
                تحويل إلى الكافيه
              </Link>
            ) : (
              <Badge tone="neutral">لم يتبقَّ رصيد للتحويل للكافيه</Badge>
            )}
            <Link
              href={`/purchases/journey?id=${invoice.id}`}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-primary/40 hover:bg-paper"
            >
              <Route className="size-4" /> رحلة الفاتورة
            </Link>
            <Button variant="secondary" onClick={print}>
              <Printer className="size-4" /> طباعة
            </Button>
            {supplierHasBalance && (
              <Button variant="secondary" onClick={() => void openPayment()}>
                دفعة على حساب المورد
              </Button>
            )}
            <Badge tone={purchaseStatusTone(invoice.status)}>
              {purchaseStatusLabel(invoice.status)}
            </Badge>
          </>
        }
      />

      <PrintSlip>
        <PurchaseInvoiceSlip invoice={invoice} />
      </PrintSlip>

      {printError && <ErrorBanner className="mb-4">{printError}</ErrorBanner>}
      {paymentError && <ErrorBanner className="mb-4">{paymentError}</ErrorBanner>}
      {paying && (
        <PaymentModal
          key={paying.id}
          supplier={paying}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null);
            setPaymentSaved(true);
          }}
        />
      )}
      {paymentSaved && (
        <p className="mb-4 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm">
          سُجّلت الدفعة على حساب المورد، ولا تغيّر بيانات هذه الفاتورة.{" "}
          <Link
            href={`/suppliers/statement?id=${invoice.supplierId}`}
            className="font-medium text-primary underline"
          >
            عرض كشف حساب المورد
          </Link>
        </p>
      )}

      <StatStrip className="mb-5">
        <Stat label="المورد" value={invoice.supplierName} />
        <Stat label="تاريخ الشراء" value={invoice.purchasedAt} />
        <Stat label="سجلها" value={invoice.createdByName} />
        <Stat
          label="الإجمالي"
          value={formatMoney(invoice.totalAmount)}
        />
      </StatStrip>

      <Table
        headers={[
          "الصنف",
          "كمية الفاتورة",
          "سعر الوحدة",
          "الكمية بالمخزون",
          "حُوِّل للكافيه",
          "المتبقي للكافيه",
          "تكلفة وحدة المخزون",
          "الإجمالي",
        ]}
      >
        {invoice.lines.map((line) => (
          <tr key={line.id}>
            <td className="px-4 py-3 font-medium">
              {itemLabel(line.itemCode, line.itemName)}
            </td>
            <td className="tnum px-4 py-3">
              {Number(line.quantity).toLocaleString("ar-EG", {
                maximumFractionDigits: 3,
              })}{" "}
              {line.unitName}
            </td>
            <td className="tnum px-4 py-3">{formatMoney(line.unitPrice)}</td>
            <td className="tnum px-4 py-3 text-muted">
              {Number(line.stockQuantity).toLocaleString("ar-EG", {
                maximumFractionDigits: 3,
              })}{" "}
              {line.stockUnit}
            </td>
            <td className="tnum px-4 py-3">
              {Number(line.transferredToCafeQuantity).toLocaleString("ar-EG", {
                maximumFractionDigits: 3,
              })}{" "}
              {line.stockUnit}
            </td>
            <td className="tnum px-4 py-3 font-medium">
              {Math.max(
                0,
                Number(line.stockQuantity) -
                  Number(line.transferredToCafeQuantity),
              ).toLocaleString("ar-EG", { maximumFractionDigits: 3 })}{" "}
              {line.stockUnit}
            </td>
            <td className="tnum px-4 py-3 text-muted">
              {formatMoney(line.unitCost)}
            </td>
            <td className="tnum px-4 py-3 font-medium">
              {formatMoney(line.lineTotal)}
            </td>
          </tr>
        ))}
      </Table>

      {invoice.transfers.length > 0 && (
        <div className="mt-5 rounded-xl border border-line p-4">
          <p className="text-sm font-medium">تحويلات الكافيه المرتبطة بهذه الفاتورة</p>
          <ul className="mt-2 space-y-1.5">
            {invoice.transfers.map((transfer) => (
              <li key={transfer.id} className="text-sm">
                <Link
                  href={`/transfers/detail?id=${transfer.id}`}
                  className="font-medium text-primary underline"
                >
                  تحويل #{transfer.id}
                </Link>
                {transfer.notes && (
                  <span className="text-muted"> — {transfer.notes}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_20rem]">
        <div className="sheet p-4">
          <p className="text-xs text-muted">ملاحظات</p>
          <p className="mt-1 text-sm">{invoice.notes || "لا توجد ملاحظات"}</p>
        </div>
        <dl className="space-y-2 rounded-xl bg-sidebar p-5 text-sm text-white">
          <div className="flex justify-between">
            <dt className="text-sidebar-ink">الإجمالي</dt>
            <dd className="tnum font-medium">
              {formatMoney(invoice.totalAmount)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-sidebar-ink">المدفوع عند الشراء</dt>
            <dd className="tnum text-success">
              {formatMoney(invoice.paidAmount)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-sidebar-ink">مغطى بدفعات لاحقة</dt>
            <dd className="tnum text-success">
              {formatMoney(invoice.coveredAmount)}
            </dd>
          </div>
          <div className="flex justify-between border-t border-white/10 pt-3 text-base">
            <dt className="font-medium">المتبقي</dt>
            <dd className="tnum font-bold text-accent">
              {formatMoney(invoice.remainingAmount)}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
