import type { CharacterType, GData, GItem, ItemName } from 'alclient';

import type { ItemConfig, ItemsConfig, Price } from '@/types/items';

export type ItemValidatorGData = Pick<GData, 'craft' | 'dismantle' | 'items'>;

export interface ValidateItemsConfigResult {
  /** Cleaned copy of the config with soft game-data issues clamped or removed. */
  config: ItemsConfig;
  /** Config bugs or conflicts that should stop startup. */
  errors: string[];
  /** Soft game-data mismatches that were clamped or skipped safely. */
  warnings: string[];
}

// Adventure Land inventories have 42 slots (0 through 41)
const MAX_INVENTORY_SLOT = 41;

const ALL_CHARACTER_TYPES: readonly CharacterType[] = [
  'mage',
  'merchant',
  'paladin',
  'priest',
  'ranger',
  'rogue',
  'warrior',
];

function getPriceLevels(price: Price | Record<number, Price>): number[] {
  return typeof price === 'object' ? Object.keys(price).map(Number) : [0];
}

function validatePriceOverlaps(itemName: ItemName, itemConfig: ItemConfig, errors: string[]): void {
  if (!itemConfig.buy) return;

  const buyLevels = getPriceLevels(itemConfig.buy.buyPrice);

  if (itemConfig.sell) {
    const sellLevels = new Set(getPriceLevels(itemConfig.sell.sellPrice));
    for (const level of buyLevels) {
      if (sellLevels.has(level)) {
        errors.push(`${itemName}: cannot both buy and sell at level ${level}`);
      }
    }
  }

  if (!itemConfig.destroy) return;

  const destroyUpTo = itemConfig.destroy.destroyUpToLevel ?? 0;
  for (const level of buyLevels) {
    if (level <= destroyUpTo) {
      errors.push(`${itemName}: cannot both buy and destroy at level ${level}`);
    }
  }
}

function validateHoldField(
  itemName: ItemName,
  itemConfig: ItemConfig,
  gItem: GItem,
  errors: string[],
  warnings: string[],
): ItemConfig['hold'] {
  const hold = itemConfig.hold;
  if (!hold) return undefined;

  let nextHold = { ...hold };

  if (
    nextHold.position !== undefined &&
    (!Number.isInteger(nextHold.position) || nextHold.position < 0 || nextHold.position > MAX_INVENTORY_SLOT)
  ) {
    errors.push(`${itemName}: hold.position must be an integer between 0 and ${MAX_INVENTORY_SLOT}`);
  }

  if (nextHold.replenish !== undefined) {
    if (!Number.isInteger(nextHold.replenish) || nextHold.replenish <= 0) {
      errors.push(`${itemName}: hold.replenish must be a positive integer`);
    } else {
      const maxStack = gItem.s ?? 1;
      if (nextHold.replenish > maxStack) {
        warnings.push(`${itemName}: clamped hold.replenish from ${nextHold.replenish} to stack limit ${maxStack}`);
        nextHold = { ...nextHold, replenish: maxStack };
      }
    }
  }

  return nextHold;
}

function validateActionCompatibility(
  itemName: ItemName,
  itemConfig: ItemConfig,
  gItem: GItem,
  gData: ItemValidatorGData,
  errors: string[],
  warnings: string[],
): ItemConfig {
  const cleaned: ItemConfig = { ...itemConfig };
  const canLevelUp = Boolean(gItem.upgrade || gItem.compound);

  if (cleaned.craft && !gData.craft[itemName]) {
    errors.push(`${itemName}: craft is set, but there is no recipe in G.craft`);
  }

  if (cleaned.dismantle && !gData.dismantle[itemName]) {
    errors.push(`${itemName}: dismantle is set, but the item is not in G.dismantle`);
  }

  if (cleaned.exchange) {
    if (!gItem.e) {
      errors.push(`${itemName}: exchange is set, but the item cannot be exchanged`);
    } else if (cleaned.exchange.exchangeAtLevel !== undefined) {
      if (!Number.isInteger(cleaned.exchange.exchangeAtLevel) || cleaned.exchange.exchangeAtLevel < 0) {
        errors.push(`${itemName}: exchange.exchangeAtLevel must be a non-negative integer`);
      } else if (!canLevelUp) {
        warnings.push(`${itemName}: cleared exchange.exchangeAtLevel because the item cannot be upgraded`);
        cleaned.exchange = {};
      }
    }
  }

  if (cleaned.upgrade) {
    if (!canLevelUp) {
      errors.push(`${itemName}: upgrade is set, but the item cannot be upgraded or compounded`);
    }
    if (!Number.isInteger(cleaned.upgrade.upgradeUntilLevel) || cleaned.upgrade.upgradeUntilLevel <= 0) {
      errors.push(`${itemName}: upgrade.upgradeUntilLevel must be a positive integer`);
    }
  }

  return cleaned;
}

