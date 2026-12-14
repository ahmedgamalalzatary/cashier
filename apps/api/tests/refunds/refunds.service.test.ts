import { testId } from "@cashier/shared/test-support";
import bcrypt from "bcryptjs";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@cashier/shared";
import type { RefundsRepository } from "../../src/modules/refunds/refunds.repository.js";
import { RefundsService } from "../../src/modules/refunds/refunds.service.js";

const REFUND_PASSWORD = "4321";
const REFUND_PASSWORD_HASH = bcrypt.hashSync(REFUND_PASSWORD, 4);

const cashierActor: AuthUser = {
  id: testId(9),
  name: "Cashier",
  role: "cashier",
  branchId: testId(1),
  isSuperAdmin: false,
};

const adminActor: AuthUser = {
  id: testId(11),
  name: "Admin",
  role: "admin",
  branchId: null,
  isSuperAdmin: true,
};

const recipeLine = (overrides: Record<string, unknown> = {}) => ({
  id: testId(1),
  quantity: "2.000",
  type: "recipe",
  productName: "كابتشينو",
  sizeName: "وسط",
  unitPrice: "30.00",
  lineSubtotal: "60.00",
  ...overrides,
});

function txForCreate(overrides: Record<string, unknown> = {}) {
  return {
    findByClientRequestId: vi.fn(async () => undefined),
    findOpenShiftForCashier: vi.fn(async () => ({ id: testId(3) })),
    lockOrder: vi.fn(async () => ({
      id: testId(10),
      subtotal: "100.00",
      total: "90.00",
    })),
    lockOrderLines: vi.fn(async () => [recipeLine()]),
    refundedQuantities: vi.fn(async () => []),
    financialTotals: vi.fn(async () => ({ gross: "0.00", refunded: "0.00" })),
    createRefund: vi.fn(async () => testId(55)),
    createLine: vi.fn(async () => testId(100)),
    updateTotalCost: vi.fn(async () => undefined),
    allocations: vi.fn(async () => []),
    returnedAllocationQuantities: vi.fn(async () => []),
    ...overrides,
  };
}

function repoForCreate(tx: Record<string, unknown>) {
  return {
    transaction: vi.fn(async (run) =>
      run(tx, { receive: vi.fn(async () => ({ batchId: testId(1) })) }),
    ),
    findByClientRequestId: vi.fn(async () => undefined),
    refundPasswordHash: vi.fn(async () => REFUND_PASSWORD_HASH),
    find: vi.fn(async () => ({ id: testId(55) })),
    listLines: vi.fn(async () => []),
  } as unknown as RefundsRepository;
}

const refundInput = {
  clientRequestId: "8f345091-c497-4b8b-b4f3-a8ebdc47dd31",
  orderId: testId(10),
  reason: "طلب العميل",
  lines: [{ orderLineId: testId(1), quantity: 2, stockAction: null }],
  adminPassword: REFUND_PASSWORD,
};

