import type { ItemName, PingCompensatedCharacter } from 'alclient';
import { describe, expect, mock, test } from 'bun:test';

import { RegenStrategy } from '@/strategies/regen';

function createMockBot(options: {
  hp?: number;
  maxHp?: number;
  mp?: number;
  maxMp?: number;
  channeling?: boolean;
  ownedPotions?: ItemName[];
}) {
  const owned = new Set(options.ownedPotions);
  const usePotion = mock(async () => {});
  const regenHP = mock(async () => {});
  const regenMP = mock(async () => {});

  const bot = {
    G: {
      items: {
        hpot0: { gives: [['hp', 200]] },
        hpot1: { gives: [['hp', 400]] },
        hpotx: { gives: [['hp', 10_000]] },
        mpot0: { gives: [['mp', 300]] },
        mpot1: { gives: [['mp', 500]] },
        mpotx: { gives: [['mp', 10_000]] },
        snakeoil: { gives: [['hp', -100]] },
      },
      skills: {
        regen_hp: { output: 50 },
        regen_mp: { output: 100 },
      },
    },
    c: options.channeling ? { town: {} } : {},
    canUse: mock(() => true),
    getCooldown: mock(() => 0),
    hasItem: mock((name: ItemName) => owned.has(name)),
    hp: options.hp ?? 500,
    items: [],
    locateItem: mock((name: ItemName) => (owned.has(name) ? 7 : undefined)),
    max_hp: options.maxHp ?? 1000,
    max_mp: options.maxMp ?? 1000,
    mp: options.mp ?? 1000,
    regenHP,
    regenMP,
    usePotion,
  } as unknown as PingCompensatedCharacter;

  return { bot, regenHP, regenMP, usePotion };
}

describe('RegenStrategy', () => {
  test('only registers regen loop', () => {
    const strategy = new RegenStrategy();

    expect(Object.keys(strategy.loops)).toEqual(['regen']);
  });

  test('drinks best available HP potion', async () => {
    const { bot, regenHP, usePotion } = createMockBot({
      hp: 500,
      maxHp: 1000,
      mp: 1000,
      maxMp: 1000,
      ownedPotions: ['hpot1'],
    });
    const strategy = new RegenStrategy();

    await strategy.loops.regen!.fn(bot);

    expect(usePotion).toHaveBeenCalledWith(7);
    expect(regenHP).not.toHaveBeenCalled();
  });

  test('skips snakeoil and rare potions', async () => {
    const { bot, regenHP, usePotion } = createMockBot({
      hp: 500,
      maxHp: 1000,
      mp: 1000,
      maxMp: 1000,
      ownedPotions: ['hpotx', 'mpotx', 'snakeoil'],
    });
    const strategy = new RegenStrategy({ potionsToUse: ['hpotx', 'mpotx', 'snakeoil'] });

    await strategy.loops.regen!.fn(bot);

    expect(usePotion).not.toHaveBeenCalled();
    expect(regenHP).toHaveBeenCalledTimes(1);
  });

  test('uses regen skill while channeling', async () => {
    const { bot, regenHP, usePotion } = createMockBot({
      channeling: true,
      hp: 500,
      maxHp: 1000,
      mp: 1000,
      maxMp: 1000,
      ownedPotions: ['hpot1'],
    });
    const strategy = new RegenStrategy();

    await strategy.loops.regen!.fn(bot);

    expect(usePotion).not.toHaveBeenCalled();
    expect(regenHP).toHaveBeenCalledTimes(1);
  });
});
