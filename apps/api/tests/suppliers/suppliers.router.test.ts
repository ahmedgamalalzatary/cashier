import { testId } from "@cashier/shared/test-support";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler, HttpError } from "@cashier/server-core";
import type { SuppliersController } from "../../src/modules/suppliers/suppliers.controller.js";
import { SuppliersController as RealSuppliersController } from "../../src/modules/suppliers/suppliers.controller.js";
import type { SuppliersService } from "../../src/modules/suppliers/suppliers.service.js";
import { suppliersRouter } from "../../src/modules/suppliers/suppliers.router.js";

function appWithStubs(controller: SuppliersController) {
  const app = express();
  app.use(express.json(), suppliersRouter(controller));
  app.use(errorHandler);
  return app;
}

describe("supplier controller wiring", () => {
  it("creates and pays with 201 and parsed bodies", async () => {
    const service = {
      create: vi.fn(async () => testId(4)),
      addPayment: vi.fn(async () => testId(9)),
    } as unknown as SuppliersService;
    const app = appWithStubs(new RealSuppliersController(service));

    const created = await request(app).post("/").send({
      name: "المورد",
      openingBalance: 0,
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: testId(4) });

    const paid = await request(app).post("/00000000-0000-7000-8000-000000000001/payments").send({
      amount: 25,
      paidAt: "2026-07-19",
    });
    expect(paid.status).toBe(201);
    expect(paid.body).toEqual({ id: testId(9) });
    expect(service.addPayment).toHaveBeenCalledWith(testId(1), {
      amount: 25,
      paidAt: "2026-07-19",
    });
  });

  it("maps bad bodies and ids to 400 and missing suppliers to 404", async () => {
    const service = {
      getOrFail: vi
        .fn()
        .mockRejectedValue(new HttpError(404, "المورد غير موجود")),
    } as unknown as SuppliersService;
    const app = appWithStubs(new RealSuppliersController(service));

    expect((await request(app).post("/").send({})).status).toBe(400);
    expect((await request(app).put("/abc").send({ name: "x" })).status).toBe(
      400,
    );
    expect(
      (await request(app).post("/00000000-0000-7000-8000-000000000001/payments").send({ amount: -5 })).status,
    ).toBe(400);

    const missing = await request(app).get("/00000000-0000-7000-8000-0000000003e7");
    expect(missing.status).toBe(404);
  });
});
