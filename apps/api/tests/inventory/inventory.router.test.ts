import { testId } from "@cashier/shared/test-support";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { requireRole } from "@cashier/server-core";
import { errorHandler } from "@cashier/server-core";
import type { InventoryController } from "../../src/modules/inventory/inventory.controller.js";
import { inventoryRouter } from "../../src/modules/inventory/inventory.router.js";

function appWithStubs(controller: InventoryController, role = "cashier") {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: testId(9), name: "Cashier", role };
    next();
  });
  app.use(express.json(), inventoryRouter(controller, requireRole("admin")));
  app.use(errorHandler);
  return app;
}

describe("inventory route authorization", () => {
  it("blocks cashiers from main-warehouse stock but allows cafe stock", async () => {
    const controller = {
      stock: () => (_req: unknown, res: { json: (body: unknown) => void }) =>
        res.json([]),
    } as unknown as InventoryController;
    const app = appWithStubs(controller);

    const main = await request(app).get("/main/stock");
    expect(main.status).toBe(403);

    const cafe = await request(app).get("/cafe/stock");
    expect(cafe.status).toBe(200);
  });
});
