import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  Category,
  InventoryStockRow,
  Item,
  SalaryMonth,
} from "@cashier/shared";
import {
  renderWithProviders,
  testAdmin,
  testCashier,
} from "@cashier/web-core/test-support";
import StocktakesPage from "../../src/app/stocktakes/page";
import { CategoryFormModal } from "../../src/components/categories/category-form-modal";
import { ExpenseEntryForm } from "../../src/components/expenses/expense-entry-form";
import { RecipeFormModal } from "../../src/components/recipes/recipe-form-modal";
import SalariesTab from "../../src/components/salaries/salaries-tab";
import { TransferFormModal } from "../../src/components/transfers/transfer-form-modal";
import { WasteEntryForm } from "../../src/components/waste/waste-entry-form";

const db = vi.hoisted(() => ({
  items: [] as Array<Record<string, unknown>>,
  categories: [] as Array<Record<string, unknown>>,
  expenseCategories: [] as Array<Record<string, unknown>>,
  employees: [] as Array<{ id: string; name: string }>,
  suppliers: [] as Array<Record<string, unknown>>,
  invoices: [] as Array<Record<string, unknown>>,
  push: vi.fn(),
}));
const stockRows = () =>
  db.items.map((item) => ({
    ...item,
    itemId: item.id,
    quantity: "0.000",
  })) as unknown as InventoryStockRow[];

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: db.push, replace: vi.fn() }),
}));
vi.mock("@/services/items-service", () => ({
  listItems: vi.fn(async () => [...db.items]),
  createItem: vi.fn(async (body: Record<string, unknown>) => {
    db.items.push({ ...body, id: "new-item", code: 9, isActive: true });
    return { id: "new-item" };
  }),
}));
vi.mock("@/services/categories-service", () => ({
  listCategories: vi.fn(async () => [...db.categories]),
  createMainCategory: vi.fn(async (name: string) => {
    const created = { id: "new-category", name, parentId: null, isActive: true };
    db.categories.push(created);
    return created;
  }),
}));
vi.mock("@/services/expenses-service", () => ({
  listExpenseCategories: vi.fn(async () => [...db.expenseCategories]),
  createExpenseCategory: vi.fn(async (name: string) => {
    const created = { id: "new-expense", name, isActive: true };
    db.expenseCategories.push(created);
    return created;
  }),
}));
vi.mock("@/services/waste-service", () => ({
  getWasteCatalog: vi.fn(async () => ({
    items: [...db.items],
    recipes: [],
    products: [],
  })),
}));
vi.mock("@/services/inventory-service", () => ({
  getMainWarehouseStock: vi.fn(async () => stockRows()),
  getCafeWarehouseStock: vi.fn(async () => stockRows()),
}));
vi.mock("@/services/stocktakes-service", () => ({
  listStocktakes: vi.fn(async () => []),
}));
vi.mock("@/services/employees-service", () => ({
  employeeSalaryPayload: () => ({}),
  createEmployee: vi.fn(async (body: { name: string }) => {
    db.employees.push({ id: "new-employee", name: body.name });
    return { id: "new-employee" };
  }),
}));
vi.mock("@/services/salaries-service", () => ({
  getSalaryMonth: vi.fn(
    async () =>
      ({
        employees: db.employees.map((employee) => ({
          employeeId: employee.id,
          employeeName: employee.name,
          isActive: true,
          basePay: null,
          bonuses: "0",
          deductions: "0",
          advances: "0",
          netPay: null,
          payment: null,
          blockedReason: "no_salary",
        })),
        advances: [],
        adjustments: [],
      }) as unknown as SalaryMonth,
  ),
}));
vi.mock("@/services/suppliers-service", () => ({
  listSuppliers: vi.fn(async () => [...db.suppliers]),
}));
vi.mock("@/services/purchases-service", () => ({
  listPurchases: vi.fn(async () => [...db.invoices]),
  createPurchase: vi.fn(async () => {
    db.invoices.push({
      id: "new-invoice",
      supplierName: "المورد",
      invoiceNumber: null,
      purchasedAt: "2026-12-27",
    });
    return { id: "new-invoice" };
  }),
  getPurchase: vi.fn(async () => ({
    lines: [
      {
        itemId: "i1",
        itemCode: 1,
        itemName: "دقيق",
        stockUnit: "كجم",
        stockQuantity: "3.000",
        transferredToCafeQuantity: "0",
      },
    ],
  })),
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

type User = ReturnType<typeof userEvent.setup>;

/** Fills the item form that opened on top of the current one, and saves it. */
async function saveNewItem(user: User, name: string) {
  const dialog = await screen.findByRole("dialog", { name: "صنف جديد" });
  await user.type(within(dialog).getByLabelText("اسم الصنف"), name);
  await user.selectOptions(
    await within(dialog).findByLabelText("التصنيف"),
    "c1",
  );
  await user.type(within(dialog).getByLabelText("وحدة المخزون"), "كجم");
  await user.click(within(dialog).getByRole("button", { name: "حفظ الصنف" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "صنف جديد" })).toBeNull(),
  );
}

async function addByName(user: User, link: string, field: string, name: string) {
  await user.click(await screen.findByRole("button", { name: link }));
  await user.type(screen.getByLabelText(field), name);
  await user.click(screen.getByRole("button", { name: "إضافة" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  db.items = [
    { id: "i1", code: 1, name: "دقيق", type: "raw", stockUnit: "كجم", isActive: true },
  ];
  db.categories = [{ id: "c1", name: "خامات", parentId: null, isActive: true }];
  db.expenseCategories = [{ id: "e1", name: "كهرباء", isActive: true }];
  db.employees = [{ id: "p1", name: "أحمد" }];
  db.suppliers = [{ id: "s1", name: "المورد", isActive: true }];
  db.invoices = [];
});

describe("creating a missing record without leaving the form", () => {
  function renderRecipe() {
    render(
      <RecipeFormModal
        editing={null}
        categories={[...db.categories] as unknown as Category[]}
        items={[...db.items] as unknown as Item[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
  }

  it("adds a recipe's category and keeps what was typed", async () => {
    const user = userEvent.setup();
    renderRecipe();
    await user.type(screen.getByLabelText("اسم الوصفة"), "كيكة");
    await addByName(user, "تصنيف جديد", "اسم التصنيف الجديد", "حلويات");

    await waitFor(() =>
      expect(screen.getByLabelText("التصنيف")).toHaveValue("new-category"),
    );
    expect(screen.getByLabelText("اسم الوصفة")).toHaveValue("كيكة");
  });

  it("adds the recipe's resulting item, always as a prepared one", async () => {
    const user = userEvent.setup();
    renderRecipe();
    await user.click(
      screen.getByRole("button", { name: "إضافة صنف مُحضّر جديد" }),
    );
    await saveNewItem(user, "كيكة جاهزة");

    expect(db.items.at(-1)).toMatchObject({ type: "prepared" });
    await waitFor(() =>
      expect(screen.getByPlaceholderText("اختر الصنف الناتج")).toHaveDisplayValue(
        /كيكة جاهزة/,
      ),
    );
  });

  it("adds a waste item for an admin only", async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(
      <WasteEntryForm onSaved={vi.fn()} />,
      { user: testAdmin },
    );
    await user.click(
      await screen.findByRole("button", { name: "إضافة صنف جديد" }),
    );
    await saveNewItem(user, "حليب");
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("اختر الصنف أو منتج الوصفة"),
      ).toHaveDisplayValue(/حليب/),
    );
    unmount();

    renderWithProviders(<WasteEntryForm onSaved={vi.fn()} />, {
      user: testCashier,
    });
    await screen.findByPlaceholderText("اختر الصنف أو منتج الوصفة");
    expect(screen.queryByRole("button", { name: "إضافة صنف جديد" })).toBeNull();
  });

  it("adds an expense category for an admin only", async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(
      <ExpenseEntryForm onSaved={vi.fn()} />,
      { user: testAdmin },
    );
    await addByName(user, "تصنيف جديد", "اسم تصنيف المصروف الجديد", "صيانة");
    await waitFor(() =>
      expect(screen.getByLabelText("تصنيف المصروف")).toHaveValue("new-expense"),
    );
    unmount();

    renderWithProviders(<ExpenseEntryForm onSaved={vi.fn()} />, {
      user: testCashier,
    });
    await screen.findByLabelText("تصنيف المصروف");
    expect(screen.queryByRole("button", { name: "تصنيف جديد" })).toBeNull();
  });

  it("adds an item to a transfer line", async () => {
    const user = userEvent.setup();
    render(
      <TransferFormModal
        mode="request"
        canCreate
        items={stockRows()}
        mainStock={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "إضافة صنف جديد" }));
    await saveNewItem(user, "حليب");
    await waitFor(() =>
      expect(screen.getByPlaceholderText("اختر الصنف")).toHaveDisplayValue(/حليب/),
    );
  });

  it("offers a cashier's transfer request no creation", () => {
    render(
      <TransferFormModal
        mode="request"
        items={stockRows()}
        mainStock={[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "إضافة صنف جديد" })).toBeNull();
  });

  it("records a purchase invoice from the transfer and loads its lines", async () => {
    const user = userEvent.setup();
    const saved = vi.fn();
    render(
      <TransferFormModal
        mode="direct"
        canCreate
        items={stockRows()}
        mainStock={stockRows()}
        onClose={vi.fn()}
        onSaved={saved}
      />,
    );
    await user.click(screen.getByRole("button", { name: "فاتورة شراء جديدة" }));
    const dialog = await screen.findByRole("dialog", {
      name: "فاتورة شراء جديدة",
    });
    await user.click(await within(dialog).findByPlaceholderText("اختر المورد"));
    await user.click(within(dialog).getByRole("option", { name: "المورد" }));
    await user.click(within(dialog).getByPlaceholderText("اختر الصنف"));
    await user.click(within(dialog).getByRole("option", { name: /دقيق/ }));
    await user.type(within(dialog).getByLabelText("الكمية"), "3");
    await user.type(within(dialog).getByLabelText("سعر الوحدة"), "10");
    await user.click(
      within(dialog).getByRole("button", { name: "تأكيد وإضافة للمخزن" }),
    );

    expect(
      await screen.findByRole("checkbox", { name: "تحويل دقيق" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("فاتورة الشراء")).toHaveValue("new-invoice");
    expect(db.push).not.toHaveBeenCalled();
    // saving the inner form must not submit the transfer under it
    expect(saved).not.toHaveBeenCalled();
  });

  it("adds the item a stock adjustment is for", async () => {
    const user = userEvent.setup();
    render(<StocktakesPage />);
    await user.click(await screen.findByRole("button", { name: /تسوية صنف/ }));
    await user.click(screen.getByRole("button", { name: "إضافة صنف جديد" }));
    await saveNewItem(user, "حليب");
    await waitFor(() =>
      expect(screen.getByPlaceholderText("اختر الصنف")).toHaveDisplayValue("حليب"),
    );
  });

  it("adds the employee a salary entry is for", async () => {
    const user = userEvent.setup();
    render(<SalariesTab />);
    await user.click(
      await screen.findByRole("button", { name: /صرف جزء من الراتب/ }),
    );
    await user.click(screen.getByRole("button", { name: "إضافة موظف جديد" }));
    const dialog = await screen.findByRole("dialog", { name: "موظف جديد" });
    await user.type(within(dialog).getByLabelText("اسم الموظف"), "سارة");
    await user.click(within(dialog).getByRole("button", { name: "حفظ الموظف" }));
    await waitFor(() =>
      expect(screen.getByLabelText("الموظف")).toHaveValue("new-employee"),
    );
  });

  it("adds the main category an edited one moves under", async () => {
    const user = userEvent.setup();
    render(
      <CategoryFormModal
        editing={db.categories[0] as unknown as Category}
        parent={null}
        categories={[...db.categories] as unknown as Category[]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    await addByName(user, "تصنيف رئيسي جديد", "اسم التصنيف الرئيسي الجديد", "مخزن");
    await waitFor(() =>
      expect(screen.getByLabelText("التصنيف الرئيسي")).toHaveValue("new-category"),
    );
  });

  it("shows why a new category was refused and keeps its name", async () => {
    const service = await import("@/services/categories-service");
    vi.mocked(service.createMainCategory).mockRejectedValueOnce(
      new Error("الاسم مستخدم"),
    );
    const user = userEvent.setup();
    renderRecipe();
    await addByName(user, "تصنيف جديد", "اسم التصنيف الجديد", "خامات");

    expect(await screen.findByText("الاسم مستخدم")).toBeInTheDocument();
    expect(screen.getByLabelText("اسم التصنيف الجديد")).toHaveValue("خامات");
  });
});
