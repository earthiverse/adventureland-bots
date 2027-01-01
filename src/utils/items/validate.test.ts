import type { GItem, ItemName } from 'alclient';
import { describe, expect, test } from 'bun:test';

import { DEFAULT_ITEMS_CONFIG } from '@/config/items';
import type { ItemsConfig } from '@/types/items';
import { buildItemsConfig, type ItemBuilderGData } from '@/utils/items/builder';
import { type ItemValidatorGData, validateItemsConfig } from '@/utils/items/validate';

function createMockGData(
  items: Partial<Record<ItemName, Partial<GItem>>>,
  craft: ItemValidatorGData['craft'] = {},
  dismantle: ItemValidatorGData['dismantle'] = {},
): ItemValidatorGData {
  return {
    craft,
    dismantle,
    items,
  } as unknown as ItemValidatorGData;
}

describe('validateItemsConfig', () => {
  test('errors on buy and sell at same level', () => {
    const gData = createMockGData({
      helmet: { g: 100, name: 'Helmet', skin: 'helmet', type: 'helmet', upgrade: { armor: 1 } },
    });
    const config: ItemsConfig = {
      helmet: {
        buy: { buyPrice: { 0: 'ponty', 1: 'ponty' } },
        sell: { sellPrice: { 1: 'npc' } },
      },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual(['helmet: cannot both buy and sell at level 1']);
  });

  test('allows buy and sell at different levels', () => {
    const gData = createMockGData({
      helmet: { g: 100, name: 'Helmet', skin: 'helmet', type: 'helmet', upgrade: { armor: 1 } },
    });
    const config: ItemsConfig = {
      helmet: {
        buy: { buyPrice: { 0: 'ponty' } },
        sell: { sellPrice: { 7: 'npc' } },
      },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual([]);
  });

  test('errors on buy and destroy overlap', () => {
    const gData = createMockGData({
      helmet: { g: 100, name: 'Helmet', skin: 'helmet', type: 'helmet', upgrade: { armor: 1 } },
    });
    const config: ItemsConfig = {
      helmet: {
        buy: { buyPrice: 'ponty' },
        destroy: { destroyUpToLevel: 0 },
      },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual(['helmet: cannot both buy and destroy at level 0']);
  });

  test('errors on invalid hold position', () => {
    const gData = createMockGData({
      hpot1: { g: 100, name: 'HP Potion', s: 9999, skin: 'hpot1', type: 'pot' },
    });
    const config: ItemsConfig = {
      hpot1: { hold: { characterTypes: 'all', position: 42, replenish: 100 } },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual(['hpot1: hold.position must be an integer between 0 and 41']);
  });

  test('errors on duplicate hold position for same class', () => {
    const gData = createMockGData({
      hpot1: { g: 100, name: 'HP Potion', s: 9999, skin: 'hpot1', type: 'pot' },
      mpot1: { g: 100, name: 'MP Potion', s: 9999, skin: 'mpot1', type: 'pot' },
    });
    const config: ItemsConfig = {
      hpot1: { hold: { characterTypes: ['ranger'], position: 39, replenish: 100 } },
      mpot1: { hold: { characterTypes: ['ranger'], position: 39, replenish: 100 } },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual(['mpot1: hold.position 39 for ranger conflicts with hpot1']);
  });

  test('allows same hold position for different classes', () => {
    const gData = createMockGData({
      hpot1: { g: 100, name: 'HP Potion', s: 9999, skin: 'hpot1', type: 'pot' },
      mpot1: { g: 100, name: 'MP Potion', s: 9999, skin: 'mpot1', type: 'pot' },
    });
    const config: ItemsConfig = {
      hpot1: { hold: { characterTypes: ['warrior'], position: 39, replenish: 100 } },
      mpot1: { hold: { characterTypes: ['mage'], position: 39, replenish: 100 } },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual([]);
  });

  test('errors when craft, dismantle, exchange, or upgrade is unsupported', () => {
    const gData = createMockGData({
      crabclaw: { g: 100, name: 'Crab Claw', s: 9999, skin: 'crabclaw', type: 'material' },
    });
    const config: ItemsConfig = {
      crabclaw: {
        craft: {},
        dismantle: {},
        exchange: {},
        upgrade: { upgradeUntilLevel: 5 },
      },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toHaveLength(4);
  });

  test('errors when craft ingredient is sold below recipe quantity', () => {
    const gData = createMockGData(
      {
        cclaw: { g: 100, name: 'Crab Claw', skin: 'cclaw', type: 'weapon', upgrade: { attack: 1 }, wtype: 'fist' },
        crabclaw: { g: 100, name: 'Crab Claw Material', s: 9999, skin: 'crabclaw', type: 'material' },
      },
      {
        cclaw: { cost: 24_000, items: [[2, 'crabclaw']] },
      },
    );
    const config: ItemsConfig = {
      cclaw: { craft: {} },
      crabclaw: { keep: 1, sell: { sellPrice: 'npc' } },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual([
      'crabclaw: destructive rule with keep 1 conflicts with craft recipe cclaw (needs 2)',
    ]);
  });

  test('warns and clamps replenish above stack limit', () => {
    const gData = createMockGData({
      offering: { g: 100, name: 'Offering', s: 100, skin: 'offering', type: 'offering' },
    });
    const config: ItemsConfig = {
      offering: { hold: { characterTypes: 'all', replenish: 9999 } },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual(['offering: clamped hold.replenish from 9999 to stack limit 100']);
    expect(result.config.offering?.hold?.replenish).toBe(100);
    // Original config object is not mutated
    expect(config.offering?.hold?.replenish).toBe(9999);
  });

  test('warns and drops items missing from G.items', () => {
    const gData = createMockGData({});
    const config: ItemsConfig = {
      helmet: { keep: 4 },
    };

    const result = validateItemsConfig(config, gData);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual(['helmet: skipped because it is missing or ignored in G.items']);
    expect(result.config.helmet).toBeUndefined();
  });

  test('validates built DEFAULT_ITEMS_CONFIG with zero errors', () => {
    // Minimal G subset covering every item referenced in DEFAULT_ITEMS_CONFIG
    const gData = {
      classes: {
        mage: { doublehand: {}, mainhand: { staff: {} }, offhand: { source: {} } },
        merchant: { doublehand: {}, mainhand: { staff: {} }, offhand: { shield: {} } },
        paladin: { doublehand: {}, mainhand: { sword: {} }, offhand: { shield: {} } },
        priest: { doublehand: {}, mainhand: { staff: {} }, offhand: { shield: {} } },
        ranger: { doublehand: {}, mainhand: { bow: {} }, offhand: { quiver: {} } },
        rogue: { doublehand: {}, mainhand: { fist: {} }, offhand: { fist: {} } },
        warrior: { doublehand: {}, mainhand: { fist: {}, sword: {} }, offhand: { fist: {}, shield: {} } },
      },
      craft: {
        cclaw: {
          cost: 24_000,
          items: [
            [1, 'claw'],
            [1, 'crabclaw'],
          ],
        },
        orba: {
          cost: 0,
          items: [
            [1, 'orboffire'],
            [1, 'orboffrost'],
            [1, 'orbofplague'],
            [1, 'orbofresolve'],
          ],
        },
      },
      dismantle: {
        lostearring: { cost: 1000, items: [] },
      },
      items: {
        '5bucks': { e: 1, g: 100, name: '5 Bucks', s: 9999, skin: '5bucks', type: 'misc' },
        amuletofm: { compound: { luck: 1 }, g: 100, name: 'Amulet of M', skin: 'amuletofm', type: 'amulet' },
        angelwings: { g: 100, name: 'Angel Wings', skin: 'angelwings', type: 'cape', upgrade: { armor: 1 } },
        armorbox: { e: 1, g: 100, name: 'Armor Box', s: 9999, skin: 'armorbox', type: 'box' },
        cclaw: { g: 100, name: 'Crab Claw', skin: 'cclaw', type: 'weapon', upgrade: { attack: 1 }, wtype: 'fist' },
        claw: { g: 100, name: 'Claw', skin: 'claw', type: 'weapon', upgrade: { attack: 1 }, wtype: 'fist' },
        crabclaw: { g: 100, name: 'Crab Claw Material', s: 9999, skin: 'crabclaw', type: 'material' },
        hpamulet: { compound: { hp: 10 }, g: 100, name: 'HP Amulet', skin: 'hpamulet', type: 'amulet' },
        hpbelt: { compound: { hp: 10 }, g: 100, name: 'HP Belt', skin: 'hpbelt', type: 'belt' },
        hpot1: { g: 100, name: 'HP Potion', s: 9999, skin: 'hpot1', type: 'pot' },
        lostearring: { compound: { dex: 1 }, e: 1, g: 100, name: 'Lost Earring', skin: 'lostearring', type: 'earring' },
        mpot1: { g: 100, name: 'MP Potion', s: 9999, skin: 'mpot1', type: 'pot' },
        offering: { g: 100, name: 'Offering', s: 100, skin: 'offering', type: 'offering' },
        offeringp: { g: 100, name: 'Primordial Offering', s: 1000, skin: 'offeringp', type: 'offering' },
        orba: { compound: { luck: 1 }, g: 100, name: 'Orb of A', skin: 'orba', type: 'orb' },
        orboffire: { compound: { str: 1 }, g: 100, name: 'Orb of Fire', skin: 'orboffire', type: 'orb' },
        orboffrost: { compound: { dex: 1 }, g: 100, name: 'Orb of Frost', skin: 'orboffrost', type: 'orb' },
        orbofplague: { compound: { int: 1 }, g: 100, name: 'Orb of Plague', skin: 'orbofplague', type: 'orb' },
        orbofresolve: { compound: { vit: 1 }, g: 100, name: 'Orb of Resolve', skin: 'orbofresolve', type: 'orb' },
        slimestaff: {
          class: ['priest'],
          g: 100,
          name: 'Slime Staff',
          skin: 'slimestaff',
          type: 'weapon',
          upgrade: { attack: 1 },
          wtype: 'staff',
        },
        tracker: { g: 100, name: 'Tracker', skin: 'tracker', type: 'tracker' },
        vitring: { compound: { hp: 10 }, g: 100, name: 'Vitality Ring', skin: 'vitring', type: 'ring' },
      },
    } as unknown as ItemBuilderGData & ItemValidatorGData;

    const built = buildItemsConfig(gData, DEFAULT_ITEMS_CONFIG);
    const result = validateItemsConfig(built, gData);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});
