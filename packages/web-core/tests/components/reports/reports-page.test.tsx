import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { testId } from "@cashier/shared/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReportsPage,
  type ReportExport,
} from "../../../src/features/reports-page";
import { getReports } from "../../../src/services/reports-service";
import { reportsFixture } from "../../fixtures/reports";

const scope = vi.hoisted(() => ({
  branch: {
    id: "00000000-0000-7000-8000-000000000001",
    name: "Main Branch",
  } as { id: string; name: string } | null,
  branchError: null as string | null,
  refresh: vi.fn(async () => undefined),
}));

vi.mock("../../../src/components/branches/branch-provider", () => ({
  useBranch: () => ({
    branch: scope.branch,
    branches: [],
    error: scope.branchError,
    selectBranch: () => undefined,
    refresh: scope.refresh,
  }),
}));
vi.mock("../../../src/services/reports-service", () => ({
  getReports: vi.fn(),
}));
vi.mock("../../../src/lib/cairo-date", async (original) => ({
  ...(await original<typeof import("../../../src/lib/cairo-date")>()),
  cairoCalendarDate: vi.fn(() => "2026-09-27"),
}));

import { cairoCalendarLabel } from "../../../src/lib/cairo-date";

const branchId = testId(1);
const load = async (data = reportsFixture()) => {
  vi.mocked(getReports).mockResolvedValueOnce(data);
  render(<ReportsPage />);
  await screen.findByText("صافي المبيعات");
  return data;
};
const printButton = () =>
  screen.getByRole("button", { name: /طباعة/ }) as HTMLButtonElement;

beforeEach(() => {
  scope.branch = { id: branchId, name: "Main Branch" };
  scope.branchError = null;
  scope.refresh.mockClear();
  vi.mocked(getReports).mockReset();
});

