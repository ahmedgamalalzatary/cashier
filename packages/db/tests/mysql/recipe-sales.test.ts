import { beforeEach, it, testBranchValues } from "../support/ids.js";
import { randomUUID } from "node:crypto";
import { describe, expect } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { createApp } from "../../../../apps/api/src/app.js";
import {
  categories,
  items,
  preparations,
  stockBatches,
  stockMovements,
} from "@cashier/db";
import { appOptions, db, nextTestItemCode } from "../support/api-setup.js";
import { loginAs } from "../support/api-helpers.js";

const app = createApp(db, appOptions);
let admin: { readonly Authorization: string };
let cashier: { readonly Authorization: string };

beforeEach(async () => {
  admin = await loginAs(app, "admin");
  cashier = await loginAs(app, "cashier");
});

async function createItem(
  categoryId: string,
  name: string,
  type: "raw" | "prepared",
  stockUnit: string,
) {
  const [item] = await db
    .insert(items)
    .values(
      testBranchValues({
        code: nextTestItemCode(),
        name,
        categoryId,
        type,
        stockUnit,
      }),
    )
    .$returningId();
  return item.id;
}

async function receive(itemId: string, quantity: string, unitCost: string) {
  const receivedAt = new Date("2026-09-01");
  const [batch] = await db
    .insert(stockBatches)
    .values(
      testBranchValues({
        itemId,
        warehouse: "cafe",
        initialQuantity: quantity,
        remainingQuantity: quantity,
        unitCost,
        receivedAt,
        sourceType: "transfer_in",
      }),
    )
    .$returningId();
  await db.insert(stockMovements).values(
    testBranchValues({
      itemId,
      warehouse: "cafe",
      batchId: batch.id,
      movementType: "transfer_in",
      quantity,
      unitCost,
      occurredAt: receivedAt,
    }),
  );
}

/** A cake recipe: 1 kg of flour makes 4 cakes, each sold for 50. */
async function cake(sellingPrice: number | null = 50) {
  const [category] = await db
    .insert(categories)
    .values(testBranchValues({ name: "حلويات" }))
    .$returningId();
  const flour = await createItem(category.id, "دقيق", "raw", "كجم");
  const output = await createItem(category.id, "كيكة جاهزة", "prepared", "قطعة");
  const body = {
    type: "prepared",
    name: "كيكة",
    categoryId: category.id,
    outputItemId: output,
    baseYield: 4,
    sellingPrice,
    ingredients: [{ itemId: flour, quantity: 1 }],
  };
  const created = await request(app)
    .post("/api/recipes")
    .set(admin)
    .send(body)
    .expect(201);
  return {
    recipeId: created.body.id as string,
    categoryId: category.id,
    flour,
    output,
    body,
  };
}

const sell = (itemId: string, quantity: number) =>
  request(app)
    .post("/api/orders")
    .set(admin)
    .send({
      clientRequestId: randomUUID(),
      lines: [{ type: "item", itemId, quantity }],
      discount: null,
      cashReceived: 1000,
    });

async function stock(itemId: string) {
  const rows = await db
    .select({ quantity: stockMovements.quantity })
    .from(stockMovements)
    .where(eq(stockMovements.itemId, itemId));
  return rows.reduce((sum, row) => sum + Number(row.quantity), 0);
}

