import type { CharacterType } from 'alclient';

import type { ItemLike, ItemsConfig, Price } from '@/types/items';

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

export const shouldSell = (item: ItemLike, price: Price, config: ItemsConfig): boolean => {
  const itemConfig = config[item.name];
  if (!itemConfig) return false; // No config
  if (!itemConfig.sell) return false; // No sell config

  const sellConfig = itemConfig.sell;
  return false; // TODO: FINISH
};
