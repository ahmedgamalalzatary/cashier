import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser, ManagedUser } from "@cashier/shared";
import { testId } from "@cashier/shared/test-support";
import {
  renderWithProviders,
  testAdmin,
} from "@cashier/web-core/test-support";
import { UsersPage } from "@cashier/web-core/features/users-page";
import { listUsers } from "@cashier/web-core/services/users-service";

vi.mock("@cashier/web-core/services/users-service", async (original) => ({
  ...(await original<typeof import("@cashier/web-core/services/users-service")>()),
  listUsers: vi.fn(),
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

function managedUser(overrides: Partial<ManagedUser> = {}): ManagedUser {
  return {
    id: testId(10),
    name: "مدير",
    username: "admin-two",
    role: "admin",
    isActive: true,
    isSuperAdmin: false,
    ...overrides,
  } as ManagedUser;
}

async function usersTable() {
  return screen.findByRole("table", { name: "مستخدمو النظام" });
}

describe("user management boundaries", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps cashier account actions in the employee feature", async () => {
    vi.mocked(listUsers).mockResolvedValue([
      managedUser({ id: testId(11), name: "كاشير", role: "cashier" }),
    ]);
    renderWithProviders(<UsersPage />, { user: testAdmin });

    const row = within(await usersTable()).getByRole("row", {
      name: /كاشير/,
    });
    expect(within(row).getByText("يُدار من سجل الموظف")).toBeInTheDocument();
    expect(
      within(row).queryByRole("button", {
        name: "تعديل الحساب أو كلمة المرور",
      }),
    ).toBeNull();
  });

  it("lets the super-admin edit another admin account", async () => {
    vi.mocked(listUsers).mockResolvedValue([managedUser({ name: "مدير ثانٍ" })]);
    renderWithProviders(<UsersPage />, { user: testAdmin });

    const row = within(await usersTable()).getByRole("row", {
      name: /مدير ثانٍ/,
    });
    expect(
      within(row).getByRole("button", {
        name: "تعديل الحساب أو كلمة المرور",
      }),
    ).toBeInTheDocument();
  });

  it("shows a plain admin the accounts as view-only", async () => {
    const plainAdmin: AuthUser = {
      id: testId(12),
      name: "مدير عادي",
      role: "admin",
      branchId: null,
      isSuperAdmin: false,
    };
    vi.mocked(listUsers).mockResolvedValue([managedUser({ name: "مدير ثانٍ" })]);
    renderWithProviders(<UsersPage />, { user: plainAdmin });

    const table = await usersTable();
    const row = within(table).getByRole("row", { name: /مدير ثانٍ/ });
    expect(within(row).getByText("عرض فقط")).toBeInTheDocument();
    expect(
      within(row).queryByRole("button", {
        name: "تعديل الحساب أو كلمة المرور",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /مدير جديد/ }),
    ).toBeNull();
  });
});
