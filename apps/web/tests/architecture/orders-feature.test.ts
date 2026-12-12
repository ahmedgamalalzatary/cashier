import { describe, expect, it } from "vitest";
import { ADMIN_PATHS, NAV_ITEMS } from "@cashier/web-core/lib/navigation";

describe("orders feature boundaries", () => {
  it("is reachable by cashiers as well as admins", () => {
    expect(NAV_ITEMS).toContainEqual({ href: "/orders", label: "الطلبات" });
    expect(ADMIN_PATHS).not.toContain("/orders");
  });
});
