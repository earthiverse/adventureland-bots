import type { GItem, ItemName } from 'alclient';
import { describe, expect, test } from 'bun:test';

import { buildItemsConfig, type ItemBuilderGData } from '@/utils/items/builder';

function createMockGData(
  items: Partial<Record<ItemName, Partial<GItem>>>,
  craft: ItemBuilderGData['craft'] = {},
): ItemBuilderGData {
  return {
    classes: {
      mage: { doublehand: { great_staff: {} }, mainhand: { staff: {} }, offhand: { source: {} } },
      merchant: {
        doublehand: { pickaxe: {}, rod: {} },
        mainhand: { bow: {}, dagger: {}, mace: {}, staff: {} },
        offhand: { quiver: {}, shield: {}, source: {} },
      },
      paladin: { doublehand: {}, mainhand: { mace: {}, sword: {} }, offhand: { shield: {}, source: {} } },
      priest: { doublehand: {}, mainhand: { pmace: {}, staff: {} }, offhand: { shield: {}, source: {} } },
      ranger: { doublehand: { dagger: {} }, mainhand: { bow: {} }, offhand: { quiver: {} } },
      rogue: { doublehand: { bow: {} }, mainhand: { dagger: {}, fist: {} }, offhand: { dagger: {}, fist: {} } },
      warrior: {
        doublehand: { axe: {} },
        mainhand: { fist: {}, mace: {}, sword: {} },
        offhand: { fist: {}, shield: {}, sword: {} },
      },
    },
    craft,
    items,
  } as unknown as ItemBuilderGData;
}

