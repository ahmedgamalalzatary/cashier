import { beforeEach, it, testId, testBranchValues } from "../support/ids.js";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { describe, expect, vi } from "vitest";
import { createOrder, getOrder, listOrders } from "../../../../apps/web/src/services/orders-service";
import { createRefund, getRefund } from "../../../../apps/web/src/services/refunds-service";
import { getCurrentShift, closeShift } from "../../../../apps/web/src/services/shifts-service";
import { createExpense, createExpenseCategory } from "../../../../apps/web/src/services/expenses-service";
import { createPurchase, getPurchase } from "../../../../apps/web/src/services/purchases-service";
import { createDirectTransfer, getTransfer } from "../../../../apps/web/src/services/transfers-service";
import { createPurchaseFixture } from "../support/purchases-fixtures.js";
import request from "supertest";
import { eq } from "drizzle-orm";
import { createApp } from "../../../../apps/api/src/app.js";
import {
  branches,
  categories,
  externalCategories,
  externalProductIngredients,
  externalProducts,
  items,
  orders,
  stockBatches,
  stockMovements,
} from "@cashier/db";
import { appOptions, db, nextTestItemCode } from "../support/api-setup.js";
import { loginAs } from "../support/api-helpers.js";
import { TEST_REFUND_PASSWORD } from "../support/refunds-fixtures.js";

const app = createApp(db, appOptions);
let cashier: { readonly Authorization: string };
// cost figures are admin-only (spec §2), so cost checks re-read as admin
let admin: { readonly Authorization: string; readonly "X-Branch-Id": string };

beforeEach(async () => {
  cashier = await loginAs(app, "cashier");
  admin = await loginAs(app, "admin");
  await request(app)
    .post("/api/shifts/open")
    .set(cashier)
    .send({ openingFloat: 0 })
    .expect(201);
});

async function fixture() {
  const [main] = await db.insert(categories).values(testBranchValues({ name: "مشروبات" })).$returningId();
  const [sub] = await db
    .insert(categories)
    .values(testBranchValues({ name: "قهوة", parentId: main.id })).$returningId();
  const [item] = await db
    .insert(items)
    .values(testBranchValues({
      code: nextTestItemCode(),
      name: "تركي سنجل",
      categoryId: sub.id,
      type: "resale",
      stockUnit: "فنجان",
      sellingPrice: "35.00",
    })).$returningId();
  for (const [quantity, cost, date] of [
    [1, 3, "2026-09-01"],
    [10, 5, "2026-09-02"],
  ] as const) {
    const [batch] = await db
      .insert(stockBatches)
      .values(testBranchValues({
        itemId: item.id,
        warehouse: "cafe",
        initialQuantity: quantity.toFixed(3),
        remainingQuantity: quantity.toFixed(3),
        unitCost: cost.toFixed(6),
        receivedAt: new Date(date),
        sourceType: "transfer_in",
      })).$returningId();
    await db
      .insert(stockMovements)
      .values(testBranchValues({
        itemId: item.id,
        warehouse: "cafe",
        batchId: batch.id,
        movementType: "transfer_in",
        quantity: quantity.toFixed(3),
        unitCost: cost.toFixed(6),
        occurredAt: new Date(date),
      }));
  }
  return { id: item.id, mainId: main.id, subId: sub.id };
}

const body = (itemId: string, quantity = 2) => ({
  clientRequestId: randomUUID(),
  lines: [{ type: "item", itemId, quantity }],
  discount: { type: "fixed", value: 5 },
  cashReceived: 100,
});

