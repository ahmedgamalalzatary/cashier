import { Router, type RequestHandler } from "express";
import { requireRole } from "@cashier/server-core";
import type { RefundsController } from "./refunds.controller.js";

export function refundsRouter(
  controller: RefundsController,
  adminOnly: RequestHandler = requireRole("admin"),
) {
  const router = Router();
  // before "/:id", which would otherwise take "password" as an id
  router.get("/password", adminOnly, controller.passwordStatus);
  router.put("/password", adminOnly, controller.setPassword);
  router.get("/", controller.list);
  router.post("/", controller.create);
  router.get("/order/:orderId/quantities", controller.quantities);
  router.get("/:id", controller.get);
  return router;
}
