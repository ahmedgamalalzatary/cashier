import type { OrderLine } from "@cashier/shared";

/**
 * The paper receipts copy the shop's old printed layout: plain digits, Cairo
 * wall-clock time, two decimals.
 */
const cairoParts = (date: Date, options: Intl.DateTimeFormatOptions) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    ...options,
  }).formatToParts(date);
  return (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
};

/** 11/12/2026 (day/month/year). */
export function receiptDate(date: Date) {
  const part = cairoParts(date, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `${part("day")}/${part("month")}/${part("year")}`;
}

/** 2:15:09AM */
export function receiptTime(date: Date) {
  const part = cairoParts(date, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return `${part("hour")}:${part("minute")}:${part("second")}${part("dayPeriod").toUpperCase()}`;
}

/** 14:05:00 */
export function receiptClock(date: Date) {
  const part = cairoParts(date, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return `${part("hour")}:${part("minute")}:${part("second")}`;
}

const twoDecimals = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const receiptAmount = (value: string | number) =>
  twoDecimals.format(Number(value));

export const receiptQuantity = (value: string | number) =>
  twoDecimals.format(Number(value));

/** The small lines under a product: its size, then each extra. */
export function receiptLineDetails(
  line: Pick<OrderLine, "sizeName"> & {
    modifiers: Array<
      Pick<OrderLine["modifiers"][number], "id" | "optionName" | "quantity">
    >;
  },
) {
  return [
    ...(line.sizeName ? [line.sizeName] : []),
    ...line.modifiers.map((modifier) =>
      modifier.quantity > 1
        ? `+ ${modifier.optionName} × ${modifier.quantity}`
        : `+ ${modifier.optionName}`,
    ),
  ];
}
