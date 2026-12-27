import { HttpError } from '@cashier/server-core';
import {
  costAtScaleNineToCents,
  decimalToScaled,
  formatScaled,
  numberToScaled,
  roundDivide,
} from './recipe-decimals.js';
import { recordPreparation, scaleIngredients } from './record-preparation.js';
import type { RecipesRepository } from './recipes.repository.js';
import type {
  PreparationInput,
  RecipeInput,
} from './recipes.schemas.js';

/** FIFO cost (scale 9) of up to `required` (scale 3) from the given batches. */
function costFifo(
  batches: Array<{ remainingQuantity: string; unitCost: string }>,
  required: bigint,
) {
  let remaining = required;
  let cost = 0n;
  for (const batch of batches) {
    if (remaining === 0n) break;
    const batchQuantity = decimalToScaled(batch.remainingQuantity, 3);
    const used = batchQuantity < remaining ? batchQuantity : remaining;
    cost += used * decimalToScaled(batch.unitCost, 6);
    remaining -= used;
  }
  return { cost, used: required - remaining, remaining };
}

type StoredIngredient =Awaited<
  ReturnType<RecipesRepository['listIngredients']>
>[number];

export class RecipesService {
  constructor(private repo: RecipesRepository) {}

  create(data: RecipeInput) {
    return this.repo.transaction(async (repo) => {
      await this.validateDefinition(repo, data);
      const recipeId = await repo.createRecipe({
        name: data.name,
        type: 'prepared',
        categoryId: data.categoryId,
        outputItemId: data.outputItemId,
      });
      await this.writeChildren(repo, recipeId, data);
      return recipeId;
    });
  }

  update(id: string, data: RecipeInput) {
    return this.repo.transaction(async (repo) => {
      const existing = await repo.lockRecipe(id);
      if (existing?.type === 'product')
        throw new HttpError(404, 'الوصفة غير موجودة');
      if (!existing) throw new HttpError(404, 'الوصفة غير موجودة');
      await this.validateDefinition(repo, data, id);
      await repo.deleteRecipeChildren(id);
      await repo.updateRecipe(id, {
        name: data.name,
        type: 'prepared',
        categoryId: data.categoryId,
        outputItemId: data.outputItemId,
      });
      await this.writeChildren(repo, id, data);
    });
  }

  async list() {
    const headers = await this.repo.listRecipeHeaders();
    return Promise.all(headers.map((header) => this.decorate(header)));
  }

  async get(id: string) {
    const header = await this.repo.findRecipeHeader(id);
    if (header?.type === 'product')
      throw new HttpError(404, 'الوصفة غير موجودة');
    if (!header) throw new HttpError(404, 'الوصفة غير موجودة');
    return this.decorate(header);
  }

  deactivate(id: string) {
    return this.repo.transaction(async (repo) => {
      const recipe = await repo.lockRecipe(id);
      if (recipe?.type === 'product')
        throw new HttpError(404, 'الوصفة غير موجودة');
      if (!recipe) throw new HttpError(404, 'الوصفة غير موجودة');
      await repo.setActive(id, false);
    });
  }

  reactivate(id: string) {
    return this.repo.transaction(async (repo) => {
      const recipe = await repo.lockRecipe(id);
      if (recipe?.type === 'product')
        throw new HttpError(404, 'الوصفة غير موجودة');
      if (!recipe) throw new HttpError(404, 'الوصفة غير موجودة');
      const data = await this.storedDefinition(repo, id, recipe);
      await this.validateDefinition(repo, data, id);
      await repo.setActive(id, true);
    });
  }

  prepare(id: string, data: PreparationInput, preparedBy: string) {
    return this.repo.transaction(async (repo, inventory) => {
      const recipe = await repo.lockRecipe(id);
      if (recipe?.type === 'product')
        throw new HttpError(404, 'الوصفة غير موجودة');
      if (!recipe) throw new HttpError(404, 'الوصفة غير موجودة');
      if (!recipe.isActive) throw new HttpError(409, 'الوصفة موقوفة');
      if (recipe.type !== 'prepared' || recipe.outputItemId === null) {
        throw new HttpError(409, 'هذه الوصفة لا تنتج صنفاً مُحضّراً');
      }

      const header = await repo.findRecipeHeader(id);
      if (!header?.outputItemName) {
        throw new HttpError(409, 'صنف ناتج الوصفة غير صالح');
      }
      const sizes = await repo.listSizes(id);
      const ingredients = await repo.listIngredients(id);
      const base = sizes[0];
      if (!base?.outputQuantity || sizes.length !== 1) {
        throw new HttpError(409, 'كمية الناتج الأساسية للوصفة غير صالحة');
      }

      const involvedIds = [
        recipe.outputItemId,
        ...ingredients.map((ingredient) => ingredient.itemId),
      ];
      const lockedItems = await repo.lockItems(involvedIds);
      const lockedById = new Map(lockedItems.map((item) => [item.id, item]));
      for (const itemId of involvedIds) {
        const item = lockedById.get(itemId);
        if (!item) throw new HttpError(404, 'أحد أصناف الوصفة غير موجود');
        if (!item.isActive)
          throw new HttpError(409, `الصنف "${item.name}" موقوف`);
      }

      const produced = numberToScaled(data.quantity, 3);
      const baseYield = decimalToScaled(base.outputQuantity, 3);
      const scaledIngredients = scaleIngredients(
        ingredients,
        produced,
        baseYield,
      );
      if (scaledIngredients.some((ingredient) => ingredient.scaledQuantity < 1n)) {
        throw new HttpError(
          400,
          'الكمية الناتجة صغيرة جداً لحساب مكونات قابلة للتسجيل',
        );
      }

      const { preparationId } = await recordPreparation(repo, inventory, {
        recipeId: id,
        recipeName: recipe.name,
        outputItemId: recipe.outputItemId,
        outputItemName: header.outputItemName,
        produced,
        ingredients: scaledIngredients,
        preparedBy,
        notes: data.notes ?? null,
        isAutomatic: false,
        occurredAt: new Date(),
      });
      return preparationId;
    });
  }

