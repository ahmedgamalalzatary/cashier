import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_PATHS, NAV_ITEMS } from "@cashier/web-core/lib/navigation";

const read = (relative: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relative), "utf8");

describe("orders feature boundaries", () => {
  it("is reachable by cashiers as well as admins", () => {
    expect(NAV_ITEMS).toContainEqual({ href: "/orders", label: "الطلبات" });
    expect(ADMIN_PATHS).not.toContain("/orders");
  });

  it("lists orders through the model, not ad-hoc filtering", () => {
    const page = read("src/app/orders/page.tsx");
    expect(page).toContain("listOrders");
    expect(page).toContain("filterOrders");
    expect(page).toContain("ordersTotals");
    expect(page).toContain("orderCashiers");
    expect(page).toContain('aria-label="البحث عن طلب"');
    expect(page).toContain("/orders/");
  });

  it("opens one order on its own route with a reprintable receipt", () => {
    const page = read("src/app/orders/detail/page.tsx");
    expect(page).toContain("getOrder");
    expect(page).toContain("CustomerReceipt");
    expect(page).toContain("usePrintAction");
    expect(page).toContain("quantity(modifier.quantity)");
  });

  it("keeps cost and profit out of the cashier's view", () => {
    for (const relative of [
      "src/app/orders/page.tsx",
      "src/app/orders/detail/page.tsx",
    ]) {
      const page = read(relative);
      expect(page).toContain("orderMargin");
      expect(page).toContain('user?.role === "admin"');
    }
  });

  it("marks admin sales on both the list and the detail", () => {
    expect(read("src/app/orders/page.tsx")).toContain("isAdminSale");
    expect(read("src/app/orders/detail/page.tsx")).toContain("isAdminSale");
  });

  it("separates cashier and online orders into labelled tab panels", () => {
    const page = read("src/app/orders/page.tsx");
    expect(page).toContain('idPrefix="orders"');
    expect(page).toMatch(/<TabPanel idPrefix="orders"[\s\S]*?ExternalOrdersPanel[\s\S]*?<\/TabPanel>/);
  });

  it("loads server-filtered and paginated online orders through dedicated boundaries", () => {
    const panel = read("src/components/orders/external-orders-panel.tsx");
    expect(panel).toContain("listExternalOrders");
    expect(panel).toContain("pageSize: 25");
    expect(panel).toContain("pagination.hasNextPage");
    expect(panel).toContain("result.totals");
    expect(panel).toContain('aria-label="البحث عن طلب أونلاين"');
    expect(panel).toContain('label="إجمالي قيمة الطلبات"');
  });
});
