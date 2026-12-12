import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpenseCategory } from "@cashier/shared";
import {
  renderWithProviders,
  testAdmin,
} from "@cashier/web-core/test-support";
import ExpensesPage from "../../src/app/expenses/page";
import { ExpenseEntryForm } from "../../src/components/expenses/expense-entry-form";
import { createExpense } from "../../src/services/expenses-service";

const api = vi.hoisted(() => ({
  listExpenseCategories: vi.fn(),
  listExpenses: vi.fn(),
}));

vi.mock("@/services/expenses-service", async (original) => ({
  ...(await original<typeof import("@/services/expenses-service")>()),
  createExpense: vi.fn(),
  listExpenseCategories: api.listExpenseCategories,
  listExpenses: api.listExpenses,
}));
vi.mock("@cashier/web-core/services/auth-service", () => ({
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  currentUser: vi.fn(async () => {
    throw new Error("currentUser is not stubbed");
  }),
}));
vi.mock("@cashier/web-core/services/branch-service", () => ({
  listBranches: vi.fn(async () => []),
}));
vi.mock("@cashier/web-core/services/branches-service", () => ({
  listBranches: vi.fn(async () => []),
}));

const category: ExpenseCategory = {
  id: "cat-1",
  name: "كهرباء",
  isActive: true,
  createdAt: "2026-01-01T00:00:00",
} as ExpenseCategory;

async function fillExpense() {
  const user = userEvent.setup();
  await user.selectOptions(
    await screen.findByLabelText("تصنيف المصروف"),
    category.id,
  );
  await user.type(screen.getByLabelText("المبلغ"), "40");
  return user;
}

describe("expenses feature", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listExpenseCategories.mockResolvedValue([category]);
    api.listExpenses.mockResolvedValue([]);
    vi.mocked(createExpense).mockResolvedValue({ id: "e1" } as never);
  });

  it("reuses the request id when a failed expense is submitted again", async () => {
    vi.mocked(createExpense)
      .mockRejectedValueOnce(new Error("انقطع الاتصال"))
      .mockResolvedValueOnce({ id: "e1" } as never);
    renderWithProviders(
      <ExpenseEntryForm categories={[category]} onSaved={vi.fn()} />,
      { user: testAdmin },
    );

    const user = await fillExpense();
    await user.click(screen.getByRole("button", { name: "تسجيل المصروف" }));
    await waitFor(() => expect(createExpense).toHaveBeenCalledOnce());
    await user.click(screen.getByRole("button", { name: "تسجيل المصروف" }));
    await waitFor(() => expect(createExpense).toHaveBeenCalledTimes(2));

    const [first, retry] = vi.mocked(createExpense).mock.calls;
    expect(first![0]).toMatchObject({
      categoryId: category.id,
      amount: 40,
      note: null,
    });
    expect(retry![0].clientRequestId).toBe(first![0].clientRequestId);
  });

  it("uses a new request id for the expense after a successful one", async () => {
    renderWithProviders(
      <ExpenseEntryForm categories={[category]} onSaved={vi.fn()} />,
      { user: testAdmin },
    );

    const user = await fillExpense();
    await user.click(screen.getByRole("button", { name: "تسجيل المصروف" }));
    await waitFor(() => expect(createExpense).toHaveBeenCalledOnce());

    await fillExpense();
    await user.click(screen.getByRole("button", { name: "تسجيل المصروف" }));
    await waitFor(() => expect(createExpense).toHaveBeenCalledTimes(2));

    const [first, second] = vi.mocked(createExpense).mock.calls;
    expect(second![0].clientRequestId).not.toBe(first![0].clientRequestId);
  });

  it("clears the amount once the expense is created", async () => {
    const onSaved = vi.fn();
    renderWithProviders(
      <ExpenseEntryForm categories={[category]} onSaved={onSaved} />,
      { user: testAdmin },
    );

    const user = await fillExpense();
    await user.click(screen.getByRole("button", { name: "تسجيل المصروف" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("المبلغ")).toHaveValue(null);
  });

  it("reports a saved expense whose list reload failed", async () => {
    api.listExpenses
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("انقطع الاتصال"));
    renderWithProviders(<ExpensesPage />, { user: testAdmin });

    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "تسجيل مصروف" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(
      await screen.findByLabelText("تصنيف المصروف"),
      category.id,
    );
    await user.type(screen.getByLabelText("المبلغ"), "40");
    await user.click(screen.getByRole("button", { name: "تسجيل المصروف" }));

    expect(
      await screen.findByText("تم تسجيل المصروف، لكن تعذر تحديث البيانات"),
    ).toBeInTheDocument();
    expect(createExpense).toHaveBeenCalledOnce();
    void dialog;
  });
});
