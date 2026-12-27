import {
  branchCondition,
  branchValues,
  branchTable,
  branchTransaction,
} from "@cashier/db";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import type { Db } from "@cashier/db";
import {
  categories,
  items,
  orderLines,
  preparationAllocations,
  preparations,
  recipeIngredients,
  recipes,
  recipeSizes,
  stockBatches,
  users,
} from "@cashier/db";
import { InventoryRepository } from "../inventory/inventory.repository.js";
import { InventoryTransaction } from "../inventory/inventory.service.js";

const outputItem = alias(items, "recipe_output_item");
const preparer = alias(users, "preparation_preparer");

export class RecipesRepository {
  constructor(private db: Db) {}

  transaction<T>(
    fn: (
      repo: RecipesRepository,
      inventory: InventoryTransaction,
    ) => Promise<T>,
  ): Promise<T> {
    return branchTransaction(this.db, (tx) => {
      const transactionDb = tx as unknown as Db;
      return fn(
        new RecipesRepository(transactionDb),
        new InventoryTransaction(new InventoryRepository(transactionDb)),
      );
    });
  }

  listRecipeHeaders() {
    return this.db
      .select({
        id: recipes.id,
        name: recipes.name,
        type: recipes.type,
        categoryId: recipes.categoryId,
        categoryName: categories.name,
        outputItemId: recipes.outputItemId,
        outputItemName: outputItem.name,
        outputStockUnit: outputItem.stockUnit,
        isActive: recipes.isActive,
        createdAt: recipes.createdAt,
        updatedAt: recipes.updatedAt,
      })
      .from(recipes)
      .innerJoin(
        categories,
        branchCondition(categories, eq(recipes.categoryId, categories.id)),
      )
      .leftJoin(
        outputItem,
        branchCondition(outputItem, eq(recipes.outputItemId, outputItem.id)),
      )
      .where(branchCondition(recipes, eq(recipes.type, "prepared")))
      .orderBy(desc(recipes.createdAt), desc(recipes.id));
  }

  async findRecipeHeader(id: string) {
    const [row] = await this.db
      .select({
        id: recipes.id,
        name: recipes.name,
        type: recipes.type,
        categoryId: recipes.categoryId,
        categoryName: categories.name,
        outputItemId: recipes.outputItemId,
        outputItemName: outputItem.name,
        outputStockUnit: outputItem.stockUnit,
        isActive: recipes.isActive,
        createdAt: recipes.createdAt,
        updatedAt: recipes.updatedAt,
      })
      .from(recipes)
      .innerJoin(
        categories,
        branchCondition(categories, eq(recipes.categoryId, categories.id)),
      )
      .leftJoin(
        outputItem,
        branchCondition(outputItem, eq(recipes.outputItemId, outputItem.id)),
      )
      .where(branchCondition(recipes, eq(recipes.id, id)));
    return row;
  }

  async lockRecipe(id: string) {
    const [row] = await this.db
      .select()
      .from(recipes)
      .where(branchCondition(recipes, eq(recipes.id, id)))
      .for("update");
    return row;
  }

