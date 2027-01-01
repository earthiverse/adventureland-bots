import type { CharacterType, GData, GItem, ItemName, ItemType } from 'alclient';

import { botsConfig, type DefaultKeepMultipliers } from '@/config/bots';
import type { ItemConfig, ItemsConfig } from '@/types/items';

export type ItemBuilderGData = Pick<GData, 'classes' | 'craft' | 'items'>;

export type ItemConfigOverride = {
  [K in keyof ItemConfig]?: ItemConfig[K] | undefined;
};

export type ItemsConfigOverrides = Partial<Record<ItemName, ItemConfigOverride>>;

export interface BuildItemsConfigOptions {
  keepMultipliers?: DefaultKeepMultipliers;
}

const ARMOR_AND_ACCESSORY_TYPES = new Set<ItemType>([
  'amulet',
  'belt',
  'cape',
  'chest',
  'earring',
  'gloves',
  'helmet',
  'orb',
  'pants',
  'ring',
  'shoes',
]);

const HAND_GEAR_TYPES = new Set<ItemType>(['misc_offhand', 'quiver', 'shield', 'source', 'tool', 'weapon']);

const DUAL_ACCESSORY_TYPES = new Set<ItemType>(['earring', 'ring']);

const AUTO_BUY_TYPES = new Set<ItemType>(['bank_key', 'dungeon_key', 'token']);

const SKIPPED_ITEM_TYPES = new Set<ItemType>(['placeholder', 'test']);

const AUTO_BUY_MIN_TIER = 4;
const COMPOUND_KEEP_BONUS = 2;

interface HandSlotLookup {
  equippableByHandKey: Map<string, Set<CharacterType>>;
  dualWieldByHandKey: Map<string, Set<CharacterType>>;
}

/**
 * Index which classes can equip or dual-wield each weapon and offhand type from G.classes.
 */
function buildHandSlotLookup(classes: ItemBuilderGData['classes']): HandSlotLookup {
  const equippableByHandKey = new Map<string, Set<CharacterType>>();
  const dualWieldByHandKey = new Map<string, Set<CharacterType>>();

  for (const [ctype, classData] of Object.entries(classes) as [
    CharacterType,
    ItemBuilderGData['classes'][CharacterType],
  ][]) {
    const mainhandKeys = new Set(Object.keys(classData.mainhand ?? {}));
    const offhandKeys = new Set(Object.keys(classData.offhand ?? {}));
    const doublehandKeys = new Set(Object.keys(classData.doublehand ?? {}));

    const allHandKeys = new Set([...mainhandKeys, ...offhandKeys, ...doublehandKeys]);
    for (const handKey of allHandKeys) {
      let allowed = equippableByHandKey.get(handKey);
      if (!allowed) {
        allowed = new Set<CharacterType>();
        equippableByHandKey.set(handKey, allowed);
      }
      allowed.add(ctype);

      if (mainhandKeys.has(handKey) && offhandKeys.has(handKey)) {
        let dualWielders = dualWieldByHandKey.get(handKey);
        if (!dualWielders) {
          dualWielders = new Set<CharacterType>();
          dualWieldByHandKey.set(handKey, dualWielders);
        }
        dualWielders.add(ctype);
      }
    }
  }

  return { dualWieldByHandKey, equippableByHandKey };
}

function getEquippableClasses(
  gItem: GItem,
  allClasses: readonly CharacterType[],
  equippableByHandKey: ReadonlyMap<string, ReadonlySet<CharacterType>>,
): CharacterType[] {
  if (ARMOR_AND_ACCESSORY_TYPES.has(gItem.type)) {
    return gItem.class && gItem.class.length > 0 ? [...gItem.class] : [...allClasses];
  }

  if (!HAND_GEAR_TYPES.has(gItem.type)) return [];

  // Weapons and tools use wtype; shields, sources, quivers, and misc_offhand use type
  const handKey = gItem.wtype ?? gItem.type;
  const slotClasses = equippableByHandKey.get(handKey);
  if (!slotClasses) return [];

  return gItem.class && gItem.class.length > 0
    ? gItem.class.filter((ctype) => slotClasses.has(ctype))
    : [...slotClasses];
}

function isDualSlotGear(
  gItem: GItem,
  equippableClasses: readonly CharacterType[],
  dualWieldByHandKey: ReadonlyMap<string, ReadonlySet<CharacterType>>,
): boolean {
  if (DUAL_ACCESSORY_TYPES.has(gItem.type)) return true;
  if (!HAND_GEAR_TYPES.has(gItem.type)) return false;

  const handKey = gItem.wtype ?? gItem.type;
  const dualWielders = dualWieldByHandKey.get(handKey);
  return dualWielders !== undefined && equippableClasses.some((ctype) => dualWielders.has(ctype));
}

