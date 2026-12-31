import type { CharacterType, PingCompensatedCharacter, ServerIdentifier, ServerRegion } from 'alclient';
import { describe, expect, mock, test } from 'bun:test';

import { Context } from '@/context/context';
import { createAttackStrategy } from '@/setups/class_strategies';
import { SetupManager } from '@/setups/manager';
import { AttackStrategy } from '@/strategies/attack';
import { RangerAttackStrategy } from '@/strategies/ranger/attack';
import { type ClassStrategy, COMBAT_CLASSES, type Setup } from '@/types/setup';
import type { Strategy } from '@/types/strategy';

function createMockContext(
  id: string,
  ctype: CharacterType,
  region: ServerRegion = 'ASIA',
  identifier: ServerIdentifier = 'I',
) {
  const bot = {
    ctype,
    disconnect: mock(() => {}),
    id,
    ready: true,
    serverData: { name: identifier, region },
    socket: {
      off: mock(() => {}),
      on: mock(() => {}),
    },
  } as unknown as PingCompensatedCharacter;

  return new Context(bot, region, identifier);
}

function createTrackingStrategy(name: string) {
  const appliedTo = new Set<string>();
  const strategy: Strategy = {
    onApply: (bot) => {
      appliedTo.add(bot.id);
    },
    onRemove: (bot) => {
      appliedTo.delete(bot.id);
    },
  };
  return { appliedTo, name, strategy };
}

