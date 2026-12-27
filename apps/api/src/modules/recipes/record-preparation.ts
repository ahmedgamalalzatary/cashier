import type { InventoryTransaction } from '../inventory/inventory.service.js';
import type { RecipesRepository } from './recipes.repository.js';
import {
  costAtScaleNineToCents,
  decimalToScaled,
  formatScaled,
  roundDivide,
} from './recipe-decimals.js';

type PreparationIngredient = {
  itemId: string;
  itemName: string;
  /** Quantity (scale 3) this preparation uses. */
  scaledQuantity: bigint;
};

/** What each ingredient contributes to `produced` units (scale 3). */
export function scaleIngredients<T extends { quantity: string }>(
  ingredients: T[],
  produced: bigint,
  baseYield: bigint,
) {
  return ingredients.map((ingredient) => ({
    ...ingredient,
    scaledQuantity: roundDivide(
      decimalToScaled(ingredient.quantity, 3) * produced,
      baseYield,
    ),
  }));
}

/**
 * Takes the ingredients out of cafe stock and puts the prepared item in, with
 * the preparation document that ties them together. Runs inside the caller's
 * transaction, which must already hold the recipe and item locks.
 */
export async function recordPreparation(
  repo: Pick<
    RecipesRepository,
    | 'createPreparation'
    | 'createPreparationAllocation'
    | 'completePreparation'
  >,
  inventory: InventoryTransaction,
  input: {
    recipeId: string;
    recipeName: string;
    outputItemId: string;
    outputItemName: string;
    produced: bigint;
    ingredients: PreparationIngredient[];
    preparedBy: string;
    notes: string | null;
    /** Made by a sale that had too little ready stock, not by the kitchen. */
    isAutomatic: boolean;
    occurredAt: Date;
  },
) {
  const { produced, occurredAt } = input;
  const ingredients = [...input.ingredients].sort((a, b) =>
    a.itemId.localeCompare(b.itemId),
  );
  const producedQuantity = formatScaled(produced, 3);
  const preparationId = await repo.createPreparation({
    recipeId: input.recipeId,
    recipeName: input.recipeName,
    outputItemId: input.outputItemId,
    outputItemName: input.outputItemName,
    producedQuantity,
    preparedBy: input.preparedBy,
    notes: input.notes,
    isAutomatic: input.isAutomatic,
    occurredAt,
  });

  let exactTotalCost = 0n;
  let hasShortage = false;
  const lastCosts = await inventory.lastKnownUnitCosts(
    ingredients.map((ingredient) => ingredient.itemId),
  );
  for (const ingredient of ingredients) {
    const consumed = await inventory.consume({
      itemId: ingredient.itemId,
      warehouse: 'cafe',
      quantity: Number(formatScaled(ingredient.scaledQuantity, 3)),
      movementType: 'preparation_out',
      referenceType: 'preparation',
      referenceId: preparationId,
      occurredAt,
      allowNegative: true,
      shortfallUnitCost: lastCosts.get(ingredient.itemId) ?? '0.000000',
    });
    for (const allocation of consumed.allocations) {
      exactTotalCost +=
        decimalToScaled(allocation.quantity, 3) *
        decimalToScaled(allocation.unitCost, 6);
      if (allocation.batchId === null) hasShortage = true;
      await repo.createPreparationAllocation({
        preparationId,
        ingredientItemId: ingredient.itemId,
        ingredientItemName: ingredient.itemName,
        quantity: allocation.quantity,
        unitCost: allocation.unitCost,
        sourceBatchId: allocation.batchId,
      });
    }
  }

  const unitCost = formatScaled(roundDivide(exactTotalCost, produced), 6);
  const received = await inventory.receive({
    itemId: input.outputItemId,
    warehouse: 'cafe',
    quantity: Number(producedQuantity),
    unitCost,
    movementType: 'preparation_in',
    referenceType: 'preparation',
    referenceId: preparationId,
    occurredAt,
  });
  await repo.completePreparation(preparationId, {
    totalCost: formatScaled(costAtScaleNineToCents(exactTotalCost), 2),
    unitCost,
    outputBatchId: received.batchId,
  });
  return { preparationId, hasShortage };
}
