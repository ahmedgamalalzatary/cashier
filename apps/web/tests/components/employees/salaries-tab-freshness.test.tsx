import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SalaryMonth } from "@cashier/shared";
import { getSalaryMonth } from "../../../src/services/salaries-service";
import { DATA_CHANGED_EVENT } from "../../../src/services/backup-service";
import SalariesTab from "../../../src/components/salaries/salaries-tab";

vi.mock("@/services/salaries-service", async (original) => ({
  ...(await original<typeof import("@/services/salaries-service")>()),
  getSalaryMonth: vi.fn(async () => month()),
}));

function employee(overrides: Record<string, unknown> = {}) {
  return {
    employeeId: "00000000-0000-7000-8000-000000000003",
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
    ...overrides,
  };
}

function month(overrides: Partial<SalaryMonth> = {}): SalaryMonth {
  return {
    month: "2026-09",
    employees: [employee()],
    advances: [],
    adjustments: [],
    payments: [],
    ...overrides,
  };
}

describe("salaries tab freshness", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the reloaded figure when the tab becomes active", async () => {
    vi.mocked(getSalaryMonth)
      .mockResolvedValueOnce(month())
      .mockResolvedValueOnce(
        month({
          employees: [
            employee({ employeeName: "سارة", netPay: "1250.00" }),
          ],
        }),
      );
    const { rerender } = render(<SalariesTab active={false} />);
    expect(await screen.findAllByText("أحمد")).not.toHaveLength(0);

    rerender(<SalariesTab active />);

    const names = await screen.findAllByText("سارة");
    expect(names.length).toBeGreaterThan(0);
    expect(screen.queryByText("أحمد")).toBeNull();
    expect(names[0].closest("tr")).toHaveTextContent(/١٬٢٥٠|١٢٥٠/);
  });

  it("shows the fresh figure when a write is announced elsewhere", async () => {
    vi.mocked(getSalaryMonth)
      .mockResolvedValueOnce(month())
      .mockResolvedValueOnce(
        month({
          employees: [
            employee({ employeeName: "سارة", netPay: "1250.00" }),
          ],
        }),
      );
    render(<SalariesTab />);
    expect(await screen.findAllByText("أحمد")).not.toHaveLength(0);

    act(() => {
      window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    });

    await waitFor(() => expect(screen.queryByText("أحمد")).toBeNull());
    expect((await screen.findAllByText("سارة")).length).toBeGreaterThan(0);
  });
});
