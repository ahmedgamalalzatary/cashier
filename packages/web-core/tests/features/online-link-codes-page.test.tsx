import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AuthUser } from "@cashier/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({ user: null as AuthUser | null }));
const calls = vi.hoisted(() => ({ generateLinkCode: vi.fn(), createBranch: vi.fn() }));
const branches = [
  {
    id: "019a1234-5678-7000-8000-000000000001",
    name: "فرع الشمال",
    isActive: true,
  },
  {
    id: "019a1234-5678-7000-8000-000000000002",
    name: "فرع الجنوب",
    isActive: true,
  },
];

vi.mock("../../src/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: scope.user }),
}));
vi.mock("../../src/components/branches/branch-provider", () => ({
  useBranch: () => ({ branches, refresh: vi.fn() }),
}));
vi.mock("../../src/services/branches-service", () => ({
  createBranch: calls.createBranch,
}));
vi.mock("../../src/services/link-codes-service", () => ({
  generateLinkCode: calls.generateLinkCode,
}));

import { OnlineLinkCodesPage } from "../../src/features/online-link-codes-page";

const superAdmin: AuthUser = {
  id: "019a1234-5678-7000-8000-000000000001",
  name: "Owner",
  role: "admin",
  isSuperAdmin: true,
};
const plainAdmin: AuthUser = { ...superAdmin, isSuperAdmin: false };
const mint = () => screen.getByRole("button", { name: /إنشاء كود ربط/ });

beforeEach(() => {
  scope.user = superAdmin;
  calls.generateLinkCode.mockReset().mockResolvedValue({
    code: "ABCD2345",
    expiresAt: "2026-10-09T00:00:00.000Z",
  });
});

describe("online link code screen", () => {
  it("refuses an admin that is not the super-admin", () => {
    scope.user = plainAdmin;
    render(<OnlineLinkCodesPage />);

    expect(
      screen.getByText("لا تملك صلاحية إنشاء أكواد الربط"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows no code before one is asked for", () => {
    render(<OnlineLinkCodesPage />);

    expect(screen.queryByText("ABCD2345")).toBeNull();
  });

  it("mints a code for the branch that was chosen", async () => {
    const user = userEvent.setup();
    render(<OnlineLinkCodesPage />);

    await user.selectOptions(screen.getByLabelText("الفرع"), branches[1].id);
    await user.click(mint());

    expect(calls.generateLinkCode).toHaveBeenCalledWith(branches[1].id);
  });

  it("shows the generated code, when it expires and that it is shown once", async () => {
    const user = userEvent.setup();
    render(<OnlineLinkCodesPage />);

    await user.selectOptions(screen.getByLabelText("الفرع"), branches[0].id);
    await user.click(mint());

    expect(await screen.findByText("ABCD2345")).toBeInTheDocument();
    expect(screen.getByText(/ينتهي خلال 24 ساعة/)).toBeInTheDocument();
    expect(
      screen.getByText(/لن يظهر هذا الكود مرة أخرى/),
    ).toBeInTheDocument();
  });

  it("warns that a new code cancels the branch's earlier unused code", () => {
    render(<OnlineLinkCodesPage />);

    expect(
      screen.getByText(/يُلغي أي كود سابق لم يُستخدم/),
    ).toBeInTheDocument();
  });

  it("keeps the branch it is pointing at rather than resetting to the first", async () => {
    const user = userEvent.setup();
    render(<OnlineLinkCodesPage />);

    await user.selectOptions(screen.getByLabelText("الفرع"), branches[1].id);
    await user.click(mint());

    expect(
      await screen.findByText(/كود ربط فرع فرع الجنوب/),
    ).toBeInTheDocument();
  });

  it("keeps the mint button out of reach until a branch is chosen", async () => {
    const user = userEvent.setup();
    render(<OnlineLinkCodesPage />);

    expect(mint()).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("الفرع"), branches[0].id);
    expect(mint()).toBeEnabled();
  });

  it("reports a refused code instead of leaving the screen silent", async () => {
    const user = userEvent.setup();
    calls.generateLinkCode.mockRejectedValueOnce(
      new Error("أحد الفروع غير موجود"),
    );
    render(<OnlineLinkCodesPage />);

    await user.selectOptions(screen.getByLabelText("الفرع"), branches[0].id);
    await user.click(mint());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "أحد الفروع غير موجود",
    );
  });

  it("creates a missing branch and points the code at it", async () => {
    const user = userEvent.setup();
    calls.createBranch.mockResolvedValue({ id: branches[1].id });
    render(<OnlineLinkCodesPage />);

    await user.click(screen.getByRole("button", { name: "فرع جديد" }));
    await user.type(screen.getByLabelText("اسم الفرع الجديد"), "فرع الجنوب");
    await user.click(screen.getByRole("button", { name: "إضافة" }));

    expect(calls.createBranch).toHaveBeenCalledWith("فرع الجنوب");
    expect(screen.getByLabelText("الفرع")).toHaveValue(branches[1].id);
  });
});
