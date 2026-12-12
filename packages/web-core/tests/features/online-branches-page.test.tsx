import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AuthUser, Branch } from "@cashier/shared";
import { testId } from "@cashier/shared/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({
  user: null as AuthUser | null,
  refresh: vi.fn(),
}));
const calls = vi.hoisted(() => ({
  createBranch: vi.fn(),
  updateBranch: vi.fn(),
  archiveBranch: vi.fn(),
  listDeviceStatus: vi.fn(),
}));
const branches: Branch[] = [
  {
    id: "019a1234-5678-7000-8000-000000000001",
    name: "فرع الشمال",
    isActive: true,
    createdAt: "2026-10-08T00:00:00Z",
  },
  {
    id: "019a1234-5678-7000-8000-000000000002",
    name: "فرع الجنوب",
    isActive: false,
    createdAt: "2026-10-08T00:00:00Z",
  },
];

vi.mock("../../src/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: scope.user }),
}));
vi.mock("../../src/components/branches/branch-provider", () => ({
  useBranch: () => ({ branches, refresh: scope.refresh }),
}));
vi.mock("../../src/services/devices-service", () => ({
  listDeviceStatus: calls.listDeviceStatus,
}));
vi.mock("../../src/services/branches-service", () => ({
  createBranch: calls.createBranch,
  updateBranch: calls.updateBranch,
  archiveBranch: calls.archiveBranch,
}));

import { OnlineBranchesPage } from "../../src/features/online-branches-page";

const superAdmin: AuthUser = {
  id: testId(9),
  name: "Owner",
  role: "admin",
  isSuperAdmin: true,
};
const plainAdmin: AuthUser = { ...superAdmin, id: testId(8), isSuperAdmin: false };
const table = () => within(screen.getByRole("table"));
const rowFor = (name: string) =>
  table().getByText(name).closest("tr") as HTMLElement;

beforeEach(() => {
  scope.user = superAdmin;
  scope.refresh.mockReset().mockResolvedValue(undefined);
  calls.listDeviceStatus.mockReset().mockResolvedValue([]);
  calls.createBranch.mockReset().mockResolvedValue(branches[0]);
  calls.updateBranch.mockReset().mockResolvedValue(branches[0]);
  calls.archiveBranch.mockReset().mockResolvedValue(branches[0]);
});

describe("online branch management screen", () => {
  it("shows each branch's desktop version, last contact and last backup", async () => {
    calls.listDeviceStatus.mockResolvedValue([
      {
        branchId: branches[0].id,
        appVersion: "0.2.5",
        linkedAt: "2026-10-01T10:00:00.000Z",
        lastSeenAt: "2026-10-10T10:00:00.000Z",
        lastUploadAt: "2026-10-10T09:30:00.000Z",
      },
    ]);
    render(<OnlineBranchesPage />);

    expect(await table().findByText("0.2.5")).toBeInTheDocument();
    expect(within(rowFor("فرع الجنوب")).getByText("غير مرتبط")).toBeInTheDocument();
    expect(screen.getByText(/الإصدارات المستخدمة/)).toBeInTheDocument();
  });

  it("refuses an admin that is not the super-admin", () => {
    scope.user = plainAdmin;
    render(<OnlineBranchesPage />);

    expect(screen.getByText("لا تملك صلاحية إدارة الفروع")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lists every branch with its state", () => {
    render(<OnlineBranchesPage />);

    expect(table().getByText("فرع الشمال")).toBeInTheDocument();
    expect(within(rowFor("فرع الشمال")).getByText("نشط")).toBeInTheDocument();
    expect(
      within(rowFor("فرع الجنوب")).getByText("مؤرشف"),
    ).toBeInTheDocument();
  });

  it("creates a branch through the online API", async () => {
    const user = userEvent.setup();
    render(<OnlineBranchesPage />);

    await user.click(screen.getByRole("button", { name: /إضافة فرع/ }));
    await user.type(screen.getByLabelText("اسم الفرع"), "فرع جديد");
    await user.click(screen.getByRole("button", { name: "حفظ الفرع" }));

    expect(calls.createBranch).toHaveBeenCalledWith("فرع جديد");
    expect(scope.refresh).toHaveBeenCalled();
  });

  it("archives a branch only after the super-admin confirms", async () => {
    const user = userEvent.setup();
    render(<OnlineBranchesPage />);

    await user.click(
      within(rowFor("فرع الشمال")).getByRole("button", { name: /أرشفة/ }),
    );
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "أرشفة" }));

    expect(calls.archiveBranch).toHaveBeenCalledWith(branches[0].id);
  });

  it("reopens an archived branch and offers no archive control for it", async () => {
    const user = userEvent.setup();
    render(<OnlineBranchesPage />);
    const archivedRow = rowFor("فرع الجنوب");

    expect(
      within(archivedRow).queryByRole("button", { name: /أرشفة/ }),
    ).toBeNull();
    await user.click(
      within(archivedRow).getByRole("button", { name: /إعادة فتح/ }),
    );

    expect(calls.updateBranch).toHaveBeenCalledWith(branches[1].id, {
      isActive: true,
    });
  });
});
