import {
  branchCondition,
  branchValues,
  branchTable,
  branchTransaction,
} from "@cashier/db";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "@cashier/db";
import {
  categories,
  items,
  recipeIngredients,
  recipes,
  recipeSizes,
  stockMovements,
} from "@cashier/db";
import type { ItemInput, ItemUpdateInput } from "./items.schemas.js";

const itemColumns = () => ({
  id: items.id,
  code: items.code,
  name: items.name,
  categoryId: items.categoryId,
  categoryName: categories.name,
  type: items.type,
  sellingPrice: items.sellingPrice,
  stockUnit: items.stockUnit,
  purchaseUnit: items.purchaseUnit,
  purchaseToStockFactor: items.purchaseToStockFactor,
  mainMinimumLevel: items.mainMinimumLevel,
  cafeMinimumLevel: items.cafeMinimumLevel,
  hasStockHistory: sql<number>`EXISTS (
    SELECT 1 FROM ${branchTable("stock_movements")} stock_history
    WHERE stock_history.item_id = \`items\`.\`id\`
  )`,
  isActive: items.isActive,
  createdAt: items.createdAt,
});

function toDatabaseValues(data: ItemUpdateInput) {
  const {
    sellingPrice,
    purchaseToStockFactor,
    mainMinimumLevel,
    cafeMinimumLevel,
    ...rest
  } = data;
  return {
    ...rest,
    ...(sellingPrice !== undefined
      ? { sellingPrice: sellingPrice === null ? null : sellingPrice.toFixed(2) }
      : {}),
    ...(purchaseToStockFactor !== undefined
      ? {
          purchaseToStockFactor:
            purchaseToStockFactor === null
              ? null
              : purchaseToStockFactor.toFixed(6),
        }
      : {}),
    ...(mainMinimumLevel !== undefined
      ? { mainMinimumLevel: mainMinimumLevel.toFixed(3) }
      : {}),
    ...(cafeMinimumLevel !== undefined
      ? { cafeMinimumLevel: cafeMinimumLevel.toFixed(3) }
      : {}),
  };
}

export class ItemsRepository {
  constructor(private db: Db) {}

  transaction<T>(fn: (repo: ItemsRepository) => Promise<T>): Promise<T> {
    return branchTransaction(this.db, (tx) =>
      fn(new ItemsRepository(tx as unknown as Db)),
    );
  }

  async list() {
    const rows = await this.db
      .select(itemColumns())
      .from(items)
      .innerJoin(
        categories,
        branchCondition(categories, eq(items.categoryId, categories.id)),
      )
      .where(branchCondition(items))
      .orderBy(items.name);
    return rows.map((row) => ({
      ...row,
      hasStockHistory: Boolean(row.hasStockHistory),
    }));
  }

  async findById(id: string) {
    const [row] = await this.db
      .select()
      .from(items)
      .where(branchCondition(items, eq(items.id, id)));
    return row;
  }

  async findByIdForUpdate(id: string) {
    const [row] = await this.db
      .select()
      .from(items)
      .where(branchCondition(items, eq(items.id, id)))
      .for("update");
    return row;
  }

  lockCategories(ids: string[]) {
    return this.db
      .select()
      .from(categories)
      .where(
        branchCondition(
          categories,
          inArray(
            categories.id,
            [...new Set(ids)].sort((a, b) => (a).localeCompare(b)),
          ),
        ),
      )
      .orderBy(categories.id)
      .for("update");
  }

  async categoryHasChildren(categoryId: string) {
    const [row] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(branchCondition(categories, eq(categories.parentId, categoryId)))
      .limit(1);
    return Boolean(row);
  }

  async hasStockHistory(itemId: string) {
    const [row] = await this.db
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(branchCondition(stockMovements, eq(stockMovements.itemId, itemId)))
      .limit(1);
    return Boolean(row);
  }

  async hasActiveRecipeReferences(itemId: string) {
    const [row] = await this.db
      .select({ id: recipes.id })
      .from(recipes)
      .leftJoin(
        recipeSizes,
        branchCondition(recipeSizes, eq(recipeSizes.recipeId, recipes.id)),
      )
      .leftJoin(
        recipeIngredients,
        branchCondition(
          recipeIngredients,
          eq(recipeIngredients.recipeSizeId, recipeSizes.id),
        ),
      )
      .where(
        branchCondition(
          recipes,
          and(
            eq(recipes.isActive, true),
            or(
              eq(recipes.outputItemId, itemId),
              eq(recipeIngredients.itemId, itemId),
            ),
          ),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  // any preparation recipe, active or not: a stopped recipe can be turned back on
  async isRecipeOutput(itemId: string) {
    const [row] = await this.db
      .select({ id: recipes.id })
      .from(recipes)
      .where(branchCondition(recipes, eq(recipes.outputItemId, itemId)))
      .limit(1);
    return Boolean(row);
  }

  async nextItemCode() {
    // a locking read: under REPEATABLE READ a plain SELECT would return the
    // transaction's snapshot, so two concurrent creates would pick the same code
    const [row] = await this.db
      .select({ maximum: sql<number | null>`MAX(${items.code})` })
      .from(items)
      .where(branchCondition(items))
      .for("update");
    return (row?.maximum ?? 0) + 1;
  }

  async create(data: ItemInput, code: number) {
    const [result] = await this.db.insert(items).values(
      branchValues({
        code,
        name: data.name,
        categoryId: data.categoryId,
        type: data.type,
        sellingPrice:
          data.sellingPrice === null || data.sellingPrice === undefined
            ? null
            : data.sellingPrice.toFixed(2),
        stockUnit: data.stockUnit,
        purchaseUnit: data.purchaseUnit,
        purchaseToStockFactor:
          data.purchaseToStockFactor === null ||
          data.purchaseToStockFactor === undefined
            ? null
            : data.purchaseToStockFactor.toFixed(6),
        mainMinimumLevel: data.mainMinimumLevel.toFixed(3),
        cafeMinimumLevel: data.cafeMinimumLevel.toFixed(3),
      }),
    ).$returningId();
    return result.id;
  }

  async update(id: string, data: ItemUpdateInput) {
    const [result] = await this.db
      .update(items)
      .set(toDatabaseValues(data))
      .where(branchCondition(items, eq(items.id, id)));
    return result.affectedRows > 0;
  }

  async deactivate(id: string) {
    const [result] = await this.db
      .update(items)
      .set({ isActive: false })
      .where(
        branchCondition(items, and(eq(items.id, id), eq(items.isActive, true))),
      );
    return result.affectedRows > 0;
  }
}
