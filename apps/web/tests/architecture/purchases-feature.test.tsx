import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Supplier } from "@cashier/shared";
import SuppliersPage from "../../src/app/suppliers/page";
import { listSuppliers } from "../../src/services/suppliers-service";

vi.mock("@/services/suppliers-service", async (original) => ({
  ...(await original<typeof import("@/services/suppliers-service")>()),
  listSuppliers: vi.fn(),
}));

function supplier(balance: string): Supplier {
  return {
    id: "s1",
    name: "المورد",
    phone: null,
    balance,
    isActive: true,
    createdAt: "2026-01-01T00:00:00",
  } as unknown as Supplier;
}

describe("supplier payment action", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is not offered while the supplier owes nothing", async () => {
    vi.mocked(listSuppliers).mockResolvedValue([supplier("0.00")]);
    render(<SuppliersPage />);

    const table = await screen.findByRole("table");
    expect(within(table).getAllByText("المورد").length).toBeGreaterThan(0);
    expect(
      within(table).queryByRole("button", { name: "تسجيل دفعة" }),
    ).toBeNull();
  });

  it("is offered once the supplier owes money", async () => {
    vi.mocked(listSuppliers).mockResolvedValue([supplier("25.00")]);
    render(<SuppliersPage />);

    const table = await screen.findByRole("table");
    expect(
      within(table).getByRole("button", { name: "تسجيل دفعة" }),
    ).toBeInTheDocument();
  });
});