  /**
   * The recipes sold as these prepared items, with what one batch takes.
   * Locks the recipes before the caller locks the items, the same order as
   * editing and preparing a recipe.
   */
  async lockSellableRecipes(outputItemIds: string[]) {
    if (outputItemIds.length === 0) return [];
    const rows = await this.db
      .select({
        id: recipes.id,
        name: recipes.name,
        outputItemId: recipes.outputItemId,
      })
      .from(recipes)
      .where(
        branchCondition(
          recipes,
          and(
            eq(recipes.type, "prepared"),
            eq(recipes.isActive, true),
            inArray(
              recipes.outputItemId,
              [...new Set(outputItemIds)].sort((a, b) => a.localeCompare(b)),
            ),
          ),
        ),
      )
      .orderBy(asc(recipes.id))
      .for("update");
    if (rows.length === 0) return [];
    const recipeIds = rows.map((row) => row.id);
    // Locking reads: a plain one could still see the recipe as it was before
    // an edit this sale waited for.
    const sizes = await this.db
      .select({
        id: recipeSizes.id,
        recipeId: recipeSizes.recipeId,
        sellingPrice: recipeSizes.sellingPrice,
        baseYield: recipeSizes.outputQuantity,
      })
      .from(recipeSizes)
      .where(branchCondition(recipeSizes, inArray(recipeSizes.recipeId, recipeIds)))
      .for("update");
    const ingredients =
      sizes.length === 0
        ? []
        : await this.db
            .select({
              recipeSizeId: recipeIngredients.recipeSizeId,
              itemId: recipeIngredients.itemId,
              quantity: recipeIngredients.quantity,
            })
            .from(recipeIngredients)
            .where(
              branchCondition(
                recipeIngredients,
                inArray(
                  recipeIngredients.recipeSizeId,
                  sizes.map((size) => size.id),
                ),
              ),
            )
            .for("update");
    return rows.flatMap((row) => {
      const size = sizes.find((candidate) => candidate.recipeId === row.id);
      if (!row.outputItemId || !size?.baseYield || size.sellingPrice === null)
        return [];
      return [
        {
          id: row.id,
          name: row.name,
          outputItemId: row.outputItemId,
          sellingPrice: size.sellingPrice,
          baseYield: size.baseYield,
          ingredients: ingredients.filter(
            (ingredient) => ingredient.recipeSizeId === size.id,
          ),
        },
      ];
    });
  }

  async findCategory(id: string) {
    const childCount = sql<number>`(
      SELECT COUNT(*) FROM ${branchTable("categories")} child WHERE child.parent_id = ${categories.id}
    )`;
    const [row] = await this.db
      .select({
        id: categories.id,
        isActive: categories.isActive,
        childCount,
      })
      .from(categories)
      .where(branchCondition(categories, eq(categories.id, id)))
      .for("update");
    return row;
  }

  lockItems(ids: string[]) {
    const orderedIds = [...new Set(ids)].sort((a, b) => a.localeCompare(b));
    return this.db
      .select({
        id: items.id,
        name: items.name,
        type: items.type,
        stockUnit: items.stockUnit,
        isActive: items.isActive,
      })
      .from(items)
      .where(branchCondition(items, inArray(items.id, orderedIds)))
      .orderBy(asc(items.id))
      .for("update");
  }

  async findRecipeByOutputItem(outputItemId: string, exceptId?: string) {
    const [row] = await this.db
      .select({ id: recipes.id })
      .from(recipes)
      .where(
        branchCondition(
          recipes,
          exceptId === undefined
            ? eq(recipes.outputItemId, outputItemId)
            : sql`${recipes.outputItemId} = ${outputItemId} AND ${recipes.id} <> ${exceptId}`,
        ),
      );
    return row;
  }

  listPreparedEdges() {
    return this.db
      .select({
        recipeId: recipes.id,
        outputItemId: recipes.outputItemId,
        ingredientItemId: recipeIngredients.itemId,
      })
      .from(recipes)
      .innerJoin(
        recipeSizes,
        branchCondition(recipeSizes, eq(recipeSizes.recipeId, recipes.id)),
      )
      .innerJoin(
        recipeIngredients,
        branchCondition(
          recipeIngredients,
          eq(recipeIngredients.recipeSizeId, recipeSizes.id),
        ),
      )
      .where(branchCondition(recipes, eq(recipes.type, "prepared")));
  }

  async createRecipe(data: {
    name: string;
    type: "prepared";
    categoryId: string;
    outputItemId: string | null;
  }) {
    const [result] = await this.db
      .insert(recipes)
      .values(branchValues(data))
      .$returningId();
    return result.id;
  }

  async updateRecipe(
    id: string,
    data: {
      name: string;
      type: "prepared";
      categoryId: string;
      outputItemId: string | null;
    },
  ) {
    await this.db
      .update(recipes)
      .set(data)
      .where(branchCondition(recipes, eq(recipes.id, id)));
  }

  async createSize(data: {
    recipeId: string;
    name: string;
    sellingPrice: string | null;
    outputQuantity: string | null;
    sortOrder: number;
  }) {
    const [result] = await this.db
      .insert(recipeSizes)
      .values(branchValues(data))
      .$returningId();
    return result.id;
  }

