import { repositoryIt as it } from "@cashier/db/test-support/ids";
import { testId } from "@cashier/shared/test-support";
import { drizzle } from "drizzle-orm/mysql-proxy";
import { describe, expect } from "vitest";
import type { Db } from "@cashier/db";
import * as schema from "@cashier/db";
import { InventoryRepository } from "../../src/modules/inventory/inventory.repository.js";
import { withBranch } from "@cashier/db";

describe("InventoryRepository deficit locking", () => {
  it("takes a write lock when allocating deficits", () => {
    const db = drizzle(async () => ({ rows: [] }), {
      schema,
      mode: "default",
    }) as unknown as Db;
    const query = withBranch(testId(23), () =>
      new InventoryRepository(db).outstandingDeficits(testId(7), "main"),
    );
    const generated = query.toSQL().sql.toLowerCase();

    expect(generated).toMatch(/for update\s*$/);
  });
});
