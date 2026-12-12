import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@cashier/shared/test-support";

const scope = vi.hoisted(() => ({
  user: null as {
    id: string;
    name: string;
    role: string;
    branchId: null;
    isSuperAdmin: boolean;
  } | null,
  logout: vi.fn(),
}));

vi.mock("@cashier/web-core/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: scope.user, logout: scope.logout, login: vi.fn() }),
}));
vi.mock("@/components/branch-picker", () => ({ BranchPicker: () => null }));

import { OnlineShell } from "@/components/online-shell";

const signedIn = (isSuperAdmin = true) => {
  scope.user = {
    id: testId(9),
    name: "Manager",
    role: "admin",
    branchId: null,
    isSuperAdmin,
  };
};

beforeEach(() => {
  scope.user = null;
  scope.logout.mockClear();
});

describe("online shell", () => {
  it("keeps the sign-in page free of the branch header", () => {
    render(<OnlineShell>reports</OnlineShell>);

    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.getByText("reports")).toBeInTheDocument();
  });

  it("offers a way out once signed in", async () => {
    const user = userEvent.setup();
    signedIn();
    render(<OnlineShell>reports</OnlineShell>);

    expect(screen.getByRole("banner")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "تسجيل الخروج" }));
    expect(scope.logout).toHaveBeenCalledOnce();
  });

  it("offers branch management to the super-admin only", () => {
    signedIn(true);
    const { unmount } = render(<OnlineShell>reports</OnlineShell>);
    expect(
      screen.getByRole("link", { name: "إدارة الفروع" }),
    ).toBeInTheDocument();
    unmount();

    signedIn(false);
    render(<OnlineShell>reports</OnlineShell>);
    expect(
      screen.queryByRole("link", { name: "إدارة الفروع" }),
    ).toBeNull();
  });

  it("offers admin management to the super-admin only", () => {
    signedIn(true);
    const { unmount } = render(<OnlineShell>reports</OnlineShell>);
    expect(
      screen.getByRole("link", { name: "إدارة المديرين" }),
    ).toBeInTheDocument();
    unmount();

    signedIn(false);
    render(<OnlineShell>reports</OnlineShell>);
    expect(
      screen.queryByRole("link", { name: "إدارة المديرين" }),
    ).toBeNull();
  });

  it("offers link code generation to the super-admin only", () => {
    signedIn(true);
    const { unmount } = render(<OnlineShell>reports</OnlineShell>);
    expect(
      screen.getByRole("link", { name: "أكواد ربط الأجهزة" }),
    ).toBeInTheDocument();
    unmount();

    signedIn(false);
    render(<OnlineShell>reports</OnlineShell>);
    expect(
      screen.queryByRole("link", { name: "أكواد ربط الأجهزة" }),
    ).toBeNull();
  });
});
