import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@cashier/shared/test-support";
import { renderWithProviders } from "@cashier/web-core/test-support";
import ShiftsPage from "../../../src/app/shifts/page";
import { ShiftHistory } from "../../../src/components/shifts/shift-history";
import { AdminMetrics } from "../../../src/components/home/admin-metrics";
import { shiftFixture } from "../../fixtures/shift";

const services = vi.hoisted(() => ({
  listActiveShifts: vi.fn(),
  listShifts: vi.fn(),
  dashboard: vi.fn(),
}));

vi.mock("@/services/shifts-service", async (original) => ({
  ...(await original<typeof import("@/services/shifts-service")>()),
  listActiveShifts: services.listActiveShifts,
  listShifts: services.listShifts,
}));
vi.mock("@cashier/web-core/services/reports-service", async (original) => ({
  ...(await original<
    typeof import("@cashier/web-core/services/reports-service")
  >()),
  getReportsDashboard: services.dashboard,
}));
vi.mock("@cashier/web-core/services/auth-service", () => ({
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  currentUser: vi.fn(async () => {
    throw new Error("currentUser is not stubbed");
  }),
}));
vi.mock("@cashier/web-core/services/branches-service", () => ({
  listBranches: vi.fn(async () => []),
}));

describe("shift administration and history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    services.listActiveShifts.mockResolvedValue([]);
    services.listShifts.mockResolvedValue([]);
  });

  it("shows the system actor and expected cash for an uncounted auto-close event", async () => {
    const user = userEvent.setup();
    services.listShifts.mockResolvedValue([
      shiftFixture({
        status: "closed",
        events: [
          {
            id: testId(1),
            action: "auto_close",
            actorUserId: null,
            note: null,
            openingFloat: null,
            actualCash: null,
            expectedCash: "137.00",
            overShort: null,
            occurredAt: "2026-09-27T09:00:00Z",
          },
        ],
      }),
    ]);
    render(<ShiftHistory />);

    await user.click(await screen.findByText("تفاصيل الوردية"));

    const events = screen.getByRole("list");
    expect(events).toHaveTextContent("النظام");
    expect(events).toHaveTextContent("المتوقع:");
    expect(events).toHaveTextContent(/١٣٧/);
    expect(events).not.toHaveTextContent("المستخدم #");
  });

  it("shows both concurrent shifts with separate admin closing actions", async () => {
    services.listActiveShifts.mockResolvedValue([
      shiftFixture(),
      shiftFixture({
        id: testId(42),
        cashierUserId: testId(10),
        cashierName: "Cashier Two",
      }),
    ]);
    renderWithProviders(<ShiftsPage />);

    expect(await screen.findByText("Cashier One")).toBeInTheDocument();
    expect(screen.getByText("Cashier Two")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /إغلاق إداري/ })).toHaveLength(
      2,
    );
  });

  it("shows every concurrent shift in the Home dashboard", async () => {
    services.dashboard.mockResolvedValue({
      summary: null,
      openShifts: [
        { id: testId(41), cashierName: "Cashier One", sales: "20.00" },
        { id: testId(42), cashierName: "Cashier Two", sales: "40.00" },
      ],
      stock: [],
    });
    render(<AdminMetrics />);

    const list = await screen.findByRole("list");
    expect(list).toHaveTextContent("Cashier One");
    expect(list).toHaveTextContent("Cashier Two");
  });

  it("pages through the history with enabled and disabled steps", async () => {
    const user = userEvent.setup();
    const firstPage = Array.from({ length: 100 }, (_, index) =>
      shiftFixture({ id: testId(index + 1) }),
    );
    services.listShifts.mockImplementation(
      async ({ offset }: { offset: number }) =>
        offset === 0 ? firstPage : firstPage.slice(0, 1),
    );
    render(<ShiftHistory />);

    expect(await screen.findByText("صفحة 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "السابق" })).toBeDisabled();
    const next = screen.getByRole("button", { name: "التالي" });
    expect(next).toBeEnabled();

    await user.click(next);

    expect(await screen.findByText("صفحة 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "السابق" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "التالي" })).toBeDisabled();
  });
});

describe("shift history details", () => {
  it("shows audit notes and the action that produced them", async () => {
    const user = userEvent.setup();
    services.listShifts.mockResolvedValue([
      shiftFixture({
        status: "closed",
        events: [
          {
            id: testId(1),
            action: "admin_close",
            actorUserId: testId(1),
            note: "Cashier left early",
            openingFloat: "100.00",
            actualCash: "120.00",
            expectedCash: "120.00",
            overShort: "0.00",
            occurredAt: "2026-09-27T09:00:00Z",
          },
        ],
      }),
    ]);
    render(<ShiftHistory />);

    await user.click(await screen.findByText("تفاصيل الوردية"));

    expect(screen.getByText("Cashier left early")).toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveTextContent("إغلاق إداري");
  });
});
