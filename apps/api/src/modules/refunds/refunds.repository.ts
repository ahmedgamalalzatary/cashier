import {
  branchCondition,
  branchTable,
  branchValues,
  branchTransaction,
} from "@cashier/db";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@cashier/db";
import { randomUUID } from "node:crypto";
import {
  branchSettings,
  items,
  orderLineAllocations,
  orderLines,
  orders,
  refundLines,
  refundLineAllocations,
  refunds,
  shifts,
  users,
  wasteEntries,
} from "@cashier/db";
import { InventoryRepository } from "../inventory/inventory.repository.js";
import { InventoryTransaction } from "../inventory/inventory.service.js";

export class RefundsRepository {
  constructor(private db: Db) {}

  async refundPasswordHash() {
    const [row] = await this.db
      .select({ hash: branchSettings.refundPasswordHash })
      .from(branchSettings)
      .where(branchCondition(branchSettings));
    return row?.hash ?? null;
  }

  async saveRefundPasswordHash(hash: string) {
    await this.db
      .insert(branchSettings)
      .values(branchValues({ id: randomUUID(), refundPasswordHash: hash }))
      .onDuplicateKeyUpdate({
        set: { refundPasswordHash: hash, updatedAt: new Date() },
      });
  }

  transaction<T>(
    fn: (
      repo: RefundsRepository,
      inventory: InventoryTransaction,
    ) => Promise<T>,
  ): Promise<T> {
    return branchTransaction(this.db, (tx) => {
      const transactionDb = tx as unknown as Db;
      return fn(
        new RefundsRepository(transactionDb),
        new InventoryTransaction(new InventoryRepository(transactionDb)),
      );
    });
  }

  async findOpenShiftForCashier(cashierId: string) {
    const [row] = await this.db
      .select({ id: shifts.id })
      .from(shifts)
      .where(
        branchCondition(
          shifts,
          and(eq(shifts.openSlot, 1), eq(shifts.cashierUserId, cashierId)),
        ),
      )
      .for("update");
    return row;
  }

