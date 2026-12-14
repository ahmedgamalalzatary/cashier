import { testId } from "@cashier/shared/test-support";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler, HttpError } from "@cashier/server-core";
import type { RefundsController } from "../../src/modules/refunds/refunds.controller.js";
import { RefundsController as RealRefundsController } from "../../src/modules/refunds/refunds.controller.js";
import type { RefundsService } from "../../src/modules/refunds/refunds.service.js";
import { refundsRouter } from "../../src/modules/refunds/refunds.router.js";

function appWithStubs(controller: RefundsController, role = "cashier") {
  const app = express();
  app.use((req, _res, next) => {
    req.user = {
      id: testId(9),
      name: "Cashier",
      role: role as "admin" | "cashier",
      branchId: role === "cashier" ? 1 : null,
      isSuperAdmin: false,
    };
    next();
  });
  app.use(express.json(), refundsRouter(controller));
  app.use(errorHandler);
  return app;
}

const validBody = {
  clientRequestId: "8f345091-c497-4b8b-b4f3-a8ebdc47dd31",
  orderId: testId(10),
  reason: "طلب العميل",
  lines: [{ orderLineId: testId(1), quantity: 2, stockAction: null }],
};

describe("refund route authorization", () => {
  it.each(["admin", "cashier"])("returns the correct financial fields to %s", async (role) => {
    const refund = { id: testId(55), amount: "15.00", totalCostReturned: "4.00" };
    const service = {
      list: async () => [refund],
      get: async () => refund,
      quantities: async () => [{ orderLineId: testId(1), refundedQuantity: "2.000" }],
      create: async () => refund,
    } as unknown as RefundsService;
    const app = appWithStubs(new RealRefundsController(service), role);
    const visible = role === "admin" ? refund : { id: testId(55), amount: "15.00" };
    await request(app).get("/").expect(200, [visible]);
    await request(app).get(`/${refund.id}`).expect(200, visible);
    await request(app).post("/").send(validBody).expect(201, visible);
    await request(app).get(`/order/${validBody.orderId}/quantities`).expect(200, [
      { orderLineId: testId(1), refundedQuantity: "2.000" },
    ]);
  });
});

describe("refund controller wiring", () => {
  it("returns 201 on create with the parsed input and cashier id", async () => {
    const service = {
      create: vi.fn(async () => ({ id: testId(55) })),
    } as unknown as RefundsService;

    const response = await request(
      appWithStubs(new RealRefundsController(service)),
    )
      .post("/")
      .send(validBody);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: testId(55) });
    expect(service.create).toHaveBeenCalledWith(
      validBody,
      expect.objectContaining({ id: testId(9), role: "cashier" }),
    );
  });

  it("maps duplicate lines to 400, bad ids to 400, and missing rows to 404", async () => {
    const service = {
      create: vi.fn(async () => ({ id: testId(55) })),
      get: vi
        .fn()
        .mockRejectedValue(new HttpError(404, "المرتجع غير موجود")),
      quantities: vi
        .fn()
        .mockRejectedValue(new HttpError(404, "الطلب الأصلي غير موجود")),
    } as unknown as RefundsService;
    const app = appWithStubs(new RealRefundsController(service));

    const duplicate = await request(app)
      .post("/")
      .send({
        ...validBody,
        lines: [
          { orderLineId: testId(1), quantity: 1 },
          { orderLineId: testId(1), quantity: 1 },
        ],
      });
    expect(duplicate.status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();

    expect((await request(app).get("/abc")).status).toBe(400);
    expect((await request(app).get("/order/abc/quantities")).status).toBe(
      400,
    );

    const missing = await request(app).get("/00000000-0000-7000-8000-0000000003e7");
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: "المرتجع غير موجود" });

    const missingOrder = await request(app).get("/order/00000000-0000-7000-8000-0000000003e7/quantities");
    expect(missingOrder.status).toBe(404);
  });
});

describe("refund password routes", () => {
  const service = () =>
    ({
      refundPasswordStatus: vi.fn(async () => ({ isSet: false })),
      setRefundPassword: vi.fn(async () => undefined),
    }) as unknown as RefundsService & {
      setRefundPassword: ReturnType<typeof vi.fn>;
    };

  it("keeps the password routes for admins only", async () => {
    const app = appWithStubs(new RealRefundsController(service()), "cashier");
    await request(app).get("/password").expect(403);
    await request(app).put("/password").send({ password: "1234" }).expect(403);
  });

  it("lets an admin read whether it is set and set a new one", async () => {
    const stub = service();
    const app = appWithStubs(new RealRefundsController(stub), "admin");
    await request(app).get("/password").expect(200, { isSet: false });
    await request(app).put("/password").send({ password: "1234" }).expect(204);
    expect(stub.setRefundPassword).toHaveBeenCalledWith("1234");
  });

  it("refuses a password shorter than four characters", async () => {
    const stub = service();
    const app = appWithStubs(new RealRefundsController(stub), "admin");
    await request(app).put("/password").send({ password: "12" }).expect(400);
    expect(stub.setRefundPassword).not.toHaveBeenCalled();
  });
});
