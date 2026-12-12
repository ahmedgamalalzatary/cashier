import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  new URL("../../src/app/refunds/page.tsx", import.meta.url),
  "utf8",
);
const modal = readFileSync(
  new URL("../../src/components/refunds/refund-order-modal.tsx", import.meta.url),
  "utf8",
);
describe("refund submission flow", () => {
  it("reports a post-creation refresh failure as a successful refund with stale data", () => {
    // the modal reports only the create failure; the page owns the refresh
    expect(modal).toMatch(
      /created = await createRefund[\s\S]*?onSaved\(created\)[\s\S]*?catch \(cause\)[\s\S]*?تعذر تسجيل المرتجع/,
    );
    expect(page).toMatch(
      /onSaved=\{\(refund\) => \{[\s\S]*?setDetail\(refund\)[\s\S]*?load\(\)\.catch\([\s\S]*?تم تسجيل المرتجع، لكن تعذر تحديث البيانات/,
    );
  });

  it("lets admins record refunds from the same picker", () => {
    expect(page).not.toContain("لحساب الكاشير فقط");
    expect(page).toContain("<OrderPicker");
  });
});
