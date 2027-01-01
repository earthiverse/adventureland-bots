import type { CharacterType } from 'alclient';

import type { ItemLike, ItemsConfig, Price } from '@/types/items';
import { getPriceForLevel, type ItemPriceGData, resolveItemPrice } from '@/utils/items/price';

/**
 * If false, we should not hold the item.
 * If true, we should hold the item in any position.
 * If a number, we should hold the item in that inventory slot.
 */
export const shouldHold = (item: ItemLike, characterType: CharacterType, config: ItemsConfig): boolean | number => {
  if (item.l) return true; // Locked

  const itemConfig = config[item.name];
  if (!itemConfig) return false; // No config
  if (!itemConfig.hold) return false; // No hold config

  const holdConfig = itemConfig.hold;
  return Array.isArray(holdConfig.characterTypes) && !holdConfig.characterTypes.includes(characterType)
    ? false
    : (holdConfig.position ?? true);
};

export const shouldSell = (item: ItemLike, price: Price, config: ItemsConfig, gData: ItemPriceGData): boolean => {
  if (item.l) return false; // Locked items cannot be sold

  const itemConfig = config[item.name];
  if (!itemConfig?.sell) return false; // No sell config

  const sellConfig = itemConfig.sell;
  const configuredPrice = getPriceForLevel(sellConfig.sellPrice, item.level ?? 0);
  if (configuredPrice === undefined) return false; // Level is not configured to sell

  let minimumPrice = resolveItemPrice(item, configuredPrice, gData);
  if (item.p) {
    if (sellConfig.specialMultiplier === undefined) return false; // Protect special items by default
    minimumPrice = Math.round(minimumPrice * sellConfig.specialMultiplier);
  }

  const offeredPrice = resolveItemPrice(item, price, gData);
  return offeredPrice >= minimumPrice;
};