  async createIngredient(data: {
    recipeSizeId: string;
    itemId: string;
    quantity: string;
  }) {
    await this.db.insert(recipeIngredients).values(branchValues(data));
  }

  async deleteRecipeChildren(recipeId: string) {
    const sizes = await this.db
      .select({ id: recipeSizes.id })
      .from(recipeSizes)
      .where(branchCondition(recipeSizes, eq(recipeSizes.recipeId, recipeId)));
    const sizeIds = sizes.map((size) => size.id);
    if (sizeIds.length > 0) {
      // FK SET NULL actions do not fire MySQL triggers. Clear these explicitly
      // inside the replacement transaction so the outbox captures the change.
      await this.db
        .update(orderLines)
        .set({ recipeSizeId: null })
        .where(
          branchCondition(
            orderLines,
            inArray(orderLines.recipeSizeId, sizeIds),
          ),
        );
      await this.db
        .delete(recipeIngredients)
        .where(
          branchCondition(
            recipeIngredients,
            inArray(recipeIngredients.recipeSizeId, sizeIds),
          ),
        );
    }
    await this.db
      .delete(recipeSizes)
      .where(branchCondition(recipeSizes, eq(recipeSizes.recipeId, recipeId)));
  }

  listSizes(recipeId: string) {
    return this.db
      .select()
      .from(recipeSizes)
      .where(branchCondition(recipeSizes, eq(recipeSizes.recipeId, recipeId)))
      .orderBy(recipeSizes.sortOrder, recipeSizes.id);
  }

  listIngredients(recipeId: string) {
    return this.db
      .select({
        id: recipeIngredients.id,
        recipeSizeId: recipeIngredients.recipeSizeId,
        itemId: recipeIngredients.itemId,
        itemCode: items.code,
        itemName: items.name,
        itemType: items.type,
        stockUnit: items.stockUnit,
        quantity: recipeIngredients.quantity,
        itemIsActive: items.isActive,
      })
      .from(recipeIngredients)
      .innerJoin(
        recipeSizes,
        branchCondition(
          recipeSizes,
          eq(recipeIngredients.recipeSizeId, recipeSizes.id),
        ),
      )
      .innerJoin(
        items,
        branchCondition(items, eq(recipeIngredients.itemId, items.id)),
      )
      .where(
        branchCondition(recipeIngredients, eq(recipeSizes.recipeId, recipeId)),
      )
      .orderBy(recipeSizes.sortOrder, recipeIngredients.id);
  }

  availableBatches(itemId: string, warehouse: "cafe" | "main") {
    return this.db
      .select({
        id: stockBatches.id,
        remainingQuantity: stockBatches.remainingQuantity,
        unitCost: stockBatches.unitCost,
      })
      .from(stockBatches)
      .where(
        branchCondition(
          stockBatches,
          sql`${stockBatches.itemId} = ${itemId} AND ${stockBatches.warehouse} = ${warehouse} AND ${stockBatches.remainingQuantity} > 0`,
        ),
      )
      .orderBy(stockBatches.receivedAt, stockBatches.id);
  }

  async setActive(id: string, isActive: boolean) {
    await this.db
      .update(recipes)
      .set({ isActive })
      .where(branchCondition(recipes, eq(recipes.id, id)));
  }

  async createPreparation(data: {
    recipeId: string;
    recipeName: string;
    outputItemId: string;
    outputItemName: string;
    producedQuantity: string;
    preparedBy: string;
    notes: string | null;
    isAutomatic: boolean;
    occurredAt: Date;
  }) {
    const [result] = await this.db
      .insert(preparations)
      .values(
        branchValues({
          ...data,
          totalCost: "0.00",
          unitCost: "0.000000",
          outputBatchId: null,
        }),
      )
      .$returningId();
    return result.id;
  }

  async completePreparation(
    id: string,
    data: { totalCost: string; unitCost: string; outputBatchId: string },
  ) {
    await this.db
      .update(preparations)
      .set(data)
      .where(branchCondition(preparations, eq(preparations.id, id)));
  }

