import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppShellHeaderView } from "../../../src/components/layout/app-shell";

describe("app shell mobile header", () => {
  it("opens the drawer from the button", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<AppShellHeaderView navOpen={false} onOpen={onOpen} />);

    await user.click(screen.getByRole("button", { name: "فتح القائمة" }));

    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("tells assistive technology whether the drawer is open", () => {
    const { rerender } = render(
      <AppShellHeaderView navOpen={false} onOpen={vi.fn()} />,
    );
    const button = screen.getByRole("button", { name: "فتح القائمة" });
    expect(button).toHaveAttribute("aria-expanded", "false");

    rerender(<AppShellHeaderView navOpen onOpen={vi.fn()} />);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });
});
