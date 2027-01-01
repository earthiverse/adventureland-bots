import type { GItem, ItemName } from 'alclient';
import { describe, expect, test } from 'bun:test';

import type { ItemsConfig } from '@/types/items';
import { shouldSell } from '@/utils/items/checks';
import type { ItemPriceGData } from '@/utils/items/price';

function createMockGData(items: Partial<Record<ItemName, Partial<GItem>>> = {}): ItemPriceGData {
  return {
    items: {
      cscroll0: { g: 6400 },
      scroll0: { g: 1000 },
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

describe('shouldSell', () => {
  const gData = createMockGData({
    hpamulet: { compound: { hp: 20 }, g: 10_000, grades: [3, 4, 5, 6] },
    slimestaff: { g: 10_000, grades: [5, 8, 9, 10], upgrade: { attack: 4 } },
  });

  test('returns false for locked or unconfigured items', () => {
    const config: ItemsConfig = {
      hpamulet: { sell: { sellPrice: 'npc' } },
    };

    expect(shouldSell({ l: 'l', name: 'hpamulet' }, 'npc', config, gData)).toBe(false);
    expect(shouldSell({ name: 'slimestaff' }, 'npc', config, gData)).toBe(false);
  });

  test('compares offered price against resolved sellPrice', () => {
    const config: ItemsConfig = {
      hpamulet: { sell: { sellPrice: 'npc' } },
    };

    // NPC value for 10,000g item is 6,000g
    expect(shouldSell({ name: 'hpamulet' }, 'npc', config, gData)).toBe(true);
    expect(shouldSell({ name: 'hpamulet' }, 6000, config, gData)).toBe(true);
    expect(shouldSell({ name: 'hpamulet' }, 5999, config, gData)).toBe(false);
    expect(shouldSell({ name: 'hpamulet' }, 'g', config, gData)).toBe(true);
  });

  test('respects level-specific sellPrice maps and restricts scalar prices to level 0', () => {
    const config: ItemsConfig = {
      hpamulet: { sell: { sellPrice: 'npc' } },
      slimestaff: { sell: { sellPrice: { 0: 'npc', 1: 'g' } } },
    };

    expect(shouldSell({ level: 1, name: 'hpamulet' }, 'goblin', config, gData)).toBe(false);
    expect(shouldSell({ level: 1, name: 'slimestaff' }, 'npc', config, gData)).toBe(false);
    expect(shouldSell({ level: 1, name: 'slimestaff' }, 'g', config, gData)).toBe(true);
    expect(shouldSell({ level: 2, name: 'slimestaff' }, 'goblin', config, gData)).toBe(false);
  });

  test('protects special items unless specialMultiplier is configured', () => {
    const protectedConfig: ItemsConfig = {
      hpamulet: { sell: { sellPrice: 'npc' } },
    };
    const pricedConfig: ItemsConfig = {
      hpamulet: { sell: { sellPrice: 'npc', specialMultiplier: 5 } },
    };

    expect(shouldSell({ name: 'hpamulet', p: 'shiny' }, 'goblin', protectedConfig, gData)).toBe(false);

    // 6,000g NPC value * 5 specialMultiplier = 30,000g required
    expect(shouldSell({ name: 'hpamulet', p: 'shiny' }, 29_999, pricedConfig, gData)).toBe(false);
    expect(shouldSell({ name: 'hpamulet', p: 'shiny' }, 30_000, pricedConfig, gData)).toBe(true);
  });
});