describe("RefundsService refund password", () => {
  it("refuses every cashier refund until an admin sets the password", async () => {
    const repo = repoForCreate(txForCreate());
    (repo as unknown as { refundPasswordHash: () => Promise<null> }).refundPasswordHash =
      vi.fn(async () => null);

    await expect(
      new RefundsService(repo).create(refundInput, cashierActor),
    ).rejects.toMatchObject({ status: 409 });
    expect(repo.transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["a wrong password", "0000"],
    ["no password", undefined],
  ])("refuses a cashier refund with %s and changes nothing", async (_case, adminPassword) => {
    const repo = repoForCreate(txForCreate());

    await expect(
      new RefundsService(repo).create({ ...refundInput, adminPassword }, cashierActor),
    ).rejects.toMatchObject({ status: 403 });
    expect(repo.transaction).not.toHaveBeenCalled();
  });

  it("locks a cashier out after five wrong passwords, even for the right one", async () => {
    let now = 0;
    const service = new RefundsService(
      repoForCreate(txForCreate()),
      bcrypt.compare,
      () => now,
    );
    for (let attempt = 0; attempt < 5; attempt++)
      await expect(
        service.create({ ...refundInput, adminPassword: "0000" }, cashierActor),
      ).rejects.toMatchObject({ status: 403 });

    await expect(service.create(refundInput, cashierActor)).rejects.toMatchObject({
      status: 429,
    });
    now += 15 * 60_000;
    await expect(service.create(refundInput, cashierActor)).resolves.toBeDefined();
  });

  it("forgives earlier wrong passwords once the right one is typed", async () => {
    const service = new RefundsService(repoForCreate(txForCreate()));
    for (let attempt = 0; attempt < 4; attempt++)
      await expect(
        service.create({ ...refundInput, adminPassword: "0000" }, cashierActor),
      ).rejects.toMatchObject({ status: 403 });
    await service.create(refundInput, cashierActor);
    for (let attempt = 0; attempt < 4; attempt++)
      await expect(
        service.create({ ...refundInput, adminPassword: "0000" }, cashierActor),
      ).rejects.toMatchObject({ status: 403 });
  });

  it("records a cashier refund with the right password", async () => {
    const repo = repoForCreate(txForCreate());

    await expect(
      new RefundsService(repo).create(refundInput, cashierActor),
    ).resolves.toMatchObject({ id: testId(55) });
  });

  it("never asks an admin for it", async () => {
    const repo = repoForCreate(txForCreate());

    await new RefundsService(repo).create(
      { ...refundInput, adminPassword: undefined },
      adminActor,
    );
    expect(repo.refundPasswordHash).not.toHaveBeenCalled();
  });

  it("stores only a hash that the new password matches", async () => {
    const saveRefundPasswordHash = vi.fn(async () => undefined);
    const repo = {
      ...repoForCreate(txForCreate()),
      saveRefundPasswordHash,
    } as unknown as RefundsRepository;

    await new RefundsService(repo).setRefundPassword("9876");

    const [hash] = saveRefundPasswordHash.mock.calls[0] as unknown as [string];
    expect(hash).not.toContain("9876");
    expect(await bcrypt.compare("9876", hash)).toBe(true);
  });

  it("tells an admin whether a password is set", async () => {
    const repo = repoForCreate(txForCreate());
    await expect(new RefundsService(repo).refundPasswordStatus()).resolves.toEqual({
      isSet: true,
    });
    (repo as unknown as { refundPasswordHash: () => Promise<null> }).refundPasswordHash =
      vi.fn(async () => null);
    await expect(new RefundsService(repo).refundPasswordStatus()).resolves.toEqual({
      isSet: false,
    });
  });
});

describe("RefundsService.create discount-share math", () => {
  it("splits a discounted total across lines in line-id order", async () => {
    const tx = txForCreate({
      lockOrderLines: vi.fn(async () => [
        recipeLine(),
        recipeLine({
          id: testId(2),
          quantity: "1.000",
          productName: "شاي",
          sizeName: "صغير",
          unitPrice: "40.00",
          lineSubtotal: "40.00",
        }),
      ]),
    });
    const repo = repoForCreate(tx);

    const refund = await new RefundsService(repo).create(
      {
        ...refundInput,
        lines: [
          { orderLineId: testId(2), quantity: 1, stockAction: null },
          { orderLineId: testId(1), quantity: 2, stockAction: null },
        ],
      },
      cashierActor,
    );

    expect(refund).toEqual({ id: testId(55), lines: [] });
    expect(tx.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({ amount: "90.00" }),
    );
    const lineCalls = tx.createLine.mock.calls.map((call) => call[0]);
    expect(lineCalls).toEqual([
      expect.objectContaining({
        grossAmount: "60.00",
        refundAmount: "54.00",
      }),
      expect.objectContaining({
        grossAmount: "40.00",
        refundAmount: "36.00",
      }),
    ]);
    expect(tx.updateTotalCost).toHaveBeenCalledWith(testId(55), "0.00");
  });

  it("409s when the refund exceeds the remaining cash balance", async () => {
    const tx = txForCreate({
      financialTotals: vi.fn(async () => ({
        gross: "0.00",
        refunded: "80.00",
      })),
    });
    const repo = repoForCreate(tx);

    await expect(
      new RefundsService(repo).create(refundInput, cashierActor),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.createRefund).not.toHaveBeenCalled();
  });

  it("allows a zero-cash refund for a fully discounted order", async () => {
    const tx = txForCreate({
      lockOrder: vi.fn(async () => ({
        id: testId(10),
        subtotal: "0.00",
        total: "0.00",
      })),
      lockOrderLines: vi.fn(async () => [
        recipeLine({ lineSubtotal: "0.00" }),
      ]),
    });
    const repo = repoForCreate(tx);

    const refund = await new RefundsService(repo).create(
      refundInput,
      cashierActor,
    );

    // the goods still come back; only the cash leg is zero
    expect(refund).toEqual({ id: testId(55), lines: [] });
    expect(tx.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({ amount: "0.00" }),
    );
  });
});

describe("RefundsService.create guards", () => {
  it("409s without an open shift and 404s a missing order", async () => {
    const noShift = repoForCreate(
      txForCreate({
        findOpenShiftForCashier: vi.fn(async () => undefined),
      }),
    );
    await expect(
      new RefundsService(noShift).create(refundInput, cashierActor),
    ).rejects.toMatchObject({ status: 409 });

    const noOrder = repoForCreate(
      txForCreate({ lockOrder: vi.fn(async () => undefined) }),
    );
    await expect(
      new RefundsService(noOrder).create(refundInput, cashierActor),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("400s a line that does not belong to the order", async () => {
    const tx = txForCreate({ lockOrderLines: vi.fn(async () => []) });
    const repo = repoForCreate(tx);

    await expect(
      new RefundsService(repo).create(refundInput, cashierActor),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("409s a return beyond the sold quantity", async () => {
    const tx = txForCreate({
      refundedQuantities: vi.fn(async () => [
        { orderLineId: testId(1), quantity: "1.500", grossAmount: "45.00" },
      ]),
    });
    const repo = repoForCreate(tx);

    await expect(
      new RefundsService(repo).create(refundInput, cashierActor),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("400s fractional recipe quantities and wrong stock actions", async () => {
    const fractional = repoForCreate(txForCreate());
    await expect(
      new RefundsService(fractional).create(
        {
          ...refundInput,
          lines: [{ orderLineId: testId(1), quantity: 1.5, stockAction: null }],
        },
        cashierActor,
      ),
    ).rejects.toMatchObject({ status: 400 });

    const itemTx = txForCreate({
      lockOrderLines: vi.fn(async () => [
        recipeLine({ type: "item", productName: "لبن" }),
      ]),
    });
    await expect(
      new RefundsService(repoForCreate(itemTx)).create(
        refundInput,
        cashierActor,
      ),
    ).rejects.toMatchObject({ status: 400 });

    const recipeWithAction = repoForCreate(txForCreate());
    await expect(
      new RefundsService(recipeWithAction).create(
        {
          ...refundInput,
          lines: [
            { orderLineId: testId(1), quantity: 2, stockAction: "return_to_stock" },
          ],
        },
        cashierActor,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("RefundsService admin refunds", () => {
  it("skips the shift lookup and flags the refund for an admin", async () => {
    const tx = txForCreate();
    const repo = repoForCreate(tx);

    await new RefundsService(repo).create(refundInput, adminActor);

    expect(tx.findOpenShiftForCashier).not.toHaveBeenCalled();
    expect(tx.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        cashierId: testId(11),
        shiftId: null,
        isAdminRefund: true,
      }),
    );
  });

  it("keeps the shift and clears the admin flag for a cashier", async () => {
    const tx = txForCreate();
    const repo = repoForCreate(tx);

    await new RefundsService(repo).create(refundInput, cashierActor);

    expect(tx.findOpenShiftForCashier).toHaveBeenCalledWith(testId(9));
    expect(tx.createRefund).toHaveBeenCalledWith(
      expect.objectContaining({
        cashierId: testId(9),
        shiftId: testId(3),
        isAdminRefund: false,
      }),
    );
  });
});

describe("RefundsService lookups", () => {
  it("404s missing refunds and orders, and delegates list", async () => {
    const repo = {
      find: vi.fn(async () => undefined),
      findOrder: vi.fn(async () => undefined),
      list: vi.fn(async () => [{ id: testId(1) }]),
    } as unknown as RefundsRepository;
    const service = new RefundsService(repo);

    await expect(service.get(testId(999))).rejects.toMatchObject({ status: 404 });
    await expect(service.quantities(testId(999))).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.list()).resolves.toEqual([{ id: testId(1) }]);
  });
});