function getDefaultKeepCount(
  gItem: GItem,
  allClasses: readonly CharacterType[],
  handSlots: HandSlotLookup,
  keepMultipliers: DefaultKeepMultipliers,
): number | undefined {
  const equippableClasses = getEquippableClasses(gItem, allClasses, handSlots.equippableByHandKey);
  if (equippableClasses.length === 0) return undefined;

  let keep: number;
  if (equippableClasses.length === 1 && equippableClasses[0] === 'merchant') {
    keep = keepMultipliers.merchant;
  } else if (equippableClasses.length === 1) {
    keep = keepMultipliers.singleCombatClass;
  } else {
    keep = keepMultipliers.multiClass;
  }

  if (isDualSlotGear(gItem, equippableClasses, handSlots.dualWieldByHandKey)) {
    keep *= 2;
  }

  if (gItem.compound) {
    keep += COMPOUND_KEEP_BONUS;
  }

  return keep;
}

function shouldAutoBuyAtPonty(gItem: GItem): boolean {
  return AUTO_BUY_TYPES.has(gItem.type) || (gItem.tier ?? 0) >= AUTO_BUY_MIN_TIER;
}

function mergeItemConfig(base: ItemConfig | undefined, override: ItemConfigOverride): ItemConfig {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) {
      delete merged[key];
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function collectCraftIngredientQuantities(
  config: ItemsConfig,
  craftRecipes: ItemBuilderGData['craft'],
): Map<ItemName, number> {
  const requiredByIngredient = new Map<ItemName, number>();

  for (const [recipeName, itemConfig] of Object.entries(config) as [ItemName, ItemConfig | undefined][]) {
    if (!itemConfig?.craft) continue;

    const recipe = craftRecipes[recipeName];
    if (!recipe) continue;

    // Sum quantities within one recipe first in case an ingredient is listed twice
    const perRecipeTotals = new Map<ItemName, number>();
    for (const [quantity, ingredientName] of recipe.items) {
      perRecipeTotals.set(ingredientName, (perRecipeTotals.get(ingredientName) ?? 0) + quantity);
    }

    for (const [ingredientName, quantity] of perRecipeTotals) {
      const current = requiredByIngredient.get(ingredientName) ?? 0;
      if (quantity > current) {
        requiredByIngredient.set(ingredientName, quantity);
      }
    }
  }

  return requiredByIngredient;
}

/**
 * Build an ItemsConfig from game data defaults and merge manual overrides on top.
 * Keeps exchange manual so valuable exchangeable items are never turned in by mistake.
 */
export function buildItemsConfig(
  gData: ItemBuilderGData,
  overrides: ItemsConfigOverrides = {},
  options: BuildItemsConfigOptions = {},
): ItemsConfig {
  const keepMultipliers = options.keepMultipliers ?? botsConfig.items.defaultKeepMultipliers;
  const allClasses = Object.keys(gData.classes) as CharacterType[];
  const handSlots = buildHandSlotLookup(gData.classes);
  const result: ItemsConfig = {};

  // Generate safe defaults for every active item in G.items
  for (const [itemName, gItem] of Object.entries(gData.items) as [ItemName, GItem][]) {
    if (gItem.ignore || SKIPPED_ITEM_TYPES.has(gItem.type)) continue;

    const generated: ItemConfig = {};
    const defaultKeep = getDefaultKeepCount(gItem, allClasses, handSlots, keepMultipliers);
    if (defaultKeep !== undefined) {
      generated.keep = defaultKeep;
    }
    if (shouldAutoBuyAtPonty(gItem)) {
      generated.buy = { buyPrice: 'ponty' };
    }

    if (Object.keys(generated).length > 0) {
      result[itemName] = generated;
    }
  }

  // Merge manual overrides on top of generated defaults
  for (const [itemName, override] of Object.entries(overrides) as [ItemName, ItemConfigOverride | undefined][]) {
    if (!override) continue;

    const merged = mergeItemConfig(result[itemName], override);
    if (Object.keys(merged).length > 0) {
      result[itemName] = merged;
    } else {
      delete result[itemName];
    }
  }

  // Add keep room for ingredients of any craft-enabled item unless keep was explicitly overridden
  const craftIngredients = collectCraftIngredientQuantities(result, gData.craft);
  for (const [ingredientName, requiredQuantity] of craftIngredients) {
    const manualOverride = overrides[ingredientName];
    if (manualOverride && 'keep' in manualOverride) continue;

    const current = result[ingredientName] ?? {};
    result[ingredientName] = {
      ...current,
      keep: (current.keep ?? 0) + requiredQuantity,
    };
  }

  return result;
}