  async createPreparationAllocation(data: {
    preparationId: string;
    ingredientItemId: string;
    ingredientItemName: string;
    quantity: string;
    unitCost: string;
    sourceBatchId: string | null;
  }) {
    await this.db.insert(preparationAllocations).values(branchValues(data));
  }

  listPreparations() {
    const isNegativeStock = sql<boolean>`EXISTS(
      SELECT 1 FROM ${branchTable("preparation_allocations")} pa
      WHERE pa.preparation_id = ${preparations.id} AND pa.source_batch_id IS NULL
    )`;
    return this.db
      .select({
        id: preparations.id,
        recipeId: preparations.recipeId,
        recipeName: preparations.recipeName,
        outputItemId: preparations.outputItemId,
        outputItemName: preparations.outputItemName,
        outputStockUnit: outputItem.stockUnit,
        producedQuantity: preparations.producedQuantity,
        totalCost: preparations.totalCost,
        unitCost: preparations.unitCost,
        outputBatchId: preparations.outputBatchId,
        preparedBy: preparations.preparedBy,
        preparedByName: preparer.name,
        notes: preparations.notes,
        occurredAt: preparations.occurredAt,
        createdAt: preparations.createdAt,
        isNegativeStock,
      })
      .from(preparations)
      .innerJoin(preparer, eq(preparations.preparedBy, preparer.id))
      .innerJoin(
        outputItem,
        branchCondition(
          outputItem,
          eq(preparations.outputItemId, outputItem.id),
        ),
      )
      // Sales make what is not ready on their own; the log is the kitchen's.
      .where(branchCondition(preparations, eq(preparations.isAutomatic, false)))
      .orderBy(desc(preparations.occurredAt), desc(preparations.id));
  }

  async findPreparation(id: string) {
    const isNegativeStock = sql<boolean>`EXISTS(
      SELECT 1 FROM ${branchTable("preparation_allocations")} pa
      WHERE pa.preparation_id = ${preparations.id} AND pa.source_batch_id IS NULL
    )`;
    const [row] = await this.db
      .select({
        id: preparations.id,
        recipeId: preparations.recipeId,
        recipeName: preparations.recipeName,
        outputItemId: preparations.outputItemId,
        outputItemName: preparations.outputItemName,
        outputStockUnit: outputItem.stockUnit,
        producedQuantity: preparations.producedQuantity,
        totalCost: preparations.totalCost,
        unitCost: preparations.unitCost,
        outputBatchId: preparations.outputBatchId,
        preparedBy: preparations.preparedBy,
        preparedByName: preparer.name,
        notes: preparations.notes,
        occurredAt: preparations.occurredAt,
        createdAt: preparations.createdAt,
        isNegativeStock,
      })
      .from(preparations)
      .innerJoin(preparer, eq(preparations.preparedBy, preparer.id))
      .innerJoin(
        outputItem,
        branchCondition(
          outputItem,
          eq(preparations.outputItemId, outputItem.id),
        ),
      )
      .where(branchCondition(preparations, eq(preparations.id, id)));
    return row;
  }

  listPreparationAllocations(preparationId: string) {
    return this.db
      .select({
        id: preparationAllocations.id,
        ingredientItemId: preparationAllocations.ingredientItemId,
        // name is snapshotted (items can be renamed); the code never changes
        ingredientItemCode: items.code,
        ingredientItemName: preparationAllocations.ingredientItemName,
        stockUnit: items.stockUnit,
        quantity: preparationAllocations.quantity,
        unitCost: preparationAllocations.unitCost,
        lineCost: sql<string>`CAST(ROUND(${preparationAllocations.quantity} * ${preparationAllocations.unitCost}, 2) AS DECIMAL(30,2))`,
        sourceBatchId: preparationAllocations.sourceBatchId,
      })
      .from(preparationAllocations)
      .innerJoin(
        items,
        branchCondition(
          items,
          eq(preparationAllocations.ingredientItemId, items.id),
        ),
      )
      .where(
        branchCondition(
          preparationAllocations,
          eq(preparationAllocations.preparationId, preparationId),
        ),
      )
      .orderBy(preparationAllocations.id);
  }
}
