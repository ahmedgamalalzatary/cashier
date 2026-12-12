import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ShiftTape } from "../../../src/components/home/shift-tape";

describe("cashier controls on Home", () => {
  it("offers opening a shift directly without linking to the admin Shifts page", () => {
    render(<ShiftTape role="cashier" current={null} shifts={[]} />);

    expect(
      screen.getByRole("button", { name: /فتح وردية/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /سجل الورديات/ })).toBeNull();
  });
});
