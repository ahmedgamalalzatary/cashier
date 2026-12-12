import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { testId } from "@cashier/shared/test-support";
import type { AuthUser, Branch } from "@cashier/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BranchProvider,
  useBranch,
} from "../../../src/components/branches/branch-provider";
import {
  BRANCH_CHANGED_EVENT,
  selectedBranchId,
} from "../../../src/lib/branch-session";
import { listBranches } from "../../../src/services/branches-service";

const scope = vi.hoisted(() => ({
  user: null as AuthUser | null,
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: scope.replace }),
}));
vi.mock("../../../src/components/auth/auth-provider", () => ({
  useAuth: () => ({ user: scope.user }),
}));
vi.mock("../../../src/services/branches-service", () => ({
  listBranches: vi.fn(),
}));

const first = "019a1234-5678-7000-8000-000000000401";
const second = "019a1234-5678-7000-8000-000000000402";
const unknown = "019a1234-5678-7000-8000-000000000409";
const admin: AuthUser = {
  id: testId(3),
  name: "Admin",
  role: "admin",
  isSuperAdmin: false,
};
const rows: Branch[] = [first, second].map((id) => ({
  id,
  name: id === first ? "First" : "Second",
  isActive: true,
  createdAt: "2026-10-08T00:00:00Z",
}));
let accountCounter = 500;

function Harness({ target }: { target: string }) {
  const { branch, branches, error, selectBranch, refresh } = useBranch();
  return (
    <div>
      <p>{branch ? `branch:${branch.id}` : "branch:none"}</p>
      <p>{`count:${branches.length}`}</p>
      <p>{`error:${error ?? "none"}`}</p>
      <button onClick={() => selectBranch(target)}>select target</button>
      <button onClick={() => void refresh()}>refresh branches</button>
    </div>
  );
}

function renderProvider(target = first) {
  return render(
    <BranchProvider>
      <Harness target={target} />
    </BranchProvider>,
  );
}

/** What another tab's write looks like to this tab. */
function anotherTabSelected(branchId: string, userId: string) {
  window.localStorage.setItem(`cashier.branch.${userId}`, branchId);
  // `key: null` is how a storage clear reaches listeners; it also drops the
  // in-memory selection this tab is holding, which is what a real write does.
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
}

const settle = async () => {
  for (let turn = 0; turn < 6; turn++) await Promise.resolve();
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  // a fresh account id keeps the in-memory selection map out of other tests
  scope.user = { ...admin, id: testId(++accountCounter) };
  vi.mocked(listBranches).mockReset().mockResolvedValue(rows);
});

describe("UUID branch workspaces", () => {
  it("selects an available UUID when no branch has been saved", async () => {
    renderProvider();

    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();
    expect(
      window.localStorage.getItem(`cashier.branch.${scope.user!.id}`),
    ).toBe(first);
  });

  it("restores a saved UUID and resets the page when another workspace is selected", async () => {
    window.localStorage.setItem(`cashier.branch.${scope.user!.id}`, second);
    const user = userEvent.setup();
    renderProvider();

    expect(await screen.findByText(`branch:${second}`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "select target" }));

    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();
    expect(
      window.localStorage.getItem(`cashier.branch.${scope.user!.id}`),
    ).toBe(first);
    expect(scope.replace).toHaveBeenCalledWith("/");
  });

  it("reports no branch and invents none when none is available", async () => {
    vi.mocked(listBranches).mockResolvedValue([]);
    renderProvider();

    expect(await screen.findByText("branch:none")).toBeInTheDocument();
    expect(screen.getByText("count:0")).toBeInTheDocument();
    expect(
      window.localStorage.getItem(`cashier.branch.${scope.user!.id}`),
    ).toBeNull();
  });

  it("uses the cashier's assigned UUID even when a different workspace is saved", async () => {
    scope.user = { ...admin, id: testId(++accountCounter), role: "cashier", branchId: second };
    window.localStorage.setItem(`cashier.branch.${scope.user.id}`, first);
    const user = userEvent.setup();
    renderProvider();

    expect(await screen.findByText(`branch:${second}`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "select target" }));

    expect(screen.getByText(`branch:${second}`)).toBeInTheDocument();
    expect(scope.replace).not.toHaveBeenCalled();
  });
});

describe("a signed-in admin whose branch list is empty", () => {
  beforeEach(() => {
    scope.user = { ...admin, id: testId(++accountCounter), isSuperAdmin: true };
    vi.mocked(listBranches).mockResolvedValue([]);
  });

  it("still renders its children, so the shell and its way out stay reachable", async () => {
    renderProvider();

    expect(await screen.findByText("branch:none")).toBeInTheDocument();
  });

  it("reports no selected branch and invents none", async () => {
    renderProvider();

    expect(await screen.findByText("branch:none")).toBeInTheDocument();
    expect(screen.getByText("count:0")).toBeInTheDocument();
    expect(screen.getByText("error:none")).toBeInTheDocument();
    expect(
      window.localStorage.getItem(`cashier.branch.${scope.user!.id}`),
    ).toBeNull();
  });

  it("picks up the first branch once one is created and refreshed", async () => {
    const user = userEvent.setup();
    renderProvider();
    expect(await screen.findByText("branch:none")).toBeInTheDocument();
    const created: Branch = { ...rows[0], name: "First branch" };
    vi.mocked(listBranches).mockResolvedValue([created]);

    await user.click(screen.getByRole("button", { name: "refresh branches" }));

    expect(await screen.findByText(`branch:${created.id}`)).toBeInTheDocument();
    expect(screen.getByText("count:1")).toBeInTheDocument();
  });
});

