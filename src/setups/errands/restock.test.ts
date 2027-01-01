import type { CharacterType, ItemName, PingCompensatedCharacter } from 'alclient';
import { describe, expect, mock, test } from 'bun:test';

import { Context } from '@/context/context';
import { createRestockSetup, type RestockStrategy } from '@/setups/errands/restock';
import { SetupManager } from '@/setups/manager';
import type { ItemsConfig } from '@/types/items';
import type { Setup } from '@/types/setup';
import type { Strategy } from '@/types/strategy';
import { buyReplenishablesNearby, findItemNeedingRestockTravel } from '@/utils/items/replenish';

interface MockBotOptions {
  ctype?: CharacterType;
  gold?: number;
  counts?: Partial<Record<ItemName, number>>;
  nearNpcItems?: ItemName[];
  npcBuyableItems?: ItemName[];
  hasComputer?: boolean;
}

function createMockBot(options: MockBotOptions = {}) {
  const counts = new Map<ItemName, number>(Object.entries(options.counts ?? {}) as [ItemName, number][]);
  const nearNpc = new Set<ItemName>(options.nearNpcItems);
  const npcBuyable = new Set<ItemName>(options.npcBuyableItems ?? ['hpot1', 'mpot1']);
  const prices: Partial<Record<ItemName, number>> = {
    hpot1: 100,
    mpot1: 100,
    tracker: 12,
  };

  let gold = options.gold ?? 100_000;
  const bought: { item: ItemName; quantity: number }[] = [];

  const buy = mock((item: ItemName, quantity: number = 1) => {
    const cost = (prices[item] ?? 100) * quantity;
    gold -= cost;
    counts.set(item, (counts.get(item) ?? 0) + quantity);
    bought.push({ item, quantity });
    return Promise.resolve();
  });

  const smartMove = mock((item: ItemName) => {
    // Reaching the NPC puts its items within buy range
    nearNpc.add(item);
    return Promise.resolve();
  });

  const bot = {
    G: {
      items: {
        hpot1: { g: 100, s: 9999 },
        mpot1: { g: 100, s: 9999 },
        tracker: { g: 12 },
      },
    },
    buy,
    canBuy: mock((item: ItemName, opts?: { ignoreLocation?: boolean; quantity?: number }) => {
      if (!npcBuyable.has(item)) return false;
      const quantity = opts?.quantity ?? 1;
      const canAfford = gold >= (prices[item] ?? 100) * quantity;
      return canAfford && Boolean(options.hasComputer || opts?.ignoreLocation || nearNpc.has(item));
    }),
    countItem: mock((item: ItemName) => counts.get(item) ?? 0),
    ctype: options.ctype ?? 'ranger',
    disconnect: mock(() => {}),
    get gold() {
      return gold;
    },
    hasItem: mock((item: ItemName) => item === 'computer' && Boolean(options.hasComputer)),
    id: 'bot1',
    isDisabled: mock(() => false),
    ready: true,
    serverData: { name: 'I', region: 'ASIA' },
    smartMove,
    smartMoving: false,
    socket: {
      off: mock(() => {}),
      on: mock(() => {}),
    },
    stopSmartMove: mock(async () => {}),
  } as unknown as PingCompensatedCharacter;

  return { bot, bought, buy, smartMove };
}

const POTION_CONFIG: ItemsConfig = {
  hpot1: { hold: { characterTypes: 'all', position: 39, replenish: 9999 } },
  mpot1: { hold: { characterTypes: 'all', position: 38, replenish: 9999 } },
  tracker: { hold: { characterTypes: 'all', replenish: 1 } },
};

describe('replenish helpers', () => {
  test('splits gold evenly across low potions', async () => {
    // 20,000 gold at 100g each: brings hpot1 (0) up to mpot1 (100), then buys 50 of each
    const { bot, bought } = createMockBot({
      counts: { hpot1: 0, mpot1: 100 },
      gold: 20_000,
      nearNpcItems: ['hpot1', 'mpot1'],
    });

    await buyReplenishablesNearby(bot, POTION_CONFIG);

    expect(bought).toEqual([
      { item: 'hpot1', quantity: 150 },
      { item: 'mpot1', quantity: 50 },
    ]);
  });

  test('ignores items not meant for bot class', async () => {
    const config: ItemsConfig = {
      mpot1: { hold: { characterTypes: ['mage'], replenish: 500 } },
    };
    const { bot, buy } = createMockBot({
      counts: { mpot1: 0 },
      ctype: 'warrior',
      nearNpcItems: ['mpot1'],
    });

    await buyReplenishablesNearby(bot, config);

    expect(buy).not.toHaveBeenCalled();
  });

  test('skips non-NPC items like tracker', () => {
    const { bot } = createMockBot({
      counts: { hpot1: 500, mpot1: 500, tracker: 0 },
      npcBuyableItems: ['hpot1', 'mpot1'],
    });

    const needed = findItemNeedingRestockTravel(bot, POTION_CONFIG);

    expect(needed).toBeUndefined();
  });

  test('skips travel when bot has computer', () => {
    const { bot } = createMockBot({
      counts: { hpot1: 0, mpot1: 0 },
      hasComputer: true,
    });

    const needed = findItemNeedingRestockTravel(bot, POTION_CONFIG);

    expect(needed).toBeUndefined();
  });

  test('skips travel when gold is too low', () => {
    // Fewer than 50 potions worth of gold (5,000g) should not trigger a town trip
    const { bot } = createMockBot({
      counts: { hpot1: 0, mpot1: 500 },
      gold: 2000,
    });

    const needed = findItemNeedingRestockTravel(bot, POTION_CONFIG);

    expect(needed).toBeUndefined();
  });

  test('requests travel when potions are low', () => {
    const { bot } = createMockBot({
      counts: { hpot1: 5, mpot1: 500 },
      gold: 10_000,
    });

    const needed = findItemNeedingRestockTravel(bot, POTION_CONFIG);

    expect(needed).toBe('hpot1');
  });
});

describe('createRestockSetup', () => {
  test('takes priority over combat when potions are low', async () => {
    const { bot, smartMove } = createMockBot({
      counts: { hpot1: 5, mpot1: 500 },
      gold: 20_000,
    });
    const context = new Context(bot, 'ASIA', 'I');
    const combatApplied = new Set<string>();
    const combatStrategy: Strategy = {
      onApply: (b) => combatApplied.add(b.id),
      onRemove: (b) => combatApplied.delete(b.id),
    };

    const restockSetup = createRestockSetup(POTION_CONFIG);
    const combatSetup: Setup = {
      configs: [{ strategies: [combatStrategy] }],
      name: 'bee',
      priority: 100,
    };

    const manager = new SetupManager([restockSetup, combatSetup], { contexts: [context] });
    try {
      await manager.evaluate();
      expect(combatApplied.size).toBe(0);

      // Run one restock tick so the bot walks to the NPC and buys potions
      const slotStrategies = restockSetup.configs[0]!.strategies;
      if (!Array.isArray(slotStrategies)) throw new TypeError('Expected static strategy list');
      const restockStrategy = slotStrategies[0] as RestockStrategy;
      await restockStrategy.loops.move!.fn(bot);
      expect(smartMove).toHaveBeenCalledTimes(1);

      // Once restocked, the next evaluation returns the bot to combat
      await manager.evaluate();
      expect(combatApplied.has('bot1')).toBe(true);
    } finally {
      manager.stop();
      context.stop();
    }
  });
});
