import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ShiftActionModal } from "../../../src/components/shifts/shift-action-modal";

describe("shift action modal", () => {
  it("does not submit a whitespace-only required audit note", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <ShiftActionModal mode="reopen" onClose={vi.fn()} onSubmit={onSubmit} />,
    );

    await user.type(screen.getByLabelText("ملاحظة التدقيق"), "   ");
    await user.click(screen.getByRole("button", { name: "تأكيد" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("ملاحظة التدقيق مطلوبة")).toBeInTheDocument();
  });

  it("submits a genuinely non-empty audit note in trimmed form", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => undefined);
    render(
      <ShiftActionModal mode="reopen" onClose={vi.fn()} onSubmit={onSubmit} />,
    );

    await user.type(screen.getByLabelText("ملاحظة التدقيق"), "  valid note  ");
    await user.click(screen.getByRole("button", { name: "تأكيد" }));

    expect(onSubmit).toHaveBeenCalledWith({ note: "valid note" });
  });
});
