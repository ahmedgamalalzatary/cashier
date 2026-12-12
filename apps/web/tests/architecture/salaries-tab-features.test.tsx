import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { SalaryMonth } from "@cashier/shared";
import SalariesTab from "../../src/components/salaries/salaries-tab";
import { createSalaryAdvance } from "../../src/services/salaries-service";

vi.mock("@/services/salaries-service", async (original) => ({
  ...(await original<typeof import("@/services/salaries-service")>()),
  getSalaryMonth: vi.fn(async () => month),
  createSalaryAdvance: vi.fn(),
}));

const employeeId = "00000000-0000-7000-8000-000000000003";
const month: SalaryMonth = {
  month: "2026-09",
  employees: [
    {
      employeeId,
      employeeName: "أحمد",
      isActive: true,
      payRate: "1000.00",
      basePay: "1000.00",
      bonuses: "0.00",
      deductions: "0.00",
      advances: "0.00",
      netPay: "1000.00",
      payment: null,
      blockedReason: null,
      blockedMessage: null,
      unpaidEarlierMonths: 0,
    },
  ],
  advances: [],
  adjustments: [],
  payments: [],
};

describe("salaries tab advance modal", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a rejected submission inside the dialog", async () => {
    const user = userEvent.setup();
    vi.mocked(createSalaryAdvance).mockRejectedValue(
      new Error("تعذر تسجيل السلفة"),
    );
    render(<SalariesTab active />);

    await user.click(
      await screen.findByRole("button", { name: /صرف جزء من الراتب/ }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(
      within(dialog).getByLabelText("الموظف"),
      employeeId,
    );
    await user.type(within(dialog).getByLabelText("المبلغ"), "100");
    await user.click(within(dialog).getByRole("button", { name: "تسجيل" }));

    expect(
      await within(dialog).findByText("تعذر تسجيل السلفة"),
    ).toBeInTheDocument();
  });
});
