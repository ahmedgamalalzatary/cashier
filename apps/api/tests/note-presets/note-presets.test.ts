import express from "express";
import request from "supertest";
import { testId } from "@cashier/shared/test-support";
import { describe, expect, it, vi } from "vitest";
import { errorHandler } from "@cashier/server-core";
import type { NotePresetsRepository } from "../../src/modules/note-presets/note-presets.repository.js";
import { NotePresetsService } from "../../src/modules/note-presets/note-presets.service.js";
import { notePresetsRouter } from "../../src/modules/note-presets/note-presets.router.js";

const preset = (overrides: Record<string, unknown> = {}) => ({
  id: testId(1),
  text: "بدون سكر",
  isActive: true,
  createdAt: new Date("2026-12-14T10:00:00Z"),
  ...overrides,
});

const duplicate = Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });

function repoWith(overrides: Record<string, unknown> = {}) {
  return {
    list: vi.fn(async () => [preset()]),
    find: vi.fn(async () => preset()),
    create: vi.fn(async () => testId(2)),
    update: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as NotePresetsRepository & Record<string, ReturnType<typeof vi.fn>>;
}

describe("NotePresetsService", () => {
  it("shows cashiers the active notes only, admins every note", async () => {
    const repo = repoWith();
    const service = new NotePresetsService(repo);
    await service.list("cashier");
    await service.list("admin");
    expect(repo.list).toHaveBeenNthCalledWith(1, { activeOnly: true });
    expect(repo.list).toHaveBeenNthCalledWith(2, { activeOnly: false });
  });

  it("409s a note the branch already has", async () => {
    const service = new NotePresetsService(
      repoWith({ create: vi.fn(async () => Promise.reject(duplicate)) }),
    );
    await expect(service.create("بدون سكر")).rejects.toMatchObject({ status: 409 });
  });

  it("404s a missing note and 409s a rename onto another note", async () => {
    await expect(
      new NotePresetsService(repoWith({ find: vi.fn(async () => undefined) })).update(
        testId(9),
        { isActive: false },
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      new NotePresetsService(
        repoWith({ update: vi.fn(async () => Promise.reject(duplicate)) }),
      ).update(testId(1), { text: "سكر زيادة" }),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("note preset routes", () => {
  const appAs = (role: "admin" | "cashier", service: NotePresetsService) => {
    const app = express();
    app.use((req, _res, next) => {
      req.user = {
        id: testId(9),
        name: "User",
        role,
        branchId: role === "cashier" ? testId(1) : null,
        isSuperAdmin: false,
      };
      next();
    });
    app.use(express.json(), notePresetsRouter(service));
    app.use(errorHandler);
    return app;
  };

  it("lets a cashier read the notes but never change them", async () => {
    const repo = repoWith();
    const app = appAs("cashier", new NotePresetsService(repo));
    await request(app).get("/").expect(200);
    await request(app).post("/").send({ text: "بدون ثلج" }).expect(403);
    await request(app).patch(`/${testId(1)}`).send({ isActive: false }).expect(403);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("lets an admin add a trimmed note and turn one off", async () => {
    const repo = repoWith();
    const app = appAs("admin", new NotePresetsService(repo));
    await request(app).post("/").send({ text: "  بدون ثلج  " }).expect(201);
    expect(repo.create).toHaveBeenCalledWith("بدون ثلج");
    await request(app).patch(`/${testId(1)}`).send({ isActive: false }).expect(204);
    expect(repo.update).toHaveBeenCalledWith(testId(1), { isActive: false });
  });

  it("400s an empty or over-long note", async () => {
    const app = appAs("admin", new NotePresetsService(repoWith()));
    await request(app).post("/").send({ text: "   " }).expect(400);
    await request(app).post("/").send({ text: "ا".repeat(101) }).expect(400);
  });
});