describe('buildItemsConfig', () => {
  test('sets multi-class keep count', () => {
    const gData = createMockGData({
      helmet: { g: 100, name: 'Helmet', skin: 'helmet', type: 'helmet' },
    });

    const config = buildItemsConfig(gData);

    expect(config.helmet?.keep).toBe(4);
  });

  test('sets single combat class keep count', () => {
    const gData = createMockGData({
      slimestaff: { class: ['priest'], g: 100, name: 'Slime Staff', skin: 'staff', type: 'weapon', wtype: 'staff' },
    });

    const config = buildItemsConfig(gData);

    expect(config.slimestaff?.keep).toBe(3);
  });

  test('sets merchant-only keep count for armor', () => {
    const gData = createMockGData({
      mchat: { class: ['merchant'], g: 100, name: 'Merchant Hat', skin: 'mchat', type: 'helmet' },
    });

    const config = buildItemsConfig(gData);

    expect(config.mchat?.keep).toBe(1);
  });

  test('sets merchant-only keep count for tools', () => {
    const gData = createMockGData({
      rod: { g: 2000, name: 'Fishing Rod', skin: 'rod', type: 'tool', wtype: 'rod' },
    });

    const config = buildItemsConfig(gData);

    expect(config.rod?.keep).toBe(1);
  });

  test('doubles rings with compound bonus', () => {
    const gData = createMockGData({
      ringsj: { compound: { hp: 10 }, g: 100, name: 'Ring', skin: 'ring', type: 'ring' },
    });

    const config = buildItemsConfig(gData);

    // 4 multi-class * 2 ring slots + 2 compound buffer = 10
    expect(config.ringsj?.keep).toBe(10);
  });

  test('doubles dual-wield weapons', () => {
    const gData = createMockGData({
      blade: { g: 100, name: 'Blade', skin: 'blade', type: 'weapon', wtype: 'sword' },
      bow: { g: 100, name: 'Bow', skin: 'bow', type: 'weapon', wtype: 'bow' },
      hdagger: { class: ['rogue'], g: 100, name: 'Dagger', skin: 'dagger', type: 'weapon', wtype: 'dagger' },
    });

    const config = buildItemsConfig(gData);

    // Swords can be dual-wielded by warriors (4 * 2); rogue-only daggers by rogues (3 * 2); bows cannot
    expect(config.blade?.keep).toBe(8);
    expect(config.hdagger?.keep).toBe(6);
    expect(config.bow?.keep).toBe(4);
  });

  test('uses custom keep multipliers', () => {
    const gData = createMockGData({
      helmet: { g: 100, name: 'Helmet', skin: 'helmet', type: 'helmet' },
      mchat: { class: ['merchant'], g: 100, name: 'Merchant Hat', skin: 'mchat', type: 'helmet' },
    });

    const config = buildItemsConfig(
      gData,
      {},
      { keepMultipliers: { merchant: 2, multiClass: 6, singleCombatClass: 2 } },
    );

    expect(config.helmet?.keep).toBe(6);
    expect(config.mchat?.keep).toBe(2);
  });

  test('auto-buys tokens, keys, and tier 4 items', () => {
    const gData = createMockGData({
      bkey: { g: 100, name: 'Bank Key', skin: 'bkey', type: 'bank_key' },
      cryptkey: { g: 100, name: 'Crypt Key', skin: 'cryptkey', type: 'dungeon_key' },
      helmet: { g: 100, name: 'Helmet', skin: 'helmet', tier: 1, type: 'helmet' },
      monstertoken: { g: 100, name: 'Monster Token', skin: 'token', type: 'token' },
      xhelmet: { g: 100, name: 'Heavy Helmet', skin: 'xhelmet', tier: 4, type: 'helmet' },
    });

    const config = buildItemsConfig(gData);

    expect(config.monstertoken?.buy).toEqual({ buyPrice: 'ponty' });
    expect(config.cryptkey?.buy).toEqual({ buyPrice: 'ponty' });
    expect(config.bkey?.buy).toEqual({ buyPrice: 'ponty' });
    expect(config.xhelmet?.buy).toEqual({ buyPrice: 'ponty' });
    expect(config.helmet?.buy).toBeUndefined();
  });

  test('skips ignored and test items', () => {
    const gData = createMockGData({
      helmet: { g: 100, ignore: true, name: 'Old Helmet', skin: 'helmet', tier: 5, type: 'helmet' },
      xhelmet: { g: 100, name: 'Test Item', skin: 'xhelmet', tier: 5, type: 'test' },
    });

    const config = buildItemsConfig(gData);

    expect(config.helmet).toBeUndefined();
    expect(config.xhelmet).toBeUndefined();
  });

  test('leaves exchange unset by default', () => {
    // Exchangeable valuables like 5bucks have e set in G.items and must stay opt-in
    const gData = createMockGData({
      '5bucks': { e: 1, g: 100, name: '5 Bucks', skin: '5bucks', type: 'misc' },
    });

    const config = buildItemsConfig(gData);

    expect(config['5bucks']?.exchange).toBeUndefined();
  });

  test('merges manual overrides over generated defaults', () => {
    const gData = createMockGData({
      hpamulet: { compound: { hp: 10 }, g: 100, name: 'HP Amulet', skin: 'hpamulet', type: 'amulet' },
      xhelmet: { g: 100, name: 'Heavy Helmet', skin: 'xhelmet', tier: 4, type: 'helmet' },
    });

    const config = buildItemsConfig(gData, {
      hpamulet: { keep: 0, sell: { sellPrice: 'npc' } },
      xhelmet: { buy: { buyPrice: 'goblin' } },
    });

    expect(config.hpamulet).toEqual({ keep: 0, sell: { sellPrice: 'npc' } });
    expect(config.xhelmet).toEqual({ buy: { buyPrice: 'goblin' }, keep: 4 });
  });

  test('clears generated field when overridden with undefined', () => {
    const gData = createMockGData({
      xhelmet: { g: 100, name: 'Heavy Helmet', skin: 'xhelmet', tier: 4, type: 'helmet' },
    });

    const config = buildItemsConfig(gData, {
      xhelmet: { buy: undefined },
    });

    expect(config.xhelmet).toEqual({ keep: 4 });
    expect('buy' in (config.xhelmet ?? {})).toBe(false);
  });

  test('protects ingredients of craft-enabled items', () => {
    const gData = createMockGData(
      {
        cclaw: { g: 100, name: 'Crab Claw', skin: 'cclaw', type: 'weapon', wtype: 'fist' },
        claw: { g: 100, name: 'Claw', skin: 'claw', type: 'weapon', wtype: 'fist' },
        crabclaw: { g: 100, name: 'Crab Claw Material', skin: 'crabclaw', type: 'material' },
        fireblade: { g: 100, name: 'Fire Blade', skin: 'fireblade', type: 'weapon', wtype: 'sword' },
        essenceoffire: { g: 100, name: 'Essence of Fire', skin: 'essence', type: 'material' },
      },
      {
        cclaw: {
          cost: 24_000,
          items: [
            [1, 'claw'],
            [1, 'crabclaw'],
          ],
        },
        fireblade: { cost: 20_000, items: [[1, 'essenceoffire']] },
      },
    );

    const config = buildItemsConfig(gData, {
      cclaw: { craft: { craftWithSpecial: true } },
    });

    // claw keeps 8 gear copies + 1 for crafting; crabclaw keeps 1; fireblade is not craft-enabled
    expect(config.crabclaw?.keep).toBe(1);
    expect(config.claw?.keep).toBe(9);
    expect(config.essenceoffire).toBeUndefined();
  });

  test('respects explicit keep override on craft ingredient', () => {
    const gData = createMockGData(
      {
        cclaw: { g: 100, name: 'Crab Claw', skin: 'cclaw', type: 'weapon', wtype: 'fist' },
        crabclaw: { g: 100, name: 'Crab Claw Material', skin: 'crabclaw', type: 'material' },
      },
      {
        cclaw: { cost: 24_000, items: [[5, 'crabclaw']] },
      },
    );

    const config = buildItemsConfig(gData, {
      cclaw: { craft: { craftWithSpecial: true } },
      crabclaw: { keep: 20 },
    });

    expect(config.crabclaw?.keep).toBe(20);
  });
});
