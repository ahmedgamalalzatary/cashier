import { testId } from "@cashier/shared/test-support";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler, HttpError } from "@cashier/server-core";
import type { OrdersController } from "../../src/modules/orders/orders.controller.js";
import { OrdersController as RealOrdersController } from "../../src/modules/orders/orders.controller.js";
import type { OrdersService } from "../../src/modules/orders/orders.service.js";
import type { ExternalOrdersRepository } from "../../src/modules/orders/external-orders.repository.js";
import { ordersRouter } from "../../src/modules/orders/orders.router.js";

function appWithStubs(controller: OrdersController, role = "cashier") {
  const app = express();
  app.use((req, _res, next) => {
    req.user = {
      id: testId(7),
      name: "Cashier",
      role: role as "admin" | "cashier",
      branchId: role === "cashier" ? 1 : null,
      isSuperAdmin: false,
    };
    next();
  });
  app.use(express.json(), ordersRouter(controller));
  app.use(errorHandler);
  return app;
}

const validBody = {
  clientRequestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  lines: [
    {
      type: "external_product",
      externalProductId: 1,
      externalSizeId: null,
      quantity: 1,
      modifiers: [],
    },
  ],
  discount: null,
  cashReceived: 20,
};

describe("order route authorization", () => {
  it.each(["admin", "cashier"])("applies %s visibility to list, detail and creation", async (role) => {
    const order = { id: testId(5), total: "20.00", totalCost: "8.00" };
    const service = {
      list: async () => [order],
      get: async () => order,
      create: async () => order,
    } as unknown as OrdersService;
    const app = appWithStubs(new RealOrdersController(service, {} as ExternalOrdersRepository), role);
    const visible = role === "admin" ? order : { id: testId(5), total: "20.00" };
    await request(app).get("/").expect(200, [visible]);
    await request(app).get(`/${order.id}`).expect(200, visible);
    await request(app).post("/").send(validBody).expect(201, visible);
  });
});

describe("order controller wiring", () => {
  it("creates with the parsed input and the full actor for 201", async () => {
    const service = {
      create: vi.fn(async () => ({ id: testId(5) })),
    } as unknown as OrdersService;
    const externalOrders = {} as ExternalOrdersRepository;
    const app = appWithStubs(
      new RealOrdersController(service, externalOrders),
    );

    const response = await request(app).post("/").send(validBody);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: testId(5) });
    expect(service.create).toHaveBeenCalledWith(
      validBody,
      expect.objectContaining({ id: testId(7), role: "cashier" }),
    );
  });

  it("paginates the external list with safe defaults", async () => {
    const externalOrders = {
      list: vi.fn(async () => []),
    } as unknown as ExternalOrdersRepository;
    const service = {} as OrdersService;
    const app = appWithStubs(
      new RealOrdersController(service, externalOrders),
    );

    await request(app).get("/external?page=abc&pageSize=9999").expect(200, []);
    expect(externalOrders.list).toHaveBeenCalledWith({
      search: undefined,
      day: undefined,
      page: 1,
      pageSize: 100,
    });

    await request(app).get("/external?search=lat&page=2&pageSize=10&day=2026-07-20");
    expect(externalOrders.list).toHaveBeenCalledWith({
      search: "lat",
      day: "2026-07-20",
      page: 2,
      pageSize: 10,
    });
  });

  it("maps bad bodies and ids to 400 and missing orders to 404", async () => {
    const service = {
      create: vi.fn(async () => ({ id: testId(5) })),
      get: vi.fn().mockRejectedValue(new HttpError(404, "الطلب غير موجود")),
    } as unknown as OrdersService;
    const externalOrders = {} as ExternalOrdersRepository;
    const app = appWithStubs(
      new RealOrdersController(service, externalOrders),
    );

    expect((await request(app).post("/").send({})).status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
    expect((await request(app).get("/abc")).status).toBe(400);

    const missing = await request(app).get("/00000000-0000-7000-8000-0000000003e7");
    expect(missing.status).toBe(404);
  });
});
