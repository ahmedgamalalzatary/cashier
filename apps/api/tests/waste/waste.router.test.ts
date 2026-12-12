import { testId } from "@cashier/shared/test-support";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler, HttpError } from "@cashier/server-core";
import type { WasteController } from "../../src/modules/waste/waste.controller.js";
import { WasteController as RealWasteController } from "../../src/modules/waste/waste.controller.js";
import type { WasteService } from "../../src/modules/waste/waste.service.js";
import { wasteRouter } from "../../src/modules/waste/waste.router.js";

function appWithStubs(controller: WasteController) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: testId(9), name: "Cashier", role: "cashier" };
    next();
  });
  app.use(express.json(), wasteRouter(controller));
  app.use(errorHandler);
  return app;
}

const validBody = {
  clientRequestId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  warehouse: "cafe",
  target: { type: "item", itemId: testId(2) },
  quantity: 1,
  reason: "spill",
  note: null,
};

describe("waste controller wiring", () => {
  it("creates with 201 and the parsed input plus actor", async () => {
    const service = {
      create: vi.fn(async () => ({ id: testId(8) })),
    } as unknown as WasteService;
    const app = appWithStubs(new RealWasteController(service));

    const response = await request(app).post("/").send(validBody);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ id: testId(8) });
    expect(service.create).toHaveBeenCalledWith(
      validBody,
      expect.objectContaining({ id: testId(9), role: "cashier" }),
    );
  });

  it("maps bad bodies and ids to 400, and service errors through", async () => {
    const service = {
      create: vi.fn(async () => ({ id: testId(8) })),
      get: vi
        .fn()
        .mockRejectedValue(new HttpError(403, "لا تملك صلاحية عرض هالك المخزن الرئيسي")),
    } as unknown as WasteService;
    const app = appWithStubs(new RealWasteController(service));

    expect((await request(app).post("/").send({})).status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
    expect((await request(app).get("/abc")).status).toBe(400);

    const forbidden = await request(app).get("/00000000-0000-7000-8000-000000000008");
    expect(forbidden.status).toBe(403);
  });
});
