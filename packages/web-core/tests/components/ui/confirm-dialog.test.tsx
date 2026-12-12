import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "../../../src/components/ui/confirm-dialog";

describe("confirmation dismissal", () => {
  it("lets the reader dismiss the dialog while idle", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Confirm"
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole("button", { name: "إغلاق" }));

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("ignores dismissal and disables the actions while busy", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        busy
        title="Confirm"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole("button", { name: "إغلاق" }));
    await user.click(screen.getByRole("button", { name: "إلغاء" }));

    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "إلغاء" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "جارٍ التنفيذ…" }),
    ).toBeDisabled();
  });
});
