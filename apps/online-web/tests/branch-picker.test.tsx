import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Branch } from "@cashier/shared";

const scope = vi.hoisted(() => ({
  branch: null as Branch | null,
  branches: [] as Branch[],
  selectBranch: vi.fn(),
}));

vi.mock("@cashier/web-core/components/branches/branch-provider", () => ({
  useBranch: () => ({
    branch: scope.branch,
    branches: scope.branches,
    selectBranch: scope.selectBranch,
  }),
}));

import { BranchPicker } from "@/components/branch-picker";

const active: Branch = {
  id: "019a1234-5678-7000-8000-000000000001",
  name: "فرع الشمال",
  isActive: true,
  createdAt: "2026-10-08T00:00:00Z",
};
const archived: Branch = {
  ...active,
  id: active.id.replace("1", "2"),
  name: "فرع قديم",
  isActive: false,
};

beforeEach(() => {
  scope.branch = active;
  scope.branches = [active, archived];
  scope.selectBranch.mockClear();
});

describe("online branch picker", () => {
  it("offers the branches this admin may read, marking an archived one", () => {
    render(<BranchPicker />);

    expect(
      screen.getByRole("option", { name: "فرع الشمال" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "فرع قديم (مؤرشف)" }),
    ).toBeInTheDocument();
  });

  it("passes a chosen branch to the provider", async () => {
    const user = userEvent.setup();
    render(<BranchPicker />);

    await user.selectOptions(screen.getByLabelText("الفرع"), archived.id);

    expect(scope.selectBranch).toHaveBeenCalledWith(archived.id);
  });

  it("shows that there is no branch instead of an empty dropdown", () => {
    scope.branch = null;
    scope.branches = [];
    render(<BranchPicker />);

    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("لا يوجد فرع")).toBeInTheDocument();
  });
});
