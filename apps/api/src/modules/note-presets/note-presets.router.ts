import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { idParam, requireRole } from "@cashier/server-core";
import type { NotePresetsService } from "./note-presets.service.js";

const text = z
  .string()
  .trim()
  .min(1, "اكتب نص الملاحظة")
  .max(100, "الملاحظة الجاهزة لا تتجاوز 100 حرف");
const createInput = z.object({ text });
const updateInput = z
  .object({ text: text.optional(), isActive: z.boolean().optional() })
  .refine((value) => value.text !== undefined || value.isActive !== undefined, {
    message: "لا توجد بيانات للتعديل",
  });

export function notePresetsRouter(
  service: NotePresetsService,
  adminOnly: RequestHandler = requireRole("admin"),
) {
  const router = Router();
  router.get("/", async (req, res) => {
    res.json(await service.list(req.user!.role));
  });
  router.post("/", adminOnly, async (req, res) => {
    res.status(201).json(await service.create(createInput.parse(req.body).text));
  });
  router.patch("/:id", adminOnly, async (req, res) => {
    await service.update(idParam.parse(req.params.id), updateInput.parse(req.body));
    res.status(204).end();
  });
  return router;
}
