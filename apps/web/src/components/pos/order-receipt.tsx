import type { OrderDetail } from "@cashier/shared";
import type { ReactNode } from "react";
import {
  receiptAmount,
  receiptClock,
  receiptDate,
  receiptLineDetails,
  receiptQuantity,
  receiptTime,
} from "@/models/receipt-model";

/** Printed under the customer receipt, as on the shop's old paper. */
const SHOP_ADDRESS = "العنوان: ممشى دله - مدخل نادى فاروق الرياضى - The Gate";

const numberOrDash = (value: number | null) =>
  value === null ? "—" : String(value);

type ReceiptProps = {
  order: OrderDetail;
  /** When the paper comes out; a reprint shows its own time. */
  printedAt: Date;
};

/** The customer's copy: logo, numbers, items, total, QR and address. */
export function CustomerReceipt({ order, printedAt }: ReceiptProps) {
  const discounted = Number(order.discountAmount) > 0;
  return (
    <article
      className="receipt-print-root mx-auto w-full max-w-[72mm] bg-white px-3 py-3 text-black"
      aria-label={`إيصال العميل ${numberOrDash(order.shiftOrderNumber)}`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="w-[56%] space-y-1 text-[11px]">
          <PrintedAt printedAt={printedAt} />
          <BoxedFact label="وردية" value={numberOrDash(order.shiftNumber)} />
          <BoxedFact
            label="رقم الاوردر"
            value={numberOrDash(order.shiftOrderNumber)}
            shaded
          />
        </div>
        {/* A plain img: the desktop build is a static export without image optimization. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/receipt-logo.png"
          alt="Biscofa"
          className="w-[40%] object-contain"
        />
      </header>

      <p className="my-2 text-center text-sm font-bold">مستند خاص بالعميل فقط</p>

      <ReceiptTable order={order} />

      {discounted && (
        <dl className="mt-2 space-y-0.5 text-xs">
          <ReceiptTotal label="الإجمالي قبل الخصم" value={order.subtotal} />
          <ReceiptTotal label="الخصم" value={order.discountAmount} />
        </dl>
      )}

      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex flex-col items-center gap-1">
          <FakeQrCode />
          <SocialLine />
        </div>
        <div className="flex-1 text-center">
          <p className="text-xs font-bold">الاجمالي العام</p>
          <p className="mt-1 text-lg font-bold tnum" dir="ltr">
            {receiptAmount(order.total)}
          </p>
        </div>
      </div>

      <p className="mt-2 border border-black px-1 py-0.5 text-center text-[10px] font-bold">
        {SHOP_ADDRESS}
      </p>
    </article>
  );
}

/** The preparation slip (تجهيز) handed to whoever makes the order. */
export function KitchenTicket({ order, printedAt }: ReceiptProps) {
  return (
    <article
      className="receipt-print-root mx-auto w-full max-w-[72mm] bg-white px-3 py-3 text-black"
      aria-label={`تذكرة التجهيز ${numberOrDash(order.shiftOrderNumber)}`}
    >
      <header className="flex items-end justify-between gap-2 border-b border-black pb-2">
        <p className="text-sm font-bold">نقطة التجهيز</p>
        <div className="space-y-1 text-[11px]">
          <p className="text-center text-2xl font-bold">تجهيز</p>
          <PrintedAt printedAt={printedAt} />
          <p className="border-2 border-black px-4 py-1 text-center text-base font-bold">
            تيك أواي
          </p>
        </div>
      </header>

      <p className="border-b border-black py-2 text-sm font-bold">اسم العميل</p>

      <div className="space-y-1 border-b border-black py-2 text-sm">
        <TicketFact label="وقت طلب الأوردر">
          <span className="font-bold tnum" dir="ltr">
            {receiptClock(new Date(order.createdAt))}
          </span>
        </TicketFact>
        <BoxedFact
          label="رقم الاوردر"
          value={numberOrDash(order.shiftOrderNumber)}
          shaded
        />
      </div>

      <div className="space-y-1 py-2 text-sm">
        <TicketFact label="رقم البون">
          <span className="tnum" dir="ltr">
            {order.orderNumber}
          </span>
        </TicketFact>
        <TicketFact label="وردية">
          <span className="tnum">{numberOrDash(order.shiftNumber)}</span>
        </TicketFact>
        <TicketFact label="اسم الكاشير">{order.cashierName}</TicketFact>
      </div>

      <ReceiptTable order={order} showNotes />

      {/* orders from before per-line notes carried one note for the whole order */}
      {order.kitchenNote && (
        <p className="mt-2 border-2 border-black px-2 py-1 text-sm font-bold whitespace-pre-wrap break-words">
          ملاحظة: {order.kitchenNote}
        </p>
      )}

      <dl className="mt-2 text-sm">
        <ReceiptTotal label="الإجمالي العام" value={order.total} strong />
      </dl>
    </article>
  );
}

function PrintedAt({ printedAt }: { printedAt: Date }) {
  return (
    <dl
      className="grid grid-cols-[auto_1fr] gap-x-2 text-[11px]"
      dir="ltr"
    >
      <dt>Date:</dt>
      <dd className="tnum">{receiptDate(printedAt)}</dd>
      <dt>Time:</dt>
      <dd className="tnum">{receiptTime(printedAt)}</dd>
    </dl>
  );
}

function BoxedFact({
  label,
  value,
  shaded = false,
}: {
  label: string;
  value: string;
  shaded?: boolean;
}) {
  return (
    <div className="flex items-stretch gap-1 text-xs">
      <span className="border border-black px-1.5 py-0.5 font-bold">
        {label}
      </span>
      <span
        className={`flex-1 border border-black px-1.5 py-0.5 text-center font-bold tnum ${
          shaded ? "bg-black/10" : ""
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function TicketFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="min-w-24 font-bold">{label}</span>
      <span>{children}</span>
    </div>
  );
}

/** `showNotes` is the kitchen ticket: each line's note under its name. */
function ReceiptTable({
  order,
  showNotes = false,
}: {
  order: OrderDetail;
  showNotes?: boolean;
}) {
  return (
    <table className="w-full border-collapse border border-black text-[11px]">
      <thead>
        <tr>
          <th className="border border-black px-1 py-1 text-right">الصنف</th>
          <th className="border border-black px-1 py-1">كمية</th>
          <th className="border border-black px-1 py-1">سعر</th>
          <th className="border border-black px-1 py-1">إجمالي</th>
        </tr>
      </thead>
      <tbody>
        {order.lines.map((line) => (
          <tr key={line.id} className="align-top">
            <td className="border-x border-black px-1 py-1">
              <span className="font-bold">{line.productName}</span>
              {receiptLineDetails(line).map((detail) => (
                <span key={detail} className="block text-[10px]">
                  {detail}
                </span>
              ))}
              {showNotes && line.note && (
                <span className="mt-0.5 block whitespace-pre-wrap break-words border border-black px-1 text-[11px] font-bold">
                  {line.note}
                </span>
              )}
            </td>
            <td className="border-x border-black px-1 py-1 text-center tnum" dir="ltr">
              {receiptQuantity(line.quantity)}
            </td>
            <td className="border-x border-black px-1 py-1 text-center tnum" dir="ltr">
              {receiptAmount(line.unitPrice)}
            </td>
            <td className="border-x border-black px-1 py-1 text-center tnum" dir="ltr">
              {receiptAmount(line.lineSubtotal)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ReceiptTotal({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 ${
        strong ? "text-base font-bold" : ""
      }`}
    >
      <dt>{label}</dt>
      <dd className="tnum" dir="ltr">
        {receiptAmount(value)}
      </dd>
    </div>
  );
}

/**
 * A printed placeholder that looks like a QR code. It links nowhere: the shop
 * asked for the look of the old receipt, not a working code.
 */
function FakeQrCode() {
  const size = 21;
  const finder = (x: number, y: number) =>
    x < 7 && y < 7 ? [x, y] : x >= size - 7 && y < 7 ? [x - (size - 7), y] : x < 7 && y >= size - 7 ? [x, y - (size - 7)] : null;
  const cells: Array<[number, number]> = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const local = finder(x, y);
      const dark = local
        ? Math.max(Math.abs(local[0] - 3), Math.abs(local[1] - 3)) !== 2
        : (x * 7 + y * 13 + x * y) % 5 < 2;
      if (dark) cells.push([x, y]);
    }
  return (
    <svg
      role="img"
      aria-label="رمز QR"
      viewBox={`-1 -1 ${size + 2} ${size + 2}`}
      className="size-20"
      shapeRendering="crispEdges"
    >
      <rect x={-1} y={-1} width={size + 2} height={size + 2} fill="#fff" />
      {cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#000" />
      ))}
    </svg>
  );
}

/** Printed social icons beside the shop name, as on the old receipt. */
function SocialLine() {
  return (
    <p className="flex items-center gap-1 text-xs font-bold" dir="ltr">
      {["f", "◎", "✆"].map((mark) => (
        <span
          key={mark}
          aria-hidden="true"
          className="flex size-4 items-center justify-center rounded-full bg-black text-[9px] leading-none text-white"
        >
          {mark}
        </span>
      ))}
      <span>Biscofa</span>
    </p>
  );
}
