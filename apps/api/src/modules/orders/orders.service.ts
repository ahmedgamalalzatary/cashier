import { randomUUID } from "node:crypto";
import type { AuthUser } from "@cashier/shared";
import { requestFingerprint as hashRequest } from "../../lib/request-fingerprint.js";
import { transactionWithDeadlockRetry } from "../../lib/deadlock-retry.js";
import { HttpError } from "@cashier/server-core";
import type { FifoAllocation } from "../inventory/inventory.service.js";
import type { RefundStatus } from "@cashier/shared";
import { calculateExternalOrderLine } from "./external-order-line.js";
import {
  recordPreparation,
  scaleIngredients,
} from "../recipes/record-preparation.js";
import type { OrdersRepository } from "./orders.repository.js";
import type { OrderInput, OrderLineInput } from "./orders.schemas.js";

type RefundFigure = {
  soldQuantity: string;
  refundedQuantity: string;
  refundedAmount: string;
};

const QUANTITY_EPSILON_MILLI = 1n; // a rounding hair in the third decimal

const stringToMilli = (value: string) => stringToScaled(value, 3);

const sumAmounts = (figures: RefundFigure[]) =>
  figures.reduce(
    (total, figure) =>
      (Number(total) + Number(figure.refundedAmount)).toFixed(2),
    "0.00",
  );

/** none / partial / full, from what each sold line got back. */
export function refundStatusFor(
  figures: Array<RefundFigure>,
): RefundStatus {
  let refundedSomewhere = false;
  let everythingBack = true;
  for (const figure of figures) {
    const sold = stringToMilli(figure.soldQuantity);
    if (sold === 0n) continue;
    const refunded = stringToMilli(figure.refundedQuantity);
    if (refunded > 0n) refundedSomewhere = true;
    if (sold - refunded > QUANTITY_EPSILON_MILLI) everythingBack = false;
  }
  if (everythingBack && refundedSomewhere) return "full";
  if (refundedSomewhere) return "partial";
  return "none";
}

const formatScaled = (value: bigint, scale: number) => {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const divisor = 10n ** BigInt(scale);
  return `${negative ? "-" : ""}${absolute / divisor}.${(absolute % divisor)
    .toString()
    .padStart(scale, "0")}`;
};

const stringToScaled = (value: string, scale: number) => {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole = "0", fraction = ""] = unsigned.split(".");
  const result =
    BigInt(whole || "0") * 10n ** BigInt(scale) +
    BigInt(fraction.padEnd(scale, "0").slice(0, scale) || "0");
  return negative ? -result : result;
};

const numberToScaled = (value: number, scale: number) =>
  BigInt(value.toFixed(scale).replace(".", ""));

const roundDivide = (numerator: bigint, denominator: bigint) =>
  (numerator + denominator / 2n) / denominator;

const isDuplicateEntry = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === "ER_DUP_ENTRY";

function canonicalModifiers(modifiers: Extract<OrderLineInput, { type: "external_product" }>["modifiers"]) {
  return [...modifiers].sort(
    (left, right) =>
      left.externalModifierOptionId - right.externalModifierOptionId,
  );
}

// The same product with a different note is a different line for the kitchen.
// A line without a note keeps the key (and fingerprint) it had before notes.
function lineKey(line: OrderLineInput) {
  const note = line.note ? { note: line.note } : {};
  if (line.type === "item")
    return JSON.stringify({ type: "item", item: line.itemId, ...note });
  return JSON.stringify({
    product: line.externalProductId,
    size: line.externalSizeId,
    modifiers: canonicalModifiers(line.modifiers),
    ...note,
  });
}

function normalizeLines(lines: OrderLineInput[]) {
  const combined = new Map<string, OrderLineInput>();
  for (const entry of lines) {
    // a blank note is no note
    const { note: rawNote, ...rest } = entry;
    const note = rawNote?.trim();
    const line = (note ? { ...rest, note } : rest) as OrderLineInput;
    const normalized = line.type === "item" ? { ...line } : { ...line, modifiers: canonicalModifiers(line.modifiers) };
    const key = lineKey(normalized);
    const existing = combined.get(key);
    if (existing) existing.quantity += line.quantity;
    else combined.set(key, normalized);
  }
  return [...combined.values()];
}