  async listPreparations() {
    const rows = await this.repo.listPreparations();
    return rows.map((row) => ({
      ...row,
      isNegativeStock: Boolean(row.isNegativeStock),
    }));
  }

  async getPreparation(id: string) {
    const row = await this.repo.findPreparation(id);
    if (!row) throw new HttpError(404, 'عملية التحضير غير موجودة');
    return {
      ...row,
      isNegativeStock: Boolean(row.isNegativeStock),
      allocations: await this.repo.listPreparationAllocations(id),
    };
  }

  private async decorate(
    header: Awaited<ReturnType<RecipesRepository['findRecipeHeader']>> & {},
  ) {
    const sizes = await this.repo.listSizes(header.id);
    const ingredients = await this.repo.listIngredients(header.id);
    const base = sizes[0];
    const preview = await this.costIngredients(ingredients);
    const outputQuantity = base?.outputQuantity ?? '0.000';
    const outputScaled = decimalToScaled(outputQuantity, 3);
    const estimatedUnitCost =
      preview.exactCost === null || outputScaled === 0n
        ? null
        : formatScaled(roundDivide(preview.exactCost, outputScaled), 6);
    return {
      ...header,
      baseYield: outputQuantity,
      sellingPrice: base?.sellingPrice ?? null,
      currentCost:
        preview.costCents === null
          ? null
          : formatScaled(preview.costCents, 2),
      estimatedUnitCost,
      hasSufficientStock: preview.hasSufficientStock,
      ingredients: preview.ingredients,
    };
  }

  /**
   * Costs each ingredient FIFO from cafe stock, and any cafe shortfall from
   * main stock. Preparing still needs the whole quantity in the cafe, so
   * `hasSufficientStock` only looks at cafe stock.
   */
  private async costIngredients(ingredients: StoredIngredient[]) {
    let exactCost = 0n;
    let costable = true;
    let hasSufficientStock = true;
    const decorated = [];
    for (const ingredient of ingredients) {
      const required = decimalToScaled(ingredient.quantity, 3);
      const cafeBatches = await this.repo.availableBatches(
        ingredient.itemId,
        'cafe',
      );
      const available = cafeBatches.reduce(
        (total, batch) =>
          total + decimalToScaled(batch.remainingQuantity, 3),
        0n,
      );
      const cafe = costFifo(cafeBatches, required);
      const main =
        cafe.remaining === 0n
          ? { cost: 0n, used: 0n, remaining: 0n }
          : costFifo(
              await this.repo.availableBatches(ingredient.itemId, 'main'),
              cafe.remaining,
            );
      const sufficient = cafe.remaining === 0n;
      hasSufficientStock &&= sufficient;
      const ingredientExactCost =
        main.remaining === 0n ? cafe.cost + main.cost : null;
      if (ingredientExactCost === null) costable = false;
      else exactCost += ingredientExactCost;
      decorated.push({
        id: ingredient.id,
        itemId: ingredient.itemId,
        itemCode: ingredient.itemCode,
        itemName: ingredient.itemName,
        itemType: ingredient.itemType,
        stockUnit: ingredient.stockUnit,
        requiredQuantity: ingredient.quantity,
        availableQuantity: formatScaled(available, 3),
        currentCost:
          ingredientExactCost === null
            ? null
            : formatScaled(costAtScaleNineToCents(ingredientExactCost), 2),
        costSource:
          ingredientExactCost === null
            ? null
            : main.used === 0n
              ? ('cafe' as const)
              : cafe.used === 0n
                ? ('main' as const)
                : ('mixed' as const),
        hasSufficientStock: sufficient,
        itemIsActive: ingredient.itemIsActive,
      });
    }
    return {
      costCents: costable ? costAtScaleNineToCents(exactCost) : null,
      exactCost: costable ? exactCost : null,
      hasSufficientStock,
      ingredients: decorated,
    };
  }

