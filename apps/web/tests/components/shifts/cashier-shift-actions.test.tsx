import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CashierShiftControls } from "../../../src/components/shifts/cashier-shift-controls";
import { closeShift, openShift } from "../../../src/services/shifts-service";
import { shiftFixture } from "../../fixtures/shift";

vi.mock("@/services/shifts-service", async (original) => ({
  ...(await original<typeof import("@/services/shifts-service")>()),
  openShift: vi.fn(),
  closeShift: vi.fn(),
}));

describe("cashier shift actions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("opens with the counted float and updates the parent current shift", async () => {
    const user = userEvent.setup();
    const opened = shiftFixture();
    vi.mocked(openShift).mockResolvedValue(opened);
    const changed = vi.fn();
    render(<CashierShiftControls current={null} onChanged={changed} />);

    await user.click(screen.getByRole("button", { name: "فتح وردية" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("العهدة الافتتاحية المعدودة"),
      "125.5",
    );
    await user.click(within(dialog).getByRole("button", { name: "تأكيد" }));

    expect(openShift).toHaveBeenCalledWith(125.5);
    expect(changed).toHaveBeenCalledWith(opened);
  });

  it("closes the shift it opened even if a refresh clears the current one", async () => {
    const user = userEvent.setup();
    const selected = shiftFixture();
    vi.mocked(closeShift).mockResolvedValue(shiftFixture({ status: "closed" }));
    const changed = vi.fn();
    const { rerender } = render(
      <CashierShiftControls current={selected} onChanged={changed} />,
    );

    await user.click(screen.getByRole("button", { name: "إغلاق وعدّ الدرج" }));
    // the polling refresh lands while the cashier is still counting
    rerender(<CashierShiftControls current={null} onChanged={changed} />);

    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("النقدية الفعلية المعدودة"),
      "120",
    );
    await user.click(within(dialog).getByRole("button", { name: "تأكيد" }));

    expect(closeShift).toHaveBeenCalledWith(selected.id, 120);
    expect(changed).toHaveBeenCalledWith(null);
  });

  it("leaves the parent shift unchanged when closing fails", async () => {
    const user = userEvent.setup();
    vi.mocked(closeShift).mockRejectedValue(new Error("Already closed"));
    const changed = vi.fn();
    render(
      <CashierShiftControls current={shiftFixture()} onChanged={changed} />,
    );

    await user.click(screen.getByRole("button", { name: "إغلاق وعدّ الدرج" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("النقدية الفعلية المعدودة"),
      "120",
    );
    await user.click(within(dialog).getByRole("button", { name: "تأكيد" }));

    expect(
      await within(dialog).findByText("Already closed"),
    ).toBeInTheDocument();
    expect(changed).not.toHaveBeenCalled();
  });

  it("warns an hour before the system closes the shift", () => {
    render(
      <CashierShiftControls
        current={shiftFixture({ workedMinutes: 15 * 60 })}
        onChanged={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "ستُغلق ورديتك تلقائياً",
    );
  });

  it("stays silent for a young shift", () => {
    render(
      <CashierShiftControls
        current={shiftFixture({ workedMinutes: 60 })}
        onChanged={vi.fn()}
      />,
    );

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stays silent with no open shift", () => {
    render(<CashierShiftControls current={null} onChanged={vi.fn()} />);

    expect(screen.queryByRole("alert")).toBeNull();
  });
});
