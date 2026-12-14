import { beforeEach, it } from "../support/ids.js";
import { describe, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../../../apps/api/src/app.js";
import { appOptions, db } from "../support/api-setup.js";
import { loginAs } from "../support/api-helpers.js";

const app = () => createApp(db, appOptions);
let cashier: { readonly Authorization: string };
let admin: { readonly Authorization: string };

beforeEach(async () => {
  cashier = await loginAs(app(), "cashier");
  admin = await loginAs(app(), "admin");
});

describe("ready-made line notes", () => {
  it("lets an admin keep the branch's notes and shows cashiers the active ones", async () => {
    // the test database outlives a run: this run's notes get their own names
    const run = Date.now().toString(36);
    const sugarText = `بدون سكر ${run}`;
    const iceText = `بدون ثلج ${run}`;
    const sugar = await request(app())
      .post("/api/note-presets")
      .set(admin)
      .send({ text: sugarText })
      .expect(201);
    await request(app())
      .post("/api/note-presets")
      .set(admin)
      .send({ text: iceText })
      .expect(201);
    await request(app())
      .post("/api/note-presets")
      .set(admin)
      .send({ text: ` ${sugarText} ` })
      .expect(409);
    await request(app())
      .patch(`/api/note-presets/${sugar.body.id}`)
      .set(admin)
      .send({ isActive: false })
      .expect(204);

    const seenByCashier = await request(app())
      .get("/api/note-presets")
      .set(cashier)
      .expect(200);
    const cashierTexts = seenByCashier.body.map((row: { text: string }) => row.text);
    expect(cashierTexts).toContain(iceText);
    expect(cashierTexts).not.toContain(sugarText);
    const seenByAdmin = await request(app())
      .get("/api/note-presets")
      .set(admin)
      .expect(200);
    const adminTexts = seenByAdmin.body.map((row: { text: string }) => row.text);
    expect(adminTexts).toEqual(expect.arrayContaining([sugarText, iceText]));
  });
});