  private async validateDefinition(
    repo: RecipesRepository,
    data: RecipeInput,
    recipeId?: string,
  ) {
    const category = await repo.findCategory(data.categoryId);
    if (!category) throw new HttpError(404, 'التصنيف غير موجود');
    if (!category.isActive) throw new HttpError(409, 'التصنيف موقوف');
    if (Number(category.childCount) > 0) {
      throw new HttpError(409, 'يجب اختيار تصنيف فرعي لا يحتوي على تصنيفات أخرى');
    }

    const involvedIds = data.ingredients.map((row) => row.itemId);
    involvedIds.push(data.outputItemId);
    const lockedItems = await repo.lockItems(involvedIds);
    const itemsById = new Map(lockedItems.map((item) => [item.id, item]));
    for (const id of involvedIds) {
      const item = itemsById.get(id);
      if (!item) throw new HttpError(404, 'أحد أصناف الوصفة غير موجود');
      if (!item.isActive)
        throw new HttpError(409, `الصنف "${item.name}" موقوف`);
    }

    if (data.sellingPrice != null) {
      // A sale can make a single unit on the spot, so each ingredient has to
      // be recordable for one.
      const tooSmall = scaleIngredients(
        data.ingredients.map((row) => ({
          itemId: row.itemId,
          quantity: row.quantity.toFixed(3),
        })),
        1_000n,
        numberToScaled(data.baseYield, 3),
      ).find((row) => row.scaledQuantity < 1n);
      if (tooSmall) {
        throw new HttpError(
          400,
          `كمية "${itemsById.get(tooSmall.itemId)!.name}" في الوحدة المباعة الواحدة أصغر من أن تُسجل؛ استخدم وحدة مخزون أصغر للمكوّن`,
        );
      }
    }

    if (data.type === 'prepared') {
      const output = itemsById.get(data.outputItemId)!;
      if (output.type !== 'prepared') {
        throw new HttpError(409, 'ناتج الوصفة يجب أن يكون صنفاً مُحضّراً');
      }
      const owner = await repo.findRecipeByOutputItem(
        data.outputItemId,
        recipeId,
      );
      if (owner) throw new HttpError(409, 'الصنف المُحضّر مرتبط بوصفة أخرى');
      await this.assertNoPreparedCycle(repo, data, recipeId);
    }
  }

  private async assertNoPreparedCycle(
    repo: RecipesRepository,
    data: RecipeInput,
    recipeId?: string,
  ) {
    const edges = await repo.listPreparedEdges();
    const graph = new Map<string, string[]>();
    for (const edge of edges) {
      if (
        edge.recipeId === recipeId ||
        edge.outputItemId === null
      )
        continue;
      const targets = graph.get(edge.outputItemId) ?? [];
      targets.push(edge.ingredientItemId);
      graph.set(edge.outputItemId, targets);
    }
    graph.set(
      data.outputItemId,
      data.ingredients.map((ingredient) => ingredient.itemId),
    );

    const visited = new Set<string>();
    const stack = [data.outputItemId];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const target of graph.get(current) ?? []) {
        if (target === data.outputItemId) {
          throw new HttpError(409, 'الوصفة المُحضّرة تُنشئ اعتماداً دائرياً');
        }
        stack.push(target);
      }
    }
  }

  private async writeChildren(
    repo: RecipesRepository,
    recipeId: string,
    data: RecipeInput,
  ) {
    const sizeId = await repo.createSize({
      recipeId,
      name: 'الوصفة الأساسية',
      sellingPrice:
        data.sellingPrice == null ? null : data.sellingPrice.toFixed(2),
      outputQuantity: formatScaled(numberToScaled(data.baseYield, 3), 3),
      sortOrder: 0,
    });
    for (const ingredient of data.ingredients) {
      await repo.createIngredient({
        recipeSizeId: sizeId,
        itemId: ingredient.itemId,
        quantity: formatScaled(numberToScaled(ingredient.quantity, 3), 3),
      });
    }
  }

  private async storedDefinition(
    repo: RecipesRepository,
    recipeId: string,
    recipe: Awaited<ReturnType<RecipesRepository['lockRecipe']>> & {},
  ): Promise<RecipeInput> {
    const sizes = await repo.listSizes(recipeId);
    const ingredients = await repo.listIngredients(recipeId);
    if (recipe.outputItemId === null || !sizes[0]?.outputQuantity) {
      throw new HttpError(409, 'بيانات الوصفة المُحضّرة غير مكتملة');
    }
    return {
      type: 'prepared',
      name: recipe.name,
      categoryId: recipe.categoryId,
      outputItemId: recipe.outputItemId,
      baseYield: Number(sizes[0].outputQuantity),
      sellingPrice:
        sizes[0].sellingPrice === null ? null : Number(sizes[0].sellingPrice),
      ingredients: ingredients.map((ingredient) => ({
        itemId: ingredient.itemId,
        quantity: Number(ingredient.quantity),
      })),
    };
  }
}