describe("selling a recipe", () => {
  it("lists only active recipes that have a price, without their cost", async () => {
    const f = await cake();
    const listed = await request(app)
      .get("/api/products/local")
      .set(cashier)
      .expect(200);
    expect(listed.body.products).toEqual([
      {
        id: f.output,
        name: "كيكة",
        categoryId: f.categoryId,
        sellingPrice: "50.00",
        stockUnit: "قطعة",
        fromRecipe: true,
      },
    ]);

    await request(app)
      .put(`/api/recipes/${f.recipeId}`)
      .set(admin)
      .send({ ...f.body, sellingPrice: null })
      .expect(200);
    const unpriced = await request(app).get("/api/products/local").set(cashier);
    expect(unpriced.body.products).toEqual([]);
    expect((await sell(f.output, 1)).status).toBe(409);
  });

  it("stops selling a recipe that was switched off", async () => {
    const f = await cake();
    await request(app)
      .delete(`/api/recipes/${f.recipeId}`)
      .set(admin)
      .expect(200);
    const listed = await request(app).get("/api/products/local").set(cashier);
    expect(listed.body.products).toEqual([]);
    expect((await sell(f.output, 1)).status).toBe(409);
  });

  it("returns the selling price with the recipe", async () => {
    const f = await cake(12.5);
    const recipe = await request(app)
      .get(`/api/recipes/${f.recipeId}`)
      .set(admin)
      .expect(200);
    expect(recipe.body.sellingPrice).toBe("12.50");
  });

  it("takes ready stock and leaves the ingredients alone", async () => {
    const f = await cake();
    await receive(f.flour, "10.000", "20.000000");
    await receive(f.output, "3.000", "6.000000");

    const sale = await sell(f.output, 2);

    expect(sale.status).toBe(201);
    expect(sale.body).toMatchObject({
      total: "100.00",
      totalCost: "12.00",
      isNegativeStock: false,
    });
    expect(sale.body.lines[0]).toMatchObject({
      type: "item",
      itemId: f.output,
      recipeId: f.recipeId,
      productName: "كيكة",
      unitPrice: "50.00",
    });
    expect(await stock(f.output)).toBe(1);
    expect(await stock(f.flour)).toBe(10);
    expect(await db.select().from(preparations)).toHaveLength(0);
  });

  it("makes what is not ready from the ingredients", async () => {
    const f = await cake();
    await receive(f.flour, "10.000", "20.000000");
    await receive(f.output, "1.000", "6.000000");

    const sale = await sell(f.output, 3);

    expect(sale.status).toBe(201);
    // 1 ready at 6, and 2 made from 0.5 kg of flour at 20
    expect(sale.body).toMatchObject({
      total: "150.00",
      totalCost: "16.00",
      isNegativeStock: false,
    });
    expect(await stock(f.output)).toBe(0);
    expect(await stock(f.flour)).toBe(9.5);
  });

  it("shares ready stock between two lines of the same recipe", async () => {
    const f = await cake();
    await receive(f.flour, "10.000", "20.000000");
    await receive(f.output, "1.000", "6.000000");
    const sale = await request(app)
      .post("/api/orders")
      .set(admin)
      .send({
        clientRequestId: randomUUID(),
        lines: [
          { type: "item", itemId: f.output, quantity: 1 },
          { type: "item", itemId: f.output, quantity: 1, note: "بدون سكر" },
        ],
        discount: null,
        cashReceived: 1000,
      });
    expect(sale.status).toBe(201);
    expect(sale.body.totalCost).toBe("11.00");
    expect(await stock(f.output)).toBe(0);
    expect(await stock(f.flour)).toBe(9.75);
  });

  it("still sells when the ingredients run short, and flags the order", async () => {
    const f = await cake();
    const sale = await sell(f.output, 4);
    expect(sale.status).toBe(201);
    expect(sale.body.isNegativeStock).toBe(true);
    expect(sale.body.lines[0].hasStockDeficit).toBe(true);
    expect(await stock(f.flour)).toBe(-1);
    expect(await stock(f.output)).toBe(0);
  });

  it("keeps preparations made by a sale out of the kitchen's log", async () => {
    const f = await cake();
    await receive(f.flour, "10.000", "20.000000");
    await sell(f.output, 1).expect(201);
    await request(app)
      .post(`/api/recipes/${f.recipeId}/prepare`)
      .set(admin)
      .send({ quantity: 4, notes: null })
      .expect(201);

    expect(await db.select().from(preparations)).toHaveLength(2);
    const log = await request(app)
      .get("/api/recipes/preparations")
      .set(admin)
      .expect(200);
    expect(log.body).toHaveLength(1);
    expect(log.body[0].producedQuantity).toBe("4.000");
  });

  it("puts a refunded piece back as a finished piece at what it cost", async () => {
    const f = await cake();
    await receive(f.flour, "10.000", "20.000000");
    const sale = await sell(f.output, 2).expect(201);
    const refund = await request(app)
      .post("/api/refunds")
      .set(admin)
      .send({
        clientRequestId: randomUUID(),
        orderId: sale.body.id,
        reason: "رجعت",
        lines: [
          {
            orderLineId: sale.body.lines[0].id,
            quantity: 1,
            stockAction: "return_to_stock",
          },
        ],
      });
    expect(refund.status).toBe(201);
    expect(refund.body).toMatchObject({
      amount: "50.00",
      totalCostReturned: "5.00",
    });
    expect(await stock(f.output)).toBe(1);
    expect(await stock(f.flour)).toBe(9.5);
  });

  it("refuses a price when one piece uses too little of an ingredient to record", async () => {
    const f = await cake(null);
    const response = await request(app)
      .put(`/api/recipes/${f.recipeId}`)
      .set(admin)
      .send({ ...f.body, baseYield: 10_000, sellingPrice: 5 });
    expect(response.status).toBe(400);
    expect(response.body.error).toContain("دقيق");
  });
});
