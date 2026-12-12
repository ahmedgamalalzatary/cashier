import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AuthUser } from "@cashier/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({
  user: null as AuthUser | null,
}));
const calls = vi.hoisted(() => ({
  listAdmins: vi.fn(),
  createAdmin: vi.fn(),
  updateAdmin: vi.fn(),
}));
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
  {
    id: "019a1234-5678-7000-8000-000000000003",
    name: "فرع قديم",
    isActive: false,
  },
];
const accounts = [
  {
    id: "019a1234-5678-7000-8000-000000000010",
    name: "مدير الفروع",
    username: "branch-manager",
    role: "admin" as const,
    isActive: true,
    isSuperAdmin: false,
    createdAt: "2026-10-08T00:00:00Z",
    branchIds: [branches[0].id],
  },
  {
    id: "019a1234-5678-7000-8000-000000000011",
    name: "مدير موقوف",
    username: "disabled-manager",
    role: "admin" as const,
    isActive: false,
    isSuperAdmin: false,
    createdAt: "2026-10-08T00:00:00Z",
    branchIds: [],
  },
];

vi.mock("../../src/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: scope.user }),
}));
vi.mock("../../src/components/branches/branch-provider", () => ({
  useBranch: () => ({ branches, refresh: vi.fn() }),
}));
vi.mock("../../src/services/admins-service", () => ({
  listAdmins: calls.listAdmins,
  createAdmin: calls.createAdmin,
  updateAdmin: calls.updateAdmin,
}));

import { OnlineAdminsPage } from "../../src/features/online-admins-page";

const superAdmin: AuthUser = {
  id: "019a1234-5678-7000-8000-000000000001",
  name: "Owner",
  role: "admin",
  isSuperAdmin: true,
};
const plainAdmin: AuthUser = { ...superAdmin, isSuperAdmin: false };
const table = () => within(screen.getByRole("table"));
const rowFor = (username: string) =>
  table().getByText(username).closest("tr") as HTMLElement;
const load = async () => {
  render(<OnlineAdminsPage />);
  await screen.findByRole("table");
};

beforeEach(() => {
  scope.user = superAdmin;
  calls.listAdmins.mockReset().mockResolvedValue(accounts);
  calls.createAdmin.mockReset().mockResolvedValue({ id: "new-id" });
  calls.updateAdmin.mockReset().mockResolvedValue({ ok: true });
});

describe("online admin management screen", () => {
  it("refuses an admin that is not the super-admin", () => {
    scope.user = plainAdmin;
    render(<OnlineAdminsPage />);

    expect(
      screen.getByText("لا تملك صلاحية إدارة المديرين"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lists each admin with the branches it may read", async () => {
    await load();

    expect(table().getByText("مدير الفروع")).toBeInTheDocument();
    expect(table().getByText("فرع الشمال")).toBeInTheDocument();
    expect(within(rowFor("branch-manager")).getByText("نشط")).toBeInTheDocument();
    expect(
      within(rowFor("disabled-manager")).getByText("موقوف"),
    ).toBeInTheDocument();
  });

  it("marks the super-admin account as read-only and offers no edit control", async () => {
    calls.listAdmins.mockResolvedValue([
      ...accounts,
      {
        ...accounts[0],
        id: superAdmin.id,
        name: "Owner",
        username: "owner",
        isSuperAdmin: true,
        branchIds: [],
      },
    ]);
    await load();

    const row = rowFor("owner");
    expect(within(row).getByText("من إعدادات الخادم")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /تعديل/ })).toBeNull();
  });

  it("creates an admin assigned to the branches that were picked", async () => {
    const user = userEvent.setup();
    await load();

    await user.click(screen.getByRole("button", { name: /إضافة مدير/ }));
    await user.type(screen.getByLabelText("الاسم"), "مدير جديد");
    await user.type(screen.getByLabelText("اسم المستخدم"), "new-manager");
    await user.type(screen.getByLabelText("كلمة المرور"), "secret123");
    await user.click(screen.getByLabelText("فرع الشمال"));
    await user.click(screen.getByRole("button", { name: "حفظ" }));

    expect(calls.createAdmin).toHaveBeenCalledWith({
      name: "مدير جديد",
      username: "new-manager",
      password: "secret123",
      branchIds: [branches[0].id],
    });
  });

  it("replaces an admin's branches with the new selection in one request", async () => {
    const user = userEvent.setup();
    await load();
    const row = rowFor("branch-manager");

    await user.click(within(row).getByRole("button", { name: /تعديل/ }));
    await user.click(screen.getByLabelText("فرع الجنوب"));
    await user.click(screen.getByRole("button", { name: "حفظ" }));

    expect(calls.updateAdmin).toHaveBeenCalledTimes(1);
    expect(calls.updateAdmin).toHaveBeenCalledWith(row.dataset.id ?? accounts[0].id, {
      name: accounts[0].name,
      username: accounts[0].username,
      branchIds: [branches[0].id, branches[1].id],
    });
  });

  it("keeps an archived branch the admin already reads, and shows it as archived", async () => {
    calls.listAdmins.mockResolvedValue([
      { ...accounts[0], branchIds: [branches[0].id, branches[2].id] },
      accounts[1],
    ]);
    const user = userEvent.setup();
    await load();

    await user.click(
      within(rowFor("branch-manager")).getByRole("button", { name: /تعديل/ }),
    );

    expect(screen.getByLabelText("فرع قديم (مؤرشف)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "حفظ" }));
    expect(calls.updateAdmin).toHaveBeenCalledWith(accounts[0].id, {
      name: accounts[0].name,
      username: accounts[0].username,
      branchIds: [branches[0].id, branches[2].id],
    });
  });

  it("offers no archived branch to an admin that never had it", async () => {
    const user = userEvent.setup();
    await load();

    await user.click(screen.getByRole("button", { name: /إضافة مدير/ }));

    expect(screen.queryByLabelText(/فرع قديم/)).toBeNull();
  });

  it("reactivates a stopped admin", async () => {
    const user = userEvent.setup();
    await load();

    await user.click(
      within(rowFor("disabled-manager")).getByRole("button", { name: /تفعيل/ }),
    );

    expect(calls.updateAdmin).toHaveBeenCalledWith(accounts[1].id, {
      isActive: true,
    });
  });

  it("deactivates an admin instead of deleting the account", async () => {
    const user = userEvent.setup();
    await load();

    await user.click(
      within(rowFor("branch-manager")).getByRole("button", { name: /إيقاف/ }),
    );
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "إيقاف" }));

    expect(calls.updateAdmin).toHaveBeenCalledWith(accounts[0].id, {
      isActive: false,
    });
  });

  it("never offers a delete control", async () => {
    await load();

    expect(screen.queryByRole("button", { name: /حذف/ })).toBeNull();
  });

  it("refuses a password past bcrypt's 72 bytes before calling the server", async () => {
    const user = userEvent.setup();
    await load();

    await user.click(screen.getByRole("button", { name: /إضافة مدير/ }));
    await user.type(screen.getByLabelText("الاسم"), "مدير جديد");
    await user.type(screen.getByLabelText("اسم المستخدم"), "new-manager");
    await user.type(screen.getByLabelText("كلمة المرور"), "ا".repeat(37));
    await user.click(screen.getByRole("button", { name: "حفظ" }));

    expect(calls.createAdmin).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("72");
  });
});
