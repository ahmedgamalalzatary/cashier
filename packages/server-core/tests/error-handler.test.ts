import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "../src/middleware/error.js";
import { OtherBranchCodeError } from "../src/modules/devices/device-link.service.js";

describe("errorHandler", () => {
  it("sends a coded error's code and data, so a PC can act on it", async () => {
    const app = express();
    app.get("/", () => {
      throw new OtherBranchCodeError("زعترى");
    });
    app.use(errorHandler);

    const response = await request(app).get("/");

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: "كود الربط هذا لفرع «زعترى»",
      code: "OTHER_BRANCH",
      data: { branchName: "زعترى" },
    });
  });
});