describe("a workspace another tab selected", () => {
  it("shows nothing branch-scoped while the new selection cannot be resolved", async () => {
    const userId = scope.user!.id;
    renderProvider();
    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();

    // the branch is real but this tab has not loaded it yet
    let release!: (rows: Branch[]) => void;
    vi.mocked(listBranches).mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    anotherTabSelected(unknown, userId);

    expect(await screen.findByText("جارٍ تحميل الفرع…")).toBeInTheDocument();
    expect(screen.queryByText(/^branch:/)).toBeNull();

    release([...rows, { ...rows[0], id: unknown, name: "Other tab" }]);
    expect(await screen.findByText(`branch:${unknown}`)).toBeInTheDocument();
  });

  it("keeps a real workspace when the selection it cannot see is gone", async () => {
    const userId = scope.user!.id;
    renderProvider();
    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();
    // the branch was deleted in the other tab, so it never comes back
    vi.mocked(listBranches).mockResolvedValue([rows[1]]);

    anotherTabSelected(unknown, userId);

    expect(await screen.findByText(`branch:${second}`)).toBeInTheDocument();
  });

  it("stays suspended when the refresh that would resolve it fails", async () => {
    const userId = scope.user!.id;
    renderProvider();
    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();
    vi.mocked(listBranches).mockRejectedValue(new Error("تعذر تحميل الفروع"));

    anotherTabSelected(unknown, userId);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "تعذر تحميل الفروع",
    );
    // a failure is not proof the branch is gone, so nothing branch-scoped renders
    expect(screen.queryByText(/^branch:/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "إعادة المحاولة" }),
    ).toBeInTheDocument();
  });

  it("retries from the visible suspended state and reveals only the resolved branch", async () => {
    const userId = scope.user!.id;
    const user = userEvent.setup();
    renderProvider();
    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();
    vi.mocked(listBranches).mockRejectedValue(new Error("تعذر تحميل الفروع"));
    anotherTabSelected(unknown, userId);
    await screen.findByRole("alert");

    let release!: (value: Branch[]) => void;
    vi.mocked(listBranches).mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    await user.click(screen.getByRole("button", { name: "إعادة المحاولة" }));

    expect(await screen.findByText("جارٍ تحميل الفرع…")).toBeInTheDocument();
    expect(screen.queryByText(/^branch:/)).toBeNull();

    release([...rows, { ...rows[0], id: unknown, name: "New branch" }]);
    expect(await screen.findByText(`branch:${unknown}`)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("resumes a known selection made while another tab's unknown selection is pending", async () => {
    const userId = scope.user!.id;
    renderProvider();
    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();

    let release!: (value: Branch[]) => void;
    vi.mocked(listBranches)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        }),
      )
      .mockRejectedValueOnce(new Error("تعذر تحديث الفروع"));

    anotherTabSelected(unknown, userId);
    anotherTabSelected(second, userId);

    expect(await screen.findByText(`branch:${second}`)).toBeInTheDocument();
    release([...rows, { ...rows[0], id: unknown }]);
    await settle();

    expect(screen.getByText(`branch:${second}`)).toBeInTheDocument();
    expect(
      window.localStorage.getItem(`cashier.branch.${userId}`),
    ).toBe(second);
    expect(selectedBranchId(scope.user!)).toBe(second);
  });
});

describe("a branch list that could not be loaded", () => {
  it("keeps the children and the way out, and says what went wrong", async () => {
    vi.mocked(listBranches).mockRejectedValue(new Error("تعذر تحميل الفروع"));
    renderProvider();

    expect(await screen.findByText("error:تعذر تحميل الفروع")).toBeInTheDocument();
    // the initial failure still renders the shell for recovery
    expect(screen.getByText("branch:none")).toBeInTheDocument();
  });

  it("can be retried from the page that shows the failure", async () => {
    const user = userEvent.setup();
    vi.mocked(listBranches).mockRejectedValueOnce(
      new Error("تعذر تحميل الفروع"),
    );
    renderProvider();
    await screen.findByText("error:تعذر تحميل الفروع");
    vi.mocked(listBranches).mockResolvedValue(rows);

    await user.click(screen.getByRole("button", { name: "refresh branches" }));

    expect(await screen.findByText(`branch:${first}`)).toBeInTheDocument();
    expect(screen.getByText("error:none")).toBeInTheDocument();
  });
});
