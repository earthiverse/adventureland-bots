import type { GItem, ItemName } from 'alclient';
import { describe, expect, test } from 'bun:test';

import { calculateItemValue, getPriceForLevel, type ItemPriceGData, resolveItemPrice } from '@/utils/items/price';

function createMockGData(items: Partial<Record<ItemName, Partial<GItem>>> = {}): ItemPriceGData {
  return {
    items: {
      cscroll0: { g: 6400 },
      cscroll1: { g: 240_000 },
      cscroll2: { g: 9_200_000 },
      scroll0: { g: 1000 },
      scroll1: { g: 40_000 },
      scroll2: { g: 1_600_000 },
      ...items,
    },
    multipliers: {
      buy_to_sell: 0.6,
      extra_shells: 0,
      lostandfound_mult: 4,
      secondhands_cash_mult: 3,
      secondhands_mult: 2,
      shells_to_gold: 32_000,
    },
  } as unknown as ItemPriceGData;
}

describe('calculateItemValue', () => {
  test('returns 1 gold for gifted items', () => {
    const gData = createMockGData({ hpamulet: { g: 5000 } });
    expect(calculateItemValue({ gift: 1, name: 'hpamulet' }, gData)).toBe(1);
  });

  test('divides by markup and reduces expiring items by 8x', () => {
    const gData = createMockGData({ hpamulet: { g: 8000, markup: 2 } });
    expect(calculateItemValue({ name: 'hpamulet' }, gData)).toBe(4000);
    expect(calculateItemValue({ expires: '2027-01-01T00:00:00Z', name: 'hpamulet' }, gData)).toBe(500);
  });

  test('scales upgraded and compounded item values by level', () => {
    const gData = createMockGData({
      hpamulet: { compound: { hp: 20 }, g: 1000, grades: [3, 4, 5, 6] },
      slimestaff: { g: 1000, grades: [5, 8, 9, 10], upgrade: { attack: 4 } },
    });

    // Level 1 upgrade adds scroll0 / 2 (500) to base value (1000)
    expect(calculateItemValue({ level: 1, name: 'slimestaff' }, gData)).toBe(1500);

    // Level 1 compound multiplies base by 3.2 and adds cscroll0 / 2.4
    expect(calculateItemValue({ level: 1, name: 'hpamulet' }, gData)).toBe(Math.round(1000 * 3.2 + 6400 / 2.4));
  });
});

describe('getPriceForLevel', () => {
  test('matches level 0 for scalar prices and exact key for level maps', () => {
    expect(getPriceForLevel('npc', 0)).toBe('npc');
    expect(getPriceForLevel('npc', 1)).toBeUndefined();
    expect(getPriceForLevel({ 1: 'npc', 2: 'g' }, 0)).toBeUndefined();
    expect(getPriceForLevel({ 1: 'npc', 2: 'g' }, 2)).toBe('g');
  });
});

describe('resolveItemPrice', () => {
  test('resolves explicit numbers and all symbolic price forms', () => {
    const gData = createMockGData({
      hpamulet: { g: 10_000 },
      xhelmet: { cash: 10, g: 10_000 },
    });
    const item = { name: 'hpamulet' as const };
    const cashItem = { name: 'xhelmet' as const };

    expect(resolveItemPrice(item, 12_345, gData)).toBe(12_345);
    expect(resolveItemPrice(item, 'g', gData)).toBe(10_000);
    expect(resolveItemPrice(item, 'npc', gData)).toBe(6000);
    expect(resolveItemPrice(item, 'ponty', gData)).toBe(20_000);
    expect(resolveItemPrice(cashItem, 'ponty', gData)).toBe(30_000);
    expect(resolveItemPrice(item, 'goblin', gData)).toBe(40_000);
    expect(resolveItemPrice(item, 'x1.5', gData)).toBe(15_000);
  });
});