describe('SetupManager', () => {
  test('never combines bots from different servers into one multi-bot setup', async () => {
    const priestAsia = createMockContext('priestAsia', 'priest', 'ASIA', 'I');
    const warriorUs = createMockContext('warriorUs', 'warrior', 'US', 'I');
    const duoStrategy = createTrackingStrategy('duo');
    const soloStrategy = createTrackingStrategy('solo');

    const setups: Setup[] = [
      {
        configs: [
          { ctype: 'priest', strategies: [duoStrategy.strategy] },
          { ctype: 'warrior', strategies: [duoStrategy.strategy] },
        ],
        priority: 100,
      },
      {
        configs: [{ strategies: [soloStrategy.strategy] }],
        priority: 10,
      },
    ];

    const manager = new SetupManager(setups, { contexts: [priestAsia, warriorUs] });
    try {
      await manager.evaluate();

      expect(duoStrategy.appliedTo.size).toBe(0);
      expect(soloStrategy.appliedTo.has('priestAsia')).toBe(true);
      expect(soloStrategy.appliedTo.has('warriorUs')).toBe(true);
    } finally {
      manager.stop();
      priestAsia.stop();
      warriorUs.stop();
    }
  });

  test('does not assign setups with priority <= 0 and clears strategies when priority drops to 0', async () => {
    const bot = createMockContext('bot1', 'ranger');
    const zeroStrategy = createTrackingStrategy('zero');
    const negativeStrategy = createTrackingStrategy('negative');
    const dynamicStrategy = createTrackingStrategy('dynamic');
    let dynamicPriority = 10;

    const setups: Setup[] = [
      { configs: [{ strategies: [zeroStrategy.strategy] }], priority: 0 },
      { configs: [{ strategies: [negativeStrategy.strategy] }], priority: -5 },
      { configs: [{ strategies: [dynamicStrategy.strategy] }], priority: () => dynamicPriority },
    ];

    const manager = new SetupManager(setups, { contexts: [bot] });
    try {
      await manager.evaluate();
      expect(dynamicStrategy.appliedTo.has('bot1')).toBe(true);
      expect(zeroStrategy.appliedTo.size).toBe(0);
      expect(negativeStrategy.appliedTo.size).toBe(0);

      // Dropping dynamic priority to 0 removes the strategy instead of falling back to <= 0 setups
      dynamicPriority = 0;
      await manager.evaluate();
      expect(dynamicStrategy.appliedTo.size).toBe(0);
      expect(zeroStrategy.appliedTo.size).toBe(0);
      expect(negativeStrategy.appliedTo.size).toBe(0);
    } finally {
      manager.stop();
      bot.stop();
    }
  });

  test('keeps a bot on its current setup when another setup ties on priority and slot count', async () => {
    const bot = createMockContext('bot1', 'warrior');
    const strategyA = createTrackingStrategy('A');
    const strategyB = createTrackingStrategy('B');
    let priorityA = 5;
    const priorityB = 10;

    // Setup A is listed before Setup B
    const setups: Setup[] = [
      { configs: [{ strategies: [strategyA.strategy] }], priority: () => priorityA },
      { configs: [{ strategies: [strategyB.strategy] }], priority: priorityB },
    ];

    const manager = new SetupManager(setups, { contexts: [bot] });
    try {
      await manager.evaluate();
      expect(strategyB.appliedTo.has('bot1')).toBe(true);

      // Even though A is listed first, tying B keeps bot1 on B
      priorityA = 10;
      await manager.evaluate();
      expect(strategyB.appliedTo.has('bot1')).toBe(true);
      expect(strategyA.appliedTo.size).toBe(0);

      // Strictly higher priority still switches to A
      priorityA = 11;
      await manager.evaluate();
      expect(strategyA.appliedTo.has('bot1')).toBe(true);
      expect(strategyB.appliedTo.size).toBe(0);
    } finally {
      manager.stop();
      bot.stop();
    }
  });

  test('preserves slot assignments inside a multi-bot setup even when context order changes', async () => {
    const bot1 = createMockContext('bot1', 'mage');
    const bot2 = createMockContext('bot2', 'mage');
    const spot1 = createTrackingStrategy('spot1');
    const spot2 = createTrackingStrategy('spot2');

    const setups: Setup[] = [
      {
        configs: [{ strategies: [spot1.strategy] }, { strategies: [spot2.strategy] }],
        priority: 10,
      },
    ];

    const contexts = [bot1, bot2];
    const manager = new SetupManager(setups, { contexts });
    try {
      await manager.evaluate();
      expect(spot1.appliedTo.has('bot1')).toBe(true);
      expect(spot2.appliedTo.has('bot2')).toBe(true);

      // Reverse input order; bots should keep their existing spots instead of swapping
      contexts.reverse();
      await manager.evaluate();
      expect(spot1.appliedTo.has('bot1')).toBe(true);
      expect(spot2.appliedTo.has('bot2')).toBe(true);
    } finally {
      manager.stop();
      bot1.stop();
      bot2.stop();
    }
  });

  test('picks class strategy for each bot', async () => {
    const ranger = createMockContext('ranger1', 'ranger');
    const warrior = createMockContext('warrior1', 'warrior');
    const createdByClass = new Map<CharacterType, ClassStrategy>();

    const setups: Setup[] = [
      {
        configs: [
          {
            ctype: COMBAT_CLASSES,
            strategies: (ctype) => {
              const attack = createAttackStrategy(ctype, { type: 'bee' });
              // Save each built attack strategy so we can verify its class below
              createdByClass.set(ctype, attack);
              return [attack];
            },
          },
        ],
        priority: 10,
      },
    ];

    const manager = new SetupManager(setups, { contexts: [ranger, warrior] });
    try {
      await manager.evaluate();

      expect(createdByClass.get('ranger')).toBeInstanceOf(RangerAttackStrategy);
      expect(createdByClass.get('warrior')).toBeInstanceOf(AttackStrategy);
      expect(createdByClass.get('warrior')).not.toBeInstanceOf(RangerAttackStrategy);
    } finally {
      manager.stop();
      ranger.stop();
      warrior.stop();
    }
  });

  test('reuses cached strategies across ticks', async () => {
    const ranger = createMockContext('ranger1', 'ranger');
    let buildCalls = 0;
    let applyCalls = 0;
    let removeCalls = 0;

    const setups: Setup[] = [
      {
        configs: [
          {
            ctype: COMBAT_CLASSES,
            strategies: () => {
              buildCalls += 1;
              return [
                {
                  onApply: () => {
                    applyCalls += 1;
                  },
                  onRemove: () => {
                    removeCalls += 1;
                  },
                },
              ];
            },
          },
        ],
        priority: 10,
      },
    ];

    const manager = new SetupManager(setups, { contexts: [ranger] });
    try {
      await manager.evaluate();
      await manager.evaluate();

      expect(buildCalls).toBe(1);
      expect(applyCalls).toBe(1);
      expect(removeCalls).toBe(0);
    } finally {
      manager.stop();
      ranger.stop();
    }
  });
});