// Keep the real web serializers, HTTP methods, routes, middleware and DB.
// Only the origin and browser credentials come from this test harness.
async function withWebClient(run: (signIn: (actor: typeof cashier) => void) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing HTTP listener");
  let actor = cashier;
  const send = globalThis.fetch;
  const transport = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    for (const [key, value] of Object.entries(actor)) headers.set(key, value);
    return send(`http://127.0.0.1:${address.port}${url.pathname}${url.search}`, {
      ...init, headers,
    });
  });
  try {
    await run((credentials) => { actor = credentials; });
  } finally {
    transport.mockRestore();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("web services against the running cashier API", () => {
  it("reconciles a cashier's sale, partial refund and expense at close", async () => {
    const item = await fixture();
    await withWebClient(async (signIn) => {
      signIn(admin);
      const category = await createExpenseCategory("Delivery");
      signIn(cashier);
      const shift = await getCurrentShift();
      const sale = await createOrder({
        clientRequestId: randomUUID(),
        lines: [{ type: "item", itemId: item.id, quantity: 2 }],
        discount: { type: "fixed", value: 5 },
        cashReceived: 100,
      });
      expect(sale.total).toBe("65.00");
      expect(sale).not.toHaveProperty("totalCost");
      expect((await listOrders())[0]).not.toHaveProperty("totalCost");
      const refund = await createRefund({
        clientRequestId: randomUUID(), orderId: sale.id, reason: "Returned one",
        adminPassword: TEST_REFUND_PASSWORD,
        lines: [{ orderLineId: sale.lines[0].id, quantity: 1, stockAction: "return_to_stock" }],
      });
      expect(refund.amount).toBe("32.50");
      expect((await getRefund(refund.id)).lines[0]).not.toHaveProperty("returnedCost");
      const detail = await getOrder(sale.id);
      expect(detail.refundedAmount).toBe("32.50");
      expect(detail.lines[0]).not.toHaveProperty("totalCost");
      expect(detail.lines[0].allocations[0]).not.toHaveProperty("unitCost");
      await createExpense({ clientRequestId: randomUUID(), categoryId: category.id, amount: 5, note: null });
      expect(await closeShift(shift!.id, 27.5)).toMatchObject({
        status: "closed", expectedCash: "27.50", actualCash: "27.50",
      });
      signIn(admin);
      expect((await getOrder(sale.id)).totalCost).toBe("8.00");
      expect((await getRefund(refund.id)).totalCostReturned).toBe("3.00");
    });
  });

  it("links the transfer to the purchased stock and hides its costs from the cashier", async () => {
    const { supplierId, itemId } = await createPurchaseFixture();
    await withWebClient(async (signIn) => {
      signIn(admin);
      const invoice = await createPurchase({
        clientRequestId: randomUUID(), supplierId, invoiceNumber: null,
        purchasedAt: "2026-07-19", paidAmount: 0, notes: null,
        lines: [{ itemId, quantity: 3, unitMode: "stock", unitPrice: 10, toCafeQuantity: 0 }],
      });
      const transfer = await createDirectTransfer({
        purchaseInvoiceId: invoice.id, notes: null, lines: [{ itemId, quantity: 2 }],
      });
      expect((await getPurchase(invoice.id)).lines[0]).toMatchObject({
        itemId, transferredToCafeQuantity: "2.000",
      });
      expect((await getTransfer(transfer.transferId)).totalCost).toBe("20.00");
      signIn(cashier);
      const detail = await getTransfer(transfer.transferId);
      expect(detail.lines[0]).toMatchObject({ itemId, quantity: "2.000" });
      expect(detail.lines[0]).not.toHaveProperty("unitCost");
      expect(detail.lines[0]).not.toHaveProperty("lineCost");
      expect(detail).not.toHaveProperty("totalCost");
    });
  });
});

describe("local resale POS", () => {
  it("lists priced resale items and their category tree for cashiers without an external cache", async () => {
    const f = await fixture();
    const [other] = await db.insert(branches).values({ name: "Other" }).$returningId();
    const [foreignCategory] = await db
      .insert(categories)
      .values({ branchId: other.id, name: "Other" }).$returningId();
    await db
      .insert(items)
      .values({
        branchId: other.id,
        code: nextTestItemCode(),
        name: "Foreign",
        categoryId: foreignCategory.id,
        type: "resale",
        sellingPrice: "99.00",
        stockUnit: "قطعة",
      });
    await db
      .insert(items)
      .values(testBranchValues({
        code: nextTestItemCode(),
        name: "Ingredient",
        categoryId: f.subId,
        type: "raw",
        stockUnit: "جم",
      }));
    const response = await request(app)
      .get("/api/products/local")
      .set(cashier)
      .expect(200);
    expect(response.body.products).toEqual([
      {
        id: f.id,
        name: "تركي سنجل",
        categoryId: f.subId,
        sellingPrice: "35.00",
        stockUnit: "فنجان",
      },
    ]);
    expect(response.body.categories).toEqual(
      expect.arrayContaining([
        { id: f.mainId, name: "مشروبات", parentId: null },
        { id: f.subId, name: "قهوة", parentId: f.mainId },
      ]),
    );
    await request(app).get("/api/products/local").expect(401);
    const pos = await request(app)
      .get("/api/products?all=true&pos=true")
      .set(cashier)
      .expect(200);
    expect(pos.body).toMatchObject({
      products: [],
      localProducts: [{ id: f.id, sellingPrice: "35.00" }],
      localCategories: [{ id: f.mainId }, { id: f.subId }],
    });
  });

  it("sells without a recipe at the server price, consumes FIFO cafe stock, and replays without another deduction", async () => {
    const f = await fixture();
    const input = body(f.id);
    const response = await request(app)
      .post("/api/orders")
      .set(cashier)
      .send(input)
      .expect(201);
    expect(response.body).toMatchObject({
      subtotal: "70.00",
      total: "65.00",
      changeAmount: "35.00",
      isNegativeStock: false,
      lines: [
        {
          type: "item",
          itemId: f.id,
          recipeId: null,
          productName: "تركي سنجل",
          unitPrice: "35.00",
          quantity: "2.000",
          modifiers: [],
        },
      ],
    });
    expect(
      response.body.lines[0].allocations.map(
        (row: { quantity: string; unitCost?: string }) => [row.quantity, row.unitCost],
      ),
    ).toEqual([
      ["1.000", undefined],
      ["1.000", undefined],
    ]);
    // costs stay behind the cashier cut; admins read them on the order
    const asAdmin = await request(app)
      .get(`/api/orders/${response.body.id}`)
      .set(admin);
    expect(asAdmin.body.totalCost).toBe("8.00");
    expect(asAdmin.body.lines[0].allocations.map(
      (row: { quantity: string; unitCost: string }) => [row.quantity, row.unitCost],
    )).toEqual([
      ["1.000", "3.000000"],
      ["1.000", "5.000000"],
    ]);
    const replay = await request(app)
      .post("/api/orders")
      .set(cashier)
      .send({
        ...input,
        lines: [
          { type: "item", itemId: f.id, quantity: 1 },
          { type: "item", itemId: f.id, quantity: 1 },
        ],
      })
      .expect(201);
    expect(replay.body.id).toBe(response.body.id);
    const movements = await db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.movementType, "sale"));
    expect(movements.map((row) => [row.warehouse, row.quantity])).toEqual([
      ["cafe", "-1.000"],
      ["cafe", "-1.000"],
    ]);
  });

  it("returns sold units at their original FIFO cost even after the item price changes", async () => {
    const f = await fixture();
    const sale = await request(app)
      .post("/api/orders")
      .set(cashier)
      .send(body(f.id))
      .expect(201);
    await db
      .update(items)
      .set({ sellingPrice: "99.00" })
      .where(eq(items.id, f.id));
    const refund = await request(app)
      .post("/api/refunds")
      .set(cashier)
      .send({
        clientRequestId: randomUUID(),
        orderId: sale.body.id,
        reason: "إرجاع",
        adminPassword: TEST_REFUND_PASSWORD,
        lines: [
          {
            orderLineId: sale.body.lines[0].id,
            quantity: 1,
            stockAction: "return_to_stock",
          },
        ],
      })
      .expect(201);
    expect(refund.body).toMatchObject({
      amount: "32.50",
    });
    // costs stay behind the cashier cut; admins read them on the refund
    const refundAsAdmin = await request(app)
      .get(`/api/refunds/${refund.body.id}`)
      .set(admin);
    expect(refundAsAdmin.body.totalCostReturned).toBe("3.00");
    const returns = await db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.movementType, "refund_return"));
    expect(
      returns.map((row) => [
        row.itemId,
        row.warehouse,
        row.quantity,
        row.unitCost,
      ]),
    ).toEqual([[f.id, "cafe", "1.000", "3.000000"]]);
  });

  it("keeps local and imported identities separate in a mixed order and consumes their shared stock", async () => {
    const f = await fixture();
    const now = new Date();
    await db
      .insert(externalCategories)
      .values(testBranchValues({
        externalId: 1,
        nameAr: "خارجي",
        nameEn: "External",
        descriptionAr: null,
        descriptionEn: null,
        isActive: true,
        isVisible: true,
        displayOrder: 1,
        isCurrent: true,
        syncedAt: now,
      }));
    await db
      .insert(externalProducts)
      .values(testBranchValues({
        externalId: 1,
        externalCategoryId: 1,
        nameAr: "منتج خارجي",
        nameEn: "External product",
        descriptionAr: null,
        descriptionEn: null,
        imageUrl: null,
        price: "20.00",
        discountPercentage: null,
        discountStart: null,
        discountEnd: null,
        calories: 0,
        pointsReward: 0,
        isAvailable: true,
        isVisible: true,
        isCurrent: true,
        syncedAt: now,
      }));
    await db
      .insert(externalProductIngredients)
      .values(testBranchValues({ externalProductId: 1, itemId: f.id, quantity: "1.000" }));
    const response = await request(app)
      .post("/api/orders")
      .set(cashier)
      .send({
        ...body(f.id, 1),
        lines: [
          { type: "item", itemId: f.id, quantity: 1 },
          {
            type: "external_product",
            externalProductId: 1,
            externalSizeId: null,
            quantity: 1,
            modifiers: [],
          },
        ],
      })
      .expect(201);
    expect(response.body).toMatchObject({
      subtotal: "55.00",
      total: "50.00",
      lines: [
        {
          type: "item",
          itemId: f.id,
          externalProductId: null,
          unitPrice: "35.00",
        },
        {
          type: "external_product",
          itemId: null,
          externalProductId: 1,
          unitPrice: "20.00",
        },
      ],
    });
    // the combined FIFO cost is admin eyes only
    const asAdmin = await request(app)
      .get(`/api/orders/${response.body.id}`)
      .set(admin);
    expect(asAdmin.body.totalCost).toBe("8.00");
  });

  it("flags a cafe deficit while leaving main stock untouched", async () => {
    const f = await fixture();
    await db
      .insert(stockBatches)
      .values(testBranchValues({
        itemId: f.id,
        warehouse: "main",
        initialQuantity: "100.000",
        remainingQuantity: "100.000",
        unitCost: "0.000000",
        receivedAt: new Date(),
        sourceType: "stocktake_surplus",
      }));
    const response = await request(app)
      .post("/api/orders")
      .set(cashier)
      .send({ ...body(f.id, 15), cashReceived: 600 })
      .expect(201);
    expect(response.body).toMatchObject({
      isNegativeStock: true,
      lines: [{ hasStockDeficit: true }],
    });
    const main = await db
      .select()
      .from(stockBatches)
      .where(eq(stockBatches.warehouse, "main"));
    expect(main[0].remainingQuantity).toBe("100.000");
  });

  it("rejects client prices and malformed local selections", async () => {
    const f = await fixture();
    for (const line of [
      { type: "item", itemId: f.id, quantity: 1, sellingPrice: 1 },
      { type: "item", itemId: f.id, quantity: 0 },
      { type: "item", itemId: f.id, quantity: 1.5 },
      { type: "item", itemId: 0, quantity: 1 },
    ]) {
      await request(app)
        .post("/api/orders")
        .set(cashier)
        .send({ ...body(f.id), lines: [line] })
        .expect(400);
    }
    expect(await db.select().from(orders)).toHaveLength(0);
  });

  it("rejects inactive, raw, unpriced, unknown, and foreign-branch items without saving a sale", async () => {
    const f = await fixture();
    for (const changes of [
      { isActive: false },
      { isActive: true, type: "raw" as const, sellingPrice: null },
      { type: "resale" as const, sellingPrice: null },
    ]) {
      await db.update(items).set(changes).where(eq(items.id, f.id));
      const response = await request(app)
        .post("/api/orders")
        .set(cashier)
        .send(body(f.id));
      expect(response.status).toBe(409);
    }
    await request(app)
      .post("/api/orders")
      .set(cashier)
      .send(body(testId(999999)))
      .expect(404);
    const [other] = await db.insert(branches).values({ name: "Other" }).$returningId();
    const [foreignCategory] = await db
      .insert(categories)
      .values({ branchId: other.id, name: "Other" }).$returningId();
    const [foreign] = await db
      .insert(items)
      .values({
        branchId: other.id,
        code: nextTestItemCode(),
        name: "Foreign",
        categoryId: foreignCategory.id,
        type: "resale",
        sellingPrice: "99.00",
        stockUnit: "قطعة",
      }).$returningId();
    await request(app)
      .post("/api/orders")
      .set(cashier)
      .send(body(foreign.id))
      .expect(404);
    expect(await db.select().from(orders)).toHaveLength(0);
  });
});
