import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Employee } from "@cashier/shared";
import { CashierPasswordModal } from "../../../src/components/employees/cashier-password-modal";
import { CashierAccessModal } from "../../../src/components/employees/cashier-access-modal";
import {
  grantCashierAccess,
  resetCashierPassword,
} from "../../../src/services/employees-service";

vi.mock("@/services/employees-service", () => ({
  resetCashierPassword: vi.fn(),
  grantCashierAccess: vi.fn(),
}));

const employee = {
  id: "019a1234-5678-7000-8000-000000000001",
  name: "أحمد",
} as Employee;

/** bcrypt's limit is 72 bytes; each of these letters is two bytes in UTF-8. */
const overLong = "ا".repeat(37);

describe("setting a cashier password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resetCashierPassword).mockResolvedValue({ ok: true });
    vi.mocked(grantCashierAccess).mockResolvedValue({ userId: employee.id });
  });

  it("still sets a password inside the limit", async () => {
    const user = userEvent.setup();
    render(
      <CashierPasswordModal
        employee={employee}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.type(
      screen.getByLabelText("كلمة المرور الجديدة"),
      "secret123",
    );
    await user.click(
      screen.getByRole("button", { name: "تعيين كلمة المرور" }),
    );

    expect(resetCashierPassword).toHaveBeenCalledWith(
      employee.id,
      "secret123",
    );
  });

  it("refuses a password past bcrypt's 72 bytes before calling the server", async () => {
    const user = userEvent.setup();
    render(
      <CashierPasswordModal
        employee={employee}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.type(
      screen.getByLabelText("كلمة المرور الجديدة"),
      overLong,
    );
    await user.click(
      screen.getByRole("button", { name: "تعيين كلمة المرور" }),
    );

    expect(resetCashierPassword).not.toHaveBeenCalled();
    expect(screen.getByText(/72/)).toBeInTheDocument();
  });

  it("refuses the same over-long password when granting cashier access", async () => {
    const user = userEvent.setup();
    render(
      <CashierAccessModal
        employee={employee}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.type(
      screen.getByLabelText("اسم المستخدم"),
      "cashier-1",
    );
    await user.type(screen.getByLabelText("كلمة المرور"), overLong);
    await user.click(screen.getByRole("button", { name: "منح الصلاحية" }));

    expect(grantCashierAccess).not.toHaveBeenCalled();
    expect(screen.getByText(/72/)).toBeInTheDocument();
  });

  it("still grants access with a password inside the limit", async () => {
    const user = userEvent.setup();
    render(
      <CashierAccessModal
        employee={employee}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.type(
      screen.getByLabelText("اسم المستخدم"),
      "cashier-1",
    );
    await user.type(screen.getByLabelText("كلمة المرور"), "secret123");
    await user.click(screen.getByRole("button", { name: "منح الصلاحية" }));

    expect(grantCashierAccess).toHaveBeenCalledWith(employee.id, {
      username: "cashier-1",
      password: "secret123",
    });
  });
});