describe("report loading and printing", () => {
  it("hides the previous branch's figures while a new branch report is loading", async () => {
    vi.mocked(getReports).mockResolvedValueOnce(reportsFixture());
    const { rerender } = render(<ReportsPage />);
    await screen.findByText("صافي المبيعات");
    scope.branch = { id: testId(2), name: "Other Branch" };
    vi.mocked(getReports).mockReturnValue(new Promise(() => {}));

    rerender(<ReportsPage />);

    expect(screen.queryByText("صافي المبيعات")).toBeNull();
    expect(printButton()).toBeDisabled();
  });

  it("says there is no branch instead of asking for figures it cannot have", () => {
    scope.branch = null;
    render(<ReportsPage />);

    expect(
      screen.getByText("لا يوجد فرع لعرض تقاريره بعد."),
    ).toBeInTheDocument();
    expect(screen.queryByText("صافي المبيعات")).toBeNull();
    expect(getReports).not.toHaveBeenCalled();
  });

  it("says the branch list could not load, and offers to try again", async () => {
    const user = userEvent.setup();
    scope.branch = null;
    scope.branchError = "تعذر تحميل الفروع";
    render(<ReportsPage />);

    // a failed load is not the same answer as an account with no branches
    expect(screen.getByRole("alert")).toHaveTextContent("تعذر تحميل الفروع");
    expect(screen.queryByText("لا يوجد فرع لعرض تقاريره بعد.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
    expect(scope.refresh).toHaveBeenCalled();
  });

  it("opens on this month's overview, even just after midnight", async () => {
    await load();

    expect(getReports).toHaveBeenCalledWith("2026-09-01", "2026-09-27");
    expect(
      screen.getByRole("button", { name: "هذا الشهر" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("reloads straight away when a preset is chosen, with no refresh button", async () => {
    const user = userEvent.setup();
    await load();
    expect(screen.queryByText("تحديث")).toBeNull();

    vi.mocked(getReports).mockResolvedValueOnce(reportsFixture());
    await user.click(screen.getByRole("button", { name: "أمس" }));
    await waitFor(() =>
      expect(getReports).toHaveBeenLastCalledWith("2026-09-26", "2026-09-26"),
    );

    vi.mocked(getReports).mockResolvedValueOnce(reportsFixture());
    await user.click(screen.getByRole("button", { name: "هذا الأسبوع" }));
    // 2026-09-27 is a Sunday; the week began on Saturday the 26th
    await waitFor(() =>
      expect(getReports).toHaveBeenLastCalledWith("2026-09-26", "2026-09-27"),
    );
  });

  it("shows the two dates only for a custom range, and reloads as they change", async () => {
    const user = userEvent.setup();
    await load();
    expect(screen.queryByLabelText("من")).toBeNull();

    await user.click(screen.getByRole("button", { name: "مخصص" }));
    expect(screen.getByLabelText("من")).toBeInTheDocument();
    expect(screen.getByLabelText("إلى")).toBeInTheDocument();

    vi.mocked(getReports).mockResolvedValueOnce(reportsFixture());
    await user.clear(screen.getByLabelText("من"));
    await user.type(screen.getByLabelText("من"), "2026-09-02");
    await waitFor(() =>
      expect(getReports).toHaveBeenLastCalledWith("2026-09-02", "2026-09-27"),
    );
  });

  it("shows the loaded period in Arabic, without developer notes", async () => {
    await load();

    expect(
      screen.getByText(
        `الفترة: من ${cairoCalendarLabel("2026-09-01")} إلى ${cairoCalendarLabel("2026-09-10")}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Main Branch")).toBeInTheDocument();
    expect(screen.getByText(/وقت التحميل/)).toBeInTheDocument();
    expect(screen.queryByText(/لم تتوفر بعد/)).toBeNull();
    expect(screen.queryByText("2026-09-01 — 2026-09-10")).toBeNull();
  });

  it("blocks printing while reloading and after a failure, which can be retried", async () => {
    const user = userEvent.setup();
    await load();
    vi.mocked(getReports).mockRejectedValueOnce(new Error("Offline"));

    await user.click(screen.getByRole("button", { name: "اليوم" }));
    expect(printButton()).toBeDisabled();
    expect(await screen.findByText("Offline")).toBeInTheDocument();
    expect(printButton()).toBeDisabled();

    vi.mocked(getReports).mockResolvedValueOnce(reportsFixture());
    await user.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
    await waitFor(() => expect(printButton()).toBeEnabled());
    expect(getReports).toHaveBeenLastCalledWith("2026-09-27", "2026-09-27");
  });

  it("shows transfers and preparations under stock, with links on the desktop", async () => {
    const user = userEvent.setup();
    const data = reportsFixture();
    data.operations.transfers = [
      { id: testId(4), createdByName: "Transfer Staff", totalCost: "14.00" },
    ];
    data.operations.preparations = [
      {
        id: testId(7),
        recipeName: "Dough",
        preparedByName: "Prep Staff",
        totalCost: "8.00",
      },
    ];
    vi.mocked(getReports).mockResolvedValueOnce(data);
    render(
      <ReportsPage
        documentHref={(document, id) => `/${document}/${id}`}
      />,
    );
    await screen.findByText("صافي المبيعات");

    await user.click(screen.getByRole("tab", { name: "المخزون" }));

    expect(screen.getAllByText("Transfer Staff").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Prep Staff").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Dough").length).toBeGreaterThan(0);
    expect(
      screen
        .getAllByRole("link")
        .some(
          (link) =>
            link.getAttribute("href") === `/transfer/${testId(4)}`,
        ),
    ).toBe(true);
  });

  it("shows uncounted cash in the complete shift table", async () => {
    const user = userEvent.setup();
    const data = reportsFixture();
    data.sales.byShift = [
      {
        shiftId: testId(1),
        cashierName: "Cashier",
        status: "closed",
        actualCash: null,
        overShort: null,
      },
    ];
    vi.mocked(getReports).mockResolvedValueOnce(data);
    render(<ReportsPage />);
    await screen.findByText("صافي المبيعات");

    await user.click(screen.getByRole("tab", { name: "الموظفون والورديات" }));

    expect(screen.getAllByText(/لم يُعدّ/)).toHaveLength(2);
  });

  it("explains current stock and supplier balance snapshots", async () => {
    const user = userEvent.setup();
    await load();

    await user.click(screen.getByRole("tab", { name: "المخزون" }));
    expect(screen.getByText(/لا تمثل رصيد نهاية الفترة/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "الموردون" }));
    expect(screen.getByText(/جميع المشتريات والمدفوعات/)).toBeInTheDocument();
  });

  it("downloads Excel only where offered, with exactly the rows on screen", async () => {
    const user = userEvent.setup();
    const data = reportsFixture();
    data.stock.current = [
      { code: 1, name: "لبن", warehouse: "main", stockValue: "10.00" },
      { code: 2, name: "بن", warehouse: "cafe", stockValue: "5.00" },
    ];
    vi.mocked(getReports).mockResolvedValueOnce(data);
    const excelDownload = vi.fn<(report: ReportExport) => Promise<void>>(
      async () => undefined,
    );
    const { rerender } = render(<ReportsPage />);
    await screen.findByText("صافي المبيعات");
    expect(screen.queryByRole("button", { name: "تنزيل Excel" })).toBeNull();

    rerender(<ReportsPage excelDownload={excelDownload} />);
    await user.click(screen.getByRole("tab", { name: "المخزون" }));
    await user.selectOptions(screen.getByLabelText("المخزن"), "cafe");
    await user.click(screen.getByRole("button", { name: "تنزيل Excel" }));

    await waitFor(() => expect(excelDownload).toHaveBeenCalled());
    const report = excelDownload.mock.calls[0]![0];
    expect(report).toMatchObject({
      branchName: "Main Branch",
      from: "2026-09-01",
      to: "2026-09-10",
      section: "المخزون",
    });
    const stock = report.tables.find(
      (entry) => entry.title === "المخزون الحالي وقيمة FIFO",
    )!;
    expect(stock.rows.map((row) => row.name)).toEqual(["بن"]);
    expect(stock.details?.title).toBe("دفتر حركة المخزون");
    expect(report.tables.map((entry) => entry.title)).not.toContain("حسب اليوم");
  });

  it("says so when the Excel file could not be made", async () => {
    const user = userEvent.setup();
    const excelDownload = vi.fn(async () => {
      throw new Error("boom");
    });
    vi.mocked(getReports).mockResolvedValueOnce(reportsFixture());
    render(<ReportsPage excelDownload={excelDownload} />);
    await screen.findByText("صافي المبيعات");

    await user.click(screen.getByRole("button", { name: "تنزيل Excel" }));

    expect(
      await screen.findByText(/تعذر تنزيل ملف Excel/),
    ).toBeInTheDocument();
  });
});