  async lockOrder(id: string) {
    const [row] = await this.db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        subtotal: orders.subtotal,
        discountAmount: orders.discountAmount,
        total: orders.total,
      })
      .from(orders)
      .where(branchCondition(orders, eq(orders.id, id)))
      .for("update");
    return row;
  }

  async findOrder(id: string) {
    const [row] = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(branchCondition(orders, eq(orders.id, id)));
    return row;
  }

  lockOrderLines(orderId: string, lineIds: string[]) {
    if (lineIds.length === 0) return Promise.resolve([]);
    return this.db
      .select({
        id: orderLines.id,
        orderId: orderLines.orderId,
        type: orderLines.type,
        itemId: orderLines.itemId,
        externalProductId: orderLines.externalProductId,
        externalSizeId: orderLines.externalSizeId,
        productName: orderLines.productName,
        sizeName: orderLines.sizeName,
        quantity: orderLines.quantity,
        unitPrice: orderLines.unitPrice,
        lineSubtotal: orderLines.lineSubtotal,
      })
      .from(orderLines)
      .where(
        branchCondition(
          orderLines,
          and(
            eq(orderLines.orderId, orderId),
            inArray(
              orderLines.id,
              [...lineIds].sort((a, b) => (a).localeCompare(b)),
            ),
          ),
        ),
      )
      .orderBy(asc(orderLines.id))
      .for("update");
  }

  refundedQuantities(lineIds: string[]) {
    if (lineIds.length === 0) return Promise.resolve([]);
    return this.db
      .select({
        orderLineId: refundLines.orderLineId,
        quantity: sql<string>`CAST(SUM(${refundLines.quantity}) AS DECIMAL(14,3))`,
        grossAmount: sql<string>`CAST(SUM(${refundLines.grossAmount}) AS DECIMAL(12,2))`,
      })
      .from(refundLines)
      .where(
        branchCondition(refundLines, inArray(refundLines.orderLineId, lineIds)),
      )
      .groupBy(refundLines.orderLineId)
      .for("update");
  }

  refundedQuantitiesForOrder(orderId: string) {
    return this.db
      .select({
        orderLineId: refundLines.orderLineId,
        refundedQuantity: sql<string>`CAST(SUM(${refundLines.quantity}) AS DECIMAL(14,3))`,
      })
      .from(refundLines)
      .innerJoin(
        orderLines,
        branchCondition(orderLines, eq(refundLines.orderLineId, orderLines.id)),
      )
      .where(branchCondition(refundLines, eq(orderLines.orderId, orderId)))
      .groupBy(refundLines.orderLineId)
      .orderBy(asc(refundLines.orderLineId));
  }

  async financialTotals(orderId: string) {
    const [row] = await this.db
      .select({
        gross: sql<string>`CAST(COALESCE(SUM(${refundLines.grossAmount}), 0) AS DECIMAL(12,2))`,
        refunded: sql<string>`CAST(COALESCE(SUM(${refundLines.refundAmount}), 0) AS DECIMAL(12,2))`,
      })
      .from(refundLines)
      .innerJoin(
        refunds,
        branchCondition(refunds, eq(refundLines.refundId, refunds.id)),
      )
      .where(branchCondition(refundLines, eq(refunds.orderId, orderId)));
    return row;
  }

  async findByClientRequestId(clientRequestId: string) {
    const [row] = await this.db
      .select({
        id: refunds.id,
        cashierId: refunds.cashierId,
        requestFingerprint: refunds.requestFingerprint,
      })
      .from(refunds)
      .where(
        branchCondition(refunds, eq(refunds.clientRequestId, clientRequestId)),
      );
    return row;
  }

  /**
   * A part sold before stock existed was saved at cost 0; once stock settled
   * it, its unit cost is the average of what settled it (an unsettled
   * remainder still counts as 0).
   */
  allocations(orderLineId: string) {
    return this.db
      .select({
        id: orderLineAllocations.id,
        itemId: orderLineAllocations.itemId,
        itemName: orderLineAllocations.itemName,
        quantity: orderLineAllocations.quantity,
        unitCost: sql<string>`CASE
          WHEN ${orderLineAllocations.batchId} IS NOT NULL THEN ${orderLineAllocations.unitCost}
          ELSE CAST(ROUND(COALESCE((
            SELECT SUM(d.quantity * d.unit_cost)
            FROM ${branchTable("stock_deficit_allocations")} d
            WHERE d.deficit_movement_id = ${orderLineAllocations.stockMovementId}
          ), 0) / ${orderLineAllocations.quantity}, 6) AS DECIMAL(16,6))
        END`,
      })
      .from(orderLineAllocations)
      .where(
        branchCondition(
          orderLineAllocations,
          eq(orderLineAllocations.orderLineId, orderLineId),
        ),
      )
      .orderBy(asc(orderLineAllocations.id));
  }

  returnedAllocationQuantities(orderLineAllocationIds: string[]) {
    if (orderLineAllocationIds.length === 0) return Promise.resolve([]);
    return this.db
      .select({
        orderLineAllocationId: refundLineAllocations.orderLineAllocationId,
        quantity: sql<string>`CAST(SUM(${refundLineAllocations.quantity}) AS DECIMAL(14,3))`,
      })
      .from(refundLineAllocations)
      .where(
        branchCondition(
          refundLineAllocations,
          inArray(
            refundLineAllocations.orderLineAllocationId,
            orderLineAllocationIds,
          ),
        ),
      )
      .groupBy(refundLineAllocations.orderLineAllocationId);
  }

  async createRefund(data: Omit<typeof refunds.$inferInsert, "branchId">) {
    const [result] = await this.db.insert(refunds).values(branchValues(data)).$returningId();
    return result.id;
  }

  async createLine(data: Omit<typeof refundLines.$inferInsert, "branchId">) {
    const [result] = await this.db
      .insert(refundLines)
      .values(branchValues(data)).$returningId();
    return result.id;
  }

  createReturnAllocation(data: Omit<typeof refundLineAllocations.$inferInsert, "branchId">) {
    return this.db.insert(refundLineAllocations).values(branchValues(data));
  }

  createWaste(data: Omit<typeof wasteEntries.$inferInsert, "branchId">) {
    return this.db.insert(wasteEntries).values(branchValues(data));
  }

  updateTotalCost(id: string, totalCostReturned: string) {
    return this.db
      .update(refunds)
      .set({ totalCostReturned })
      .where(branchCondition(refunds, eq(refunds.id, id)));
  }

  list(limit = 100) {
    return this.db
      .select({
        id: refunds.id,
        orderId: refunds.orderId,
        orderNumber: orders.orderNumber,
        shiftId: refunds.shiftId,
        cashierId: refunds.cashierId,
        cashierName: users.name,
        reason: refunds.reason,
        amount: refunds.amount,
        totalCostReturned: refunds.totalCostReturned,
        isAdminRefund: refunds.isAdminRefund,
        createdAt: refunds.createdAt,
      })
      .from(refunds)
      .innerJoin(
        orders,
        branchCondition(orders, eq(refunds.orderId, orders.id)),
      )
      .innerJoin(users, eq(refunds.cashierId, users.id))
      .where(branchCondition(refunds))
      .orderBy(desc(refunds.createdAt), desc(refunds.id))
      .limit(limit);
  }

  async find(id: string) {
    const [row] = await this.db
      .select({
        id: refunds.id,
        orderId: refunds.orderId,
        orderNumber: orders.orderNumber,
        shiftId: refunds.shiftId,
        cashierId: refunds.cashierId,
        cashierName: users.name,
        reason: refunds.reason,
        amount: refunds.amount,
        totalCostReturned: refunds.totalCostReturned,
        isAdminRefund: refunds.isAdminRefund,
        createdAt: refunds.createdAt,
      })
      .from(refunds)
      .innerJoin(
        orders,
        branchCondition(orders, eq(refunds.orderId, orders.id)),
      )
      .innerJoin(users, eq(refunds.cashierId, users.id))
      .where(branchCondition(refunds, eq(refunds.id, id)));
    return row;
  }

  listLines(refundId: string) {
    return (
      this.db
        .select({
          id: refundLines.id,
          orderLineId: refundLines.orderLineId,
          type: refundLines.type,
          productName: refundLines.productName,
          sizeName: refundLines.sizeName,
          quantity: refundLines.quantity,
          unitPrice: refundLines.unitPrice,
          grossAmount: refundLines.grossAmount,
          refundAmount: refundLines.refundAmount,
          stockAction: refundLines.stockAction,
          returnedCost: refundLines.returnedCost,
          itemCode: items.code,
        })
        .from(refundLines)
        // order_lines.item_id references one items.id row. Keep that 1:1
        // relationship if the schema changes so this join cannot multiply lines.
        .leftJoin(
          orderLines,
          branchCondition(
            orderLines,
            eq(refundLines.orderLineId, orderLines.id),
          ),
        )
        .leftJoin(
          items,
          branchCondition(items, eq(orderLines.itemId, items.id)),
        )
        .where(branchCondition(refundLines, eq(refundLines.refundId, refundId)))
        .orderBy(asc(refundLines.id))
    );
  }
}
