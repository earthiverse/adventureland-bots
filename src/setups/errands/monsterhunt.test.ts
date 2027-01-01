import type { CharacterType, PingCompensatedCharacter } from 'alclient';
import { describe, expect, mock, test } from 'bun:test';

import { Context } from '@/context/context';
import { createMonsterHuntSetup, needsMonsterHuntVisit } from '@/setups/errands/monsterhunt';
import { createRestockSetup, RestockStrategy } from '@/setups/errands/restock';
import { SetupManager } from '@/setups/manager';
import { MonsterHuntStrategy } from '@/strategies/monsterhunt';
import type { ItemsConfig } from '@/types/items';
import type { Setup } from '@/types/setup';
import type { Strategy } from '@/types/strategy';

function createMockContext(options: {
  id?: string;
  ctype?: CharacterType;
  huntCount?: number | undefined;
  hpotCount?: number;
}) {
  const bot = {
    G: {
      items: {
        hpot1: { g: 100, s: 9999 },
      },
    },
    canBuy: mock(() => true),
    countItem: mock(() => options.hpotCount ?? 500),
    ctype: options.ctype ?? 'ranger',
    disconnect: mock(() => {}),
    gold: 100_000,
    hasItem: mock(() => false),
    id: options.id ?? 'bot1',
    ready: true,
    s:
      options.huntCount === undefined
        ? {}
        : { monsterhunt: { c: options.huntCount, id: 'bee', ms: 600_000, sn: 'ASIA I' } },
    serverData: { name: 'I', region: 'ASIA' },
    smartMoving: false,
    socket: {
      off: mock(() => {}),
      on: mock(() => {}),
    },
    stopSmartMove: mock(async () => {}),
  } as unknown as PingCompensatedCharacter;

  return { bot, context: new Context(bot, 'ASIA', 'I') };
}

describe('needsMonsterHuntVisit', () => {
  test('returns true when bot has no hunt', () => {
    const { bot, context } = createMockContext({ huntCount: undefined });
    try {
      expect(needsMonsterHuntVisit(bot)).toBe(true);
    } finally {
      context.stop();
    }
  });

  test('returns true when hunt is finished', () => {
    const { bot, context } = createMockContext({ huntCount: 0 });
    try {
      expect(needsMonsterHuntVisit(bot)).toBe(true);
    } finally {
      context.stop();
    }
  });

  test('returns false while hunt has kills left', () => {
    const { bot, context } = createMockContext({ huntCount: 5 });
    try {
      expect(needsMonsterHuntVisit(bot)).toBe(false);
    } finally {
      context.stop();
    }
  });
});

describe('createMonsterHuntSetup', () => {
  test('takes priority over combat when hunt is needed', async () => {
    const { bot, context } = createMockContext({ huntCount: 0 });
    const combatApplied = new Set<string>();
    const combatStrategy: Strategy = {
      onApply: (b) => combatApplied.add(b.id),
      onRemove: (b) => combatApplied.delete(b.id),
    };

    const setups: Setup[] = [
      createMonsterHuntSetup(),
      { configs: [{ strategies: [combatStrategy] }], name: 'bee', priority: 100 },
    ];

    const manager = new SetupManager(setups, { contexts: [context] });
    try {
      await manager.evaluate();
      expect(combatApplied.size).toBe(0);

      // Once the bot gets a new hunt with kills left, it returns to combat
      bot.s.monsterhunt = { c: 15, id: 'bee', ms: 600_000, sn: 'ASIA I' };
      await manager.evaluate();
      expect(combatApplied.has('bot1')).toBe(true);
    } finally {
      manager.stop();
      context.stop();
    }
  });

  test('does not match merchants', async () => {
    const { context } = createMockContext({ ctype: 'merchant', huntCount: undefined, id: 'merch1' });
    const fallbackApplied = new Set<string>();
    const fallbackStrategy: Strategy = {
      onApply: (b) => fallbackApplied.add(b.id),
      onRemove: (b) => fallbackApplied.delete(b.id),
    };

    const setups: Setup[] = [
      createMonsterHuntSetup(),
      { configs: [{ strategies: [fallbackStrategy] }], name: 'merchant', priority: 10 },
    ];

    const manager = new SetupManager(setups, { contexts: [context] });
    try {
      await manager.evaluate();

      expect(fallbackApplied.has('merch1')).toBe(true);
    } finally {
      manager.stop();
      context.stop();
    }
  });

  test('yields to restock when potions are low', async () => {
    const { context } = createMockContext({ hpotCount: 0, huntCount: undefined });
    const applied: Strategy[] = [];
    // Record which errand strategy SetupManager applies so we can verify restock wins
    const originalApply = context.applyStrategy.bind(context);
    context.applyStrategy = (strategy) => {
      applied.push(strategy);
      originalApply(strategy);
    };

    const itemsConfig: ItemsConfig = {
      hpot1: { hold: { characterTypes: 'all', replenish: 9999 } },
    };

    const huntSetup = createMonsterHuntSetup();
    const restockSetup = createRestockSetup(itemsConfig);
    const manager = new SetupManager([huntSetup, restockSetup], { contexts: [context] });
    try {
      await manager.evaluate();

      expect(applied.some((strategy) => strategy instanceof RestockStrategy)).toBe(true);
      expect(applied.some((strategy) => strategy instanceof MonsterHuntStrategy)).toBe(false);
    } finally {
      manager.stop();
      context.stop();
    }
  });
});