function orderNumber(now: Date) {
  const date = now.toISOString().slice(0, 10).replaceAll("-", "");
  return `POS-${date}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function requestFingerprint(data: OrderInput) {
  const lines = [...normalizeLines(data.lines)].sort(
    (left, right) =>
      lineKey(left).localeCompare(lineKey(right)),
  );
  const note = kitchenNote(data);
  return hashRequest({
    lines,
    discount: data.discount,
    cashReceived: data.cashReceived,
    // Only when present, so a sale without a note keeps its old fingerprint.
    ...(note === null ? {} : { kitchenNote: note }),
  });
}

function kitchenNote(data: OrderInput) {
  return data.kitchenNote?.trim() || null;
}

export class OrdersService {
  constructor(private repo: OrdersRepository) {}

  async create(data: OrderInput, actor: AuthUser) {
    const cashierId = actor.id;
    const isAdminSale = actor.role === "admin";
    let orderId: string;
    const fingerprint = requestFingerprint(data);
    try {
      orderId = await transactionWithDeadlockRetry(() =>
        this.repo.transaction(async (repo, inventory, recipes) => {
        const existing = await repo.findByClientRequestId(data.clientRequestId);
        if (existing) {
          this.assertReplay(existing, fingerprint, cashierId);
          return existing.id;
        }

        let shiftId: string | null = null;
        let shiftOrderNumber: number | null = null;
        if (!isAdminSale) {
          const shift = await repo.findOpenShiftForCashier(cashierId);
          if (!shift) {
            throw new HttpError(409, "يجب فتح وردية قبل تسجيل البيع");
          }
          shiftId = shift.id;
          shiftOrderNumber = await repo.nextShiftOrderNumber(shift.id);
        }
        const normalized = normalizeLines(data.lines);
        if (normalized.some((line) => line.quantity > 999)) {
          throw new HttpError(400, "كمية المنتج خارج النطاق المسموح");
        }
        const products = await repo.loadExternalProducts(
          normalized.flatMap((line) => line.type === "external_product" ? [line.externalProductId] : []),
        );
        const productsById = new Map(
          products.map((product) => [product.externalId, product]),
        );
        const now = new Date();
        const localIds = normalized.flatMap(line => line.type === "item" ? [line.itemId] : []);
        const recipeByOutput = new Map(
          (localIds.length > 0
            ? await recipes.lockSellableRecipes(localIds)
            : []
          ).map((recipe) => [recipe.outputItemId, recipe]),
        );
        // Lock all stock items in one consistent order, including imported mappings,
        // before reading local prices. The item lock also serializes item edits.
        const recipeIngredientIds = [...recipeByOutput.values()].flatMap(
          (recipe) => recipe.ingredients.map((ingredient) => ingredient.itemId),
        );
        const candidateStockIds = [...localIds, ...recipeIngredientIds, ...products.flatMap(product => [
          ...product.ingredients,
          ...product.sizes.flatMap(size => size.ingredients),
          ...product.modifierGroups.flatMap(group => group.options.flatMap(option => option.ingredients)),
        ].map(ingredient => ingredient.itemId))];
        const lockedItems = localIds.length > 0 ? await repo.lockStockItems(candidateStockIds) : null;
        const localById = new Map((lockedItems ?? []).map(item => [item.id, item]));
        const calculated = normalized.map((line) => {
          if (line.type === "item") {
            const item = localById.get(line.itemId);
            if (!item) throw new HttpError(404, "الصنف غير موجود");
            const recipe = item.type === "prepared" ? recipeByOutput.get(item.id) : undefined;
            const unitPrice = item.type === "resale" ? item.sellingPrice : (recipe?.sellingPrice ?? null);
            if (!item.isActive || unitPrice === null) {
              throw new HttpError(409, "الصنف غير متاح للبيع المباشر");
            }
            return {
              type: "item" as const, itemId: item.id, recipe: recipe ?? null,
              externalProductId: null, externalSizeId: null,
              productName: recipe?.name ?? item.name, sizeName: null,
              quantityText: line.quantity.toFixed(3), unitPrice,
              lineSubtotal: formatScaled(stringToScaled(unitPrice, 2) * BigInt(line.quantity), 2),
              modifiers: [], consumptions: [{ itemId: item.id, itemName: item.name, quantity: line.quantity.toFixed(3) }],
              note: line.note ?? null,
            };
          }
          const product = productsById.get(line.externalProductId);
          if (!product) {
            throw new HttpError(404, "المنتج الخارجي غير موجود");
          }
          return { ...calculateExternalOrderLine(product, line, now.getTime()), type: "external_product" as const, itemId: null, recipe: null, note: line.note ?? null };
        });

        const stockItemIds = calculated.flatMap((line) =>
          line.consumptions.map((consumption) => consumption.itemId),
        );
        const requiredIds = new Set(stockItemIds);
        const stockRows = lockedItems ? lockedItems.filter(item => requiredIds.has(item.id)) : await repo.lockStockItems(stockItemIds);
        if (stockRows.length !== new Set(stockItemIds).size) {
          throw new HttpError(409, "أحد أصناف المخزون غير موجود");
        }
        if (stockRows.some((row) => !row.isActive)) {
          throw new HttpError(409, "أحد أصناف المخزون موقوف");
        }

        const subtotal = calculated.reduce(
          (sum, line) => sum + stringToScaled(line.lineSubtotal, 2),
          0n,
        );
        if (subtotal > 999_999_999_999n) {
          throw new HttpError(400, "إجمالي الطلب خارج النطاق المسموح");
        }
        let discountValue: bigint | null = null;
        let discountAmount = 0n;
        if (data.discount) {
          discountValue = numberToScaled(data.discount.value, 2);
          discountAmount =
            data.discount.type === "percent"
              ? roundDivide(subtotal * discountValue, 10_000n)
              : discountValue;
          if (discountAmount > subtotal) {
            throw new HttpError(400, "الخصم الثابت أكبر من إجمالي الطلب");
          }
        }
        const total = subtotal - discountAmount;
        const cashReceived = numberToScaled(data.cashReceived, 2);
        if (cashReceived < total) {
          throw new HttpError(400, "المبلغ المستلم أقل من إجمالي الطلب");
        }

        const saleNumber = orderNumber(now);
        const id = await repo.createOrder({
          orderNumber: saleNumber,
          clientRequestId: data.clientRequestId,
          requestFingerprint: fingerprint,
          cashierId,
          shiftId,
          shiftOrderNumber,
          kitchenNote: kitchenNote(data),
          isAdminSale,
          subtotal: formatScaled(subtotal, 2),
          discountType: data.discount?.type ?? null,
          discountValue:
            discountValue === null ? null : formatScaled(discountValue, 2),
          discountAmount: formatScaled(discountAmount, 2),
          total: formatScaled(total, 2),
          cashReceived: formatScaled(cashReceived, 2),
          changeAmount: formatScaled(cashReceived - total, 2),
          totalCost: "0.00",
          isNegativeStock: false,
          createdAt: now,
        });

        let roundedOrderCost = 0n;
        let orderHasDeficit = false;
        for (const line of calculated) {
          const lineId = await repo.createLine({
            orderId: id,
            type: line.type,
            recipeId: line.recipe?.id ?? null,
            recipeSizeId: null,
            itemId: line.itemId,
            externalProductId: line.externalProductId,
            externalSizeId: line.externalSizeId,
            productName: line.productName,
            sizeName: line.sizeName,
            quantity: line.quantityText,
            unitPrice: line.unitPrice,
            lineSubtotal: line.lineSubtotal,
            totalCost: "0.00",
            hasStockDeficit: false,
            note: line.note,
          });
          for (const modifier of line.modifiers) {
            await repo.createLineModifier({ orderLineId: lineId, ...modifier });
          }

          let lineCostAtScaleNine = 0n;
          let lineHasDeficit = false;
          if (line.recipe) {
            // Ready stock first; make only what is missing, right now, from
            // the ingredients. Then the sale takes finished pieces as usual.
            const recipe = line.recipe;
            const ready = stringToScaled(
              await inventory.availableQuantity(recipe.outputItemId, "cafe"),
              3,
            );
            const missing = stringToScaled(line.quantityText, 3) - ready;
            if (missing > 0n) {
              const made = await recordPreparation(recipes, inventory, {
                recipeId: recipe.id,
                recipeName: recipe.name,
                outputItemId: recipe.outputItemId,
                outputItemName: localById.get(recipe.outputItemId)!.name,
                produced: missing,
                // A fraction of a piece can round an ingredient down to nothing.
                ingredients: scaleIngredients(
                  recipe.ingredients.map((ingredient) => ({
                    ...ingredient,
                    itemName: localById.get(ingredient.itemId)!.name,
                  })),
                  missing,
                  stringToScaled(recipe.baseYield, 3),
                ).filter((ingredient) => ingredient.scaledQuantity > 0n),
                preparedBy: cashierId,
                notes: `تحضير تلقائي مع البيع ${saleNumber}`,
                isAutomatic: true,
                occurredAt: now,
              });
              lineHasDeficit = made.hasShortage;
            }
          }
          for (const consumption of line.consumptions) {
            if (consumption.quantity === "0.000") {
              throw new HttpError(
                400,
                "كمية أحد مكونات المنتج أصغر من دقة المخزون",
              );
            }
            const consumed = await inventory.consume({
              itemId: consumption.itemId,
              warehouse: "cafe",
              quantity: Number(consumption.quantity),
              movementType: "sale",
              referenceType: "order",
              referenceId: id,
              notes: null,
              occurredAt: now,
              allowNegative: true,
            });
            for (const allocation of consumed.allocations) {
              await this.saveAllocation(
                repo,
                lineId,
                consumption.itemId,
                consumption.itemName,
                allocation,
              );
              lineCostAtScaleNine +=
                stringToScaled(allocation.quantity, 3) *
                stringToScaled(allocation.unitCost, 6);
              if (allocation.batchId === null) lineHasDeficit = true;
            }
          }
          const roundedLineCost = roundDivide(lineCostAtScaleNine, 10_000_000n);
          await repo.updateLine(lineId, {
            totalCost: formatScaled(roundedLineCost, 2),
            hasStockDeficit: lineHasDeficit,
          });
          roundedOrderCost += roundedLineCost;
          orderHasDeficit ||= lineHasDeficit;
        }
        await repo.updateOrder(id, {
          totalCost: formatScaled(roundedOrderCost, 2),
          isNegativeStock: orderHasDeficit,
        });
        return id;
        }),
      );
    } catch (error) {
      if (!isDuplicateEntry(error)) throw error;
      const existing = await this.repo.findByClientRequestId(
        data.clientRequestId,
      );
      if (!existing) throw error;
      this.assertReplay(existing, fingerprint, cashierId);
      orderId = existing.id;
    }
    return this.get(orderId);
  }

  private assertReplay(
    existing: { cashierId: string; requestFingerprint: string },
    fingerprint: string,
    cashierId: string,
  ) {
    if (existing.requestFingerprint !== fingerprint) {
      throw new HttpError(409, "معرّف الطلب مستخدم لبيانات بيع مختلفة");
    }
    if (existing.cashierId !== cashierId) {
      throw new HttpError(409, "معرّف الطلب مستخدم من مستخدم آخر");
    }
  }

  private saveAllocation(
    repo: OrdersRepository,
    orderLineId: string,
    itemId: string,
    itemName: string,
    allocation: FifoAllocation,
  ) {
    return repo.createAllocation({
      orderLineId,
      itemId,
      itemName,
      batchId: allocation.batchId,
      stockMovementId: allocation.movementId,
      quantity: allocation.quantity,
      unitCost: allocation.unitCost,
    });
  }

  async list() {
    const rows = await this.repo.listRecent();
    const figures = await this.repo.listRefundFigures(
      rows.map((row) => row.id),
    );
    const byOrder = new Map<string, RefundFigure[]>();
    for (const figure of figures) {
      const group = byOrder.get(figure.orderId) ?? [];
      group.push(figure);
      byOrder.set(figure.orderId, group);
    }
    return rows.map((row) => {
      const figuresOfOrder = byOrder.get(row.id) ?? [];
      return {
        ...row,
        refundedAmount: sumAmounts(figuresOfOrder),
        refundStatus: refundStatusFor(figuresOfOrder),
      };
    });
  }

  async get(id: string) {
    const order = await this.repo.findOrder(id);
    if (!order) throw new HttpError(404, "الطلب غير موجود");
    const lines = await this.repo.listLines(id);
    const [allocations, modifiers, figures, refunds] = await Promise.all([
      this.repo.listAllocations(lines.map((line) => line.id)),
      this.repo.listModifiers(lines.map((line) => line.id)),
      this.repo.listRefundFigures([id]),
      this.repo.listOrderRefunds(id),
    ]);
    const soldBack = new Map(
      figures.map((figure) => [figure.orderLineId, figure.refundedQuantity]),
    );
    return {
      ...order,
      refundedAmount: sumAmounts(figures),
      refundStatus: refundStatusFor(figures),
      refunds,
      lines: lines.map((line) => ({
        ...line,
        refundedQuantity: soldBack.get(line.id) ?? "0.000",
        allocations: allocations
          .filter((allocation) => allocation.orderLineId === line.id)
          .map(({ orderLineId: _orderLineId, ...allocation }) => allocation),
        modifiers: modifiers
          .filter((modifier) => modifier.orderLineId === line.id)
          .map(({ orderLineId: _orderLineId, ...modifier }) => modifier),
      })),
    };
  }
}