function validateNumericBounds(itemName: ItemName, itemConfig: ItemConfig, errors: string[]): void {
  if (itemConfig.keep !== undefined && (!Number.isInteger(itemConfig.keep) || itemConfig.keep < 0)) {
    errors.push(`${itemName}: keep must be a non-negative integer`);
  }

  if (
    itemConfig.destroy?.destroyUpToLevel !== undefined &&
    (!Number.isInteger(itemConfig.destroy.destroyUpToLevel) || itemConfig.destroy.destroyUpToLevel < 0)
  ) {
    errors.push(`${itemName}: destroy.destroyUpToLevel must be a non-negative integer`);
  }

  if (!itemConfig.mail) return;

  if (!Number.isInteger(itemConfig.mail.mailUntilLevel) || itemConfig.mail.mailUntilLevel < 0) {
    errors.push(`${itemName}: mail.mailUntilLevel must be a non-negative integer`);
  }
  if (itemConfig.mail.recipient.trim() === '') {
    errors.push(`${itemName}: mail.recipient cannot be empty`);
  }
}

function validateHoldPositions(config: ItemsConfig, errors: string[]): void {
  // Track which item claimed each inventory slot per character class
  const slotOwners = new Map<string, ItemName>();

  for (const [itemName, itemConfig] of Object.entries(config) as [ItemName, ItemConfig | undefined][]) {
    const position = itemConfig?.hold?.position;
    if (position === undefined) continue;
    if (!Number.isInteger(position) || position < 0 || position > MAX_INVENTORY_SLOT) continue;

    const classes =
      itemConfig?.hold?.characterTypes === 'all' ? ALL_CHARACTER_TYPES : (itemConfig?.hold?.characterTypes ?? []);

    for (const ctype of classes) {
      const slotKey = `${ctype}:${position}`;
      const existing = slotOwners.get(slotKey);
      if (existing && existing !== itemName) {
        errors.push(`${itemName}: hold.position ${position} for ${ctype} conflicts with ${existing}`);
      } else {
        slotOwners.set(slotKey, itemName);
      }
    }
  }
}

function validateCraftIngredients(
  config: ItemsConfig,
  craftRecipes: ItemValidatorGData['craft'],
  errors: string[],
): void {
  for (const [recipeName, itemConfig] of Object.entries(config) as [ItemName, ItemConfig | undefined][]) {
    if (!itemConfig?.craft) continue;

    const recipe = craftRecipes[recipeName];
    if (!recipe) continue;

    const perRecipeTotals = new Map<ItemName, number>();
    for (const [quantity, ingredientName] of recipe.items) {
      perRecipeTotals.set(ingredientName, (perRecipeTotals.get(ingredientName) ?? 0) + quantity);
    }

    for (const [ingredientName, requiredQuantity] of perRecipeTotals) {
      const ingredientConfig = config[ingredientName];
      if (!ingredientConfig) continue;

      const hasDestructiveRule = Boolean(
        ingredientConfig.sell || ingredientConfig.destroy || ingredientConfig.dismantle,
      );
      if (hasDestructiveRule && (ingredientConfig.keep ?? 0) < requiredQuantity) {
        errors.push(
          `${ingredientName}: destructive rule with keep ${ingredientConfig.keep ?? 0} conflicts with craft recipe ${recipeName} (needs ${requiredQuantity})`,
        );
      }
    }
  }
}

/**
 * Check an ItemsConfig against game data.
 * Hard conflicts are returned in errors; soft game-data changes are clamped or dropped with warnings.
 */
export function validateItemsConfig(config: ItemsConfig, gData: ItemValidatorGData): ValidateItemsConfigResult {
  const cleanedConfig: ItemsConfig = {};
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const [itemName, itemConfig] of Object.entries(config) as [ItemName, ItemConfig | undefined][]) {
    if (!itemConfig) continue;

    const gItem = gData.items[itemName];
    if (!gItem || gItem.ignore) {
      warnings.push(`${itemName}: skipped because it is missing or ignored in G.items`);
      continue;
    }

    validateNumericBounds(itemName, itemConfig, errors);
    validatePriceOverlaps(itemName, itemConfig, errors);

    const cleanedItem = validateActionCompatibility(itemName, itemConfig, gItem, gData, errors, warnings);
    const cleanedHold = validateHoldField(itemName, cleanedItem, gItem, errors, warnings);
    if (cleanedHold) {
      cleanedItem.hold = cleanedHold;
    }

    cleanedConfig[itemName] = cleanedItem;
  }

  validateHoldPositions(cleanedConfig, errors);
  validateCraftIngredients(cleanedConfig, gData.craft, errors);

  return { config: cleanedConfig, errors, warnings };
}
