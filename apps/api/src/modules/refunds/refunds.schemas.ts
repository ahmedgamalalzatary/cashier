import { z } from "zod";
import {
  BCRYPT_MAX_PASSWORD_BYTES,
  passwordByteLength,
} from "@cashier/shared";

const quantity = z.coerce
  .number()
  .finite()
  .positive()
  .max(99_999_999_999.999)
  .refine((value) => Number(value.toFixed(3)) === value, {
    message: "الكمية تقبل ثلاث خانات عشرية كحد أقصى",
  });

const refundLineInput = z.object({
  orderLineId: z.string().uuid(),
  quantity,
  stockAction: z
    .enum(["return_to_stock", "not_returnable"])
    .nullish()
    .transform((value) => value ?? null),
});

export const refundInput = z
  .object({
    clientRequestId: z.string().uuid(),
    orderId: z.string().uuid(),
    reason: z.string().trim().min(2).max(500),
    lines: z.array(refundLineInput).min(1).max(100),
    /** The admin-set refund password; required from cashiers, never stored. */
    adminPassword: z.string().min(1).max(255).optional(),
  })
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.lines.forEach((line, index) => {
      if (seen.has(line.orderLineId)) {
        context.addIssue({
          code: "custom",
          path: ["lines", index, "orderLineId"],
          message: "لا يمكن تكرار بند الطلب",
        });
      }
      seen.add(line.orderLineId);
    });
  });

export type RefundInput = z.infer<typeof refundInput>;

/** A short code a cashier types on every refund, so four characters will do. */
export const refundPasswordInput = z.object({
  password: z
    .string()
    .min(4, "كلمة سر المرتجع ٤ أحرف على الأقل")
    .max(255)
    .refine((value) => passwordByteLength(value) <= BCRYPT_MAX_PASSWORD_BYTES, {
      message: "كلمة سر المرتجع أطول من المسموح",
    }),
});
