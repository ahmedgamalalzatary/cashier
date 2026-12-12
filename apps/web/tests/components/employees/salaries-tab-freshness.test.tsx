import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSalaryMonth } from "../../../src/services/salaries-service";
import { DATA_CHANGED_EVENT } from "../../../src/services/backup-service";
import SalariesTab from "../../../src/components/salaries/salaries-tab";

vi.mock("@/services/salaries-service", async (original) => ({
  ...(await original<typeof import("@/services/salaries-service")>()),
  getSalaryMonth: vi.fn(async () => ({
    month: "2026-09",
    employees: [],
    advances: [],
    adjustments: [],
    payments: [],
  })),
}));

describe("salaries tab freshness", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reloads the month whenever the salaries tab becomes active", async () => {
    const { rerender } = render(<SalariesTab active={false} />);
    await waitFor(() => expect(getSalaryMonth).toHaveBeenCalledTimes(1));

    rerender(<SalariesTab active />);

    await waitFor(() => expect(getSalaryMonth).toHaveBeenCalledTimes(2));
  });

  it("reloads when any write elsewhere announces itself", async () => {
    render(<SalariesTab />);
    await waitFor(() => expect(getSalaryMonth).toHaveBeenCalledTimes(1));

    act(() => {
      window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    });

    await waitFor(() => expect(getSalaryMonth).toHaveBeenCalledTimes(2));
  });
});
