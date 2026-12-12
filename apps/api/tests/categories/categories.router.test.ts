import { testId } from "@cashier/shared/test-support";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { errorHandler, HttpError } from "@cashier/server-core";
import type { CategoriesController } from "../../src/modules/categories/categories.controller.js";
import { CategoriesController as RealCategoriesController } from "../../src/modules/categories/categories.controller.js";
import type { CategoriesService } from "../../src/modules/categories/categories.service.js";
import { categoriesRouter } from "../../src/modules/categories/categories.router.js";

function appWithStubs(controller: CategoriesController) {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: testId(7), name: "Admin", role: "admin" };
    next();
  });
  app.use(express.json(), categoriesRouter(controller));
  app.use(errorHandler);
  return app;
}

describe("category controller wiring", () => {
  it("creates with the parsed body and updates with id plus changes", async () => {
    const service = {
      create: vi.fn(async () => testId(9)),
      update: vi.fn(async () => undefined),
    } as unknown as CategoriesService;
    const app = appWithStubs(new RealCategoriesController(service));

    const created = await request(app).post("/").send({ name: "خامات" });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: testId(9) });
    expect(service.create).toHaveBeenCalledWith({ name: "خامات" });

    const updated = await request(app).put("/00000000-0000-7000-8000-000000000009").send({ name: "جديد" });
    expect(updated.status).toBe(200);
    expect(service.update).toHaveBeenCalledWith(testId(9), { name: "جديد" });
  });

  it("maps blank names, empty updates, and bad ids to 400", async () => {
    const service = {
      deactivate: vi
        .fn()
        .mockRejectedValue(new HttpError(404, "التصنيف غير موجود")),
    } as unknown as CategoriesService;
    const app = appWithStubs(new RealCategoriesController(service));

    expect((await request(app).post("/").send({ name: "   " })).status).toBe(
      400,
    );
    expect((await request(app).put("/00000000-0000-7000-8000-000000000009").send({})).status).toBe(400);
    expect((await request(app).put("/abc").send({ name: "x" })).status).toBe(
      400,
    );

    const missing = await request(app).delete("/00000000-0000-7000-8000-0000000003e7");
    expect(missing.status).toBe(404);
  });
});
