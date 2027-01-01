import type { GData, GItem, ItemName } from 'alclient';

import type { ItemLike, Price } from '@/types/items';

export type ItemPriceGData = Pick<GData, 'items' | 'multipliers'>;

type ScrollGrade = 0 | 1 | 2;

function getScrollGrade(level: number, grade1: number, grade2: number): ScrollGrade {
  if (level > grade2) return 2;
  return level > grade1 ? 1 : 0;
}

function calculateCompoundValue(baseValue: number, level: number, gInfo: GItem, gData: ItemPriceGData): number {
  const grades = gInfo.grades ?? [11, 12];
  const grade1 = grades[0] ?? 11;
  const grade2 = grades[1] ?? 12;

  let value = baseValue;
  for (let current = 1; current <= level; current++) {
    value *= gInfo.cash ? 1.5 : 3.2;
    const grade = getScrollGrade(current, grade1, grade2);
    if (gInfo.type === 'booster') {
      value *= 0.75;
    } else {
      const scrollName = `cscroll${grade}` as ItemName;
      const scrollValue = gData.items[scrollName]?.g ?? 0;
      value += scrollValue / 2.4;
    }
  }
  return value;
}

function calculateUpgradeValue(baseValue: number, level: number, gInfo: GItem, gData: ItemPriceGData): number {
  const grades = gInfo.grades ?? [11, 12];
  const grade1 = grades[0] ?? 11;
  const grade2 = grades[1] ?? 12;

  let value = baseValue;
  let scrollTotal = 0;
  for (let current = 1; current <= level; current++) {
    const grade = getScrollGrade(current, grade1, grade2);
    const scrollName = `scroll${grade}` as ItemName;
    const scrollValue = gData.items[scrollName]?.g ?? 0;
    scrollTotal += scrollValue / 2;

    if (current >= 7) {
      value *= 3;
      scrollTotal *= 1.32;
    } else if (current >= 6) {
      value *= 2.4;
    } else if (current >= 4) {
      value *= 2;
    }

    if (current === 9) {
      value *= 2.64;
      value += 400_000;
    }
    if (current === 10) value *= 5;
    if (current === 12) value *= 0.8;
  }

  return value + scrollTotal;
}

/**
 * Compute an item's base gold value matching Adventure Land's `calculate_item_value`.
 */
export function calculateItemValue(item: ItemLike, gData: ItemPriceGData): number {
  if (item.gift) return 1; // Gifted items are always worth 1 gold

  const gInfo = gData.items[item.name];
  if (!gInfo) return 0;

  let value = gInfo.markup ? gInfo.g / gInfo.markup : gInfo.g;
  const level = item.level ?? 0;
  if (level > 0) {
    value = gInfo.compound
      ? calculateCompoundValue(value, level, gInfo, gData)
      : calculateUpgradeValue(value, level, gInfo, gData);
  }

  if (item.expires) value /= 8; // Expiring items have reduced resale value
  return Math.round(value);
}

/**
 * Look up the configured Price for an item's level.
 * Scalar prices apply only to level 0 (or unleveled) items.
 */
export function getPriceForLevel(priceConfig: Price | Record<number, Price>, level = 0): Price | undefined {
  if (typeof priceConfig === 'object') return priceConfig[level];
  return level === 0 ? priceConfig : undefined;
}

/**
 * Convert a numeric or symbolic Price ('g', 'npc', 'ponty', 'goblin', 'xN')
 * into a concrete unit gold value for the given item.
 */
export function resolveItemPrice(item: ItemLike, price: Price, gData: ItemPriceGData): number {
  if (typeof price === 'number') return price;

  const baseValue = calculateItemValue(item, gData);
  switch (price) {
    case 'g': {
      return baseValue;
    }
    case 'npc': {
      return Math.round(baseValue * gData.multipliers.buy_to_sell);
    }
    case 'ponty': {
      const isCashItem = Boolean(gData.items[item.name]?.cash);
      const multiplier = isCashItem ? gData.multipliers.secondhands_cash_mult : gData.multipliers.secondhands_mult;
      return Math.round(baseValue * multiplier);
    }
    case 'goblin': {
      return Math.round(baseValue * gData.multipliers.lostandfound_mult);
    }
    default: {
      const multiplier = Number(price.slice(1));
      return Math.round(baseValue * multiplier);
    }
  }
}
