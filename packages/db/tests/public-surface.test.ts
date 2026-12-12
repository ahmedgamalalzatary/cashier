import { describe, expect, it } from "vitest";
import * as db from "../src/index.js";

describe("@cashier/db public surface", () => {
  it("raises the same HttpError class the API error handler checks", async () => {
    // the api re-exports this class; a second copy would break `instanceof`
    // in the error middleware, which is how 404/409 responses are produced
    const { HttpError } = await import("../src/http-error.js");
    expect(db.HttpError).toBe(HttpError);
    expect(new db.HttpError(404, "غير موجود")).toBeInstanceOf(Error);
  });
});
