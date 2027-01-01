import type { GMonster, MonsterName, PingCompensatedCharacter } from 'alclient';
import { describe, expect, test } from 'bun:test';

import { generateMonsterSetups, type MonsterGeneratorGData } from '@/setups/monsters/generate';
import { ImprovedMoveStrategy } from '@/strategies/move/improved';
import { KiteMoveStrategy } from '@/strategies/move/kite';
import type { Setup } from '@/types/setup';

function createMockGData(
  monsters: Partial<Record<MonsterName, Partial<GMonster>>>,
  maps: Record<string, { ignore?: boolean; instance?: boolean; monsters: { type: MonsterName }[] }>,
): MonsterGeneratorGData {
  return { maps, monsters } as unknown as MonsterGeneratorGData;
}

function createMockBot(
  gData: MonsterGeneratorGData,
  stats: {
    armor?: number;
    resistance?: number;
    max_hp?: number;
    range?: number;
    speed?: number;
    damage_type?: 'magical' | 'physical' | 'pure';
  },
): PingCompensatedCharacter {
  return {
    G: gData,
    armor: stats.armor ?? 200,
    damage_type: stats.damage_type ?? 'physical',
    max_hp: stats.max_hp ?? 2500,
    range: stats.range ?? 180,
    resistance: stats.resistance ?? 200,
    speed: stats.speed ?? 65,
  } as unknown as PingCompensatedCharacter;
}

function matchesSetup(setup: Setup, bot: PingCompensatedCharacter): boolean {
  const slot = setup.configs[0];
  return !slot?.require || slot.require(bot as never);
}

describe('generateMonsterSetups', () => {
  test('skips instance, special, ability, and zero-XP monsters', () => {
    const gData = createMockGData(
      {
        bee: { attack: 16, damage_type: 'physical', frequency: 0.5, range: 20, speed: 12, xp: 100 },
        fireroamer: {
          abilities: { burn: { attr0: 1, unlimited: true } },
          attack: 100,
          damage_type: 'magical',
          frequency: 0.8,
          range: 80,
          speed: 20,
          xp: 1000,
        },
        kitty1: { attack: 5, damage_type: 'physical', frequency: 0.4, range: 15, speed: 12, xp: -500 },
        phoenix: { attack: 125, damage_type: 'physical', frequency: 1, range: 120, speed: 50, xp: 10_000 },
        spider: { attack: 80, damage_type: 'physical', frequency: 1, range: 32, speed: 24, xp: 1000 },
      },
      {
        crypt: { instance: true, monsters: [{ type: 'spider' }] },
        main: {
          monsters: [{ type: 'bee' }, { type: 'fireroamer' }, { type: 'kitty1' }, { type: 'phoenix' }],
        },
      },
    );

    const setups = generateMonsterSetups(gData);
    const names = setups.map((setup) => setup.name);

    expect(names).toEqual(['bee', 'bee (kite)']);
  });

  test('picks tank setup for tankable bots and kite setup for ranged bots', () => {
    const gData = createMockGData(
      {
        boar: {
          attack: 240,
          charge: 40,
          damage_type: 'physical',
          frequency: 0.7,
          hp: 12_000,
          range: 24,
          speed: 20,
          xp: 5000,
        },
      },
      {
        winterland: { monsters: [{ type: 'boar' }] },
      },
    );
    const setups = generateMonsterSetups(gData);
    const tankSetup = setups.find((setup) => setup.name === 'boar')!;
    const kiteSetup = setups.find((setup) => setup.name === 'boar (kite)')!;

    const warrior = createMockBot(gData, { armor: 400, max_hp: 4500, range: 50, speed: 65 });
    const ranger = createMockBot(gData, { armor: 150, max_hp: 2500, range: 180, speed: 65 });

    // Warrior tanks boar; ranger cannot tank it so it uses the kite setup instead
    expect(matchesSetup(tankSetup, warrior)).toBe(true);
    expect(matchesSetup(kiteSetup, warrior)).toBe(false);
    expect(matchesSetup(tankSetup, ranger)).toBe(false);
    expect(matchesSetup(kiteSetup, ranger)).toBe(true);

    // Confirm tank uses ImprovedMoveStrategy and kite uses KiteMoveStrategy
    const tankStrategies = (tankSetup.configs[0]!.strategies as (ctype: 'warrior') => unknown[])('warrior');
    const kiteStrategies = (kiteSetup.configs[0]!.strategies as (ctype: 'ranger') => unknown[])('ranger');
    expect(tankStrategies.some((strategy) => strategy instanceof ImprovedMoveStrategy)).toBe(true);
    expect(kiteStrategies.some((strategy) => strategy instanceof KiteMoveStrategy)).toBe(true);
  });

  test('enables auto-spread only for lower-HP monsters', () => {
    const gData = createMockGData(
      {
        bat: { attack: 40, damage_type: 'physical', frequency: 0.5, hp: 9600, range: 35, speed: 24, xp: 1000 },
        bee: { attack: 16, damage_type: 'physical', frequency: 0.5, hp: 300, range: 20, speed: 12, xp: 100 },
      },
      {
        cave: { monsters: [{ type: 'bat' }] },
        main: { monsters: [{ type: 'bee' }] },
      },
    );

    const setups = generateMonsterSetups(gData);
    const beeSetup = setups.find((setup) => setup.name === 'bee')!;
    const batSetup = setups.find((setup) => setup.name === 'bat')!;

    const beeStrategies = (beeSetup.configs[0]!.strategies as (ctype: 'warrior') => unknown[])('warrior');
    const batStrategies = (batSetup.configs[0]!.strategies as (ctype: 'warrior') => unknown[])('warrior');
    const beeMove = beeStrategies.find((strategy) => strategy instanceof ImprovedMoveStrategy);
    const batMove = batStrategies.find((strategy) => strategy instanceof ImprovedMoveStrategy);

    expect(beeMove?.spread).toBe('auto');
    expect(batMove?.spread).toBe(false);
  });

  test('enforces dreturn and reflection guards automatically', () => {
    const gData = createMockGData(
      {
        iceroamer: {
          attack: 120,
          damage_type: 'magical',
          frequency: 0.7,
          range: 100,
          reflection: 8,
          speed: 20,
          xp: 1000,
        },
        porcupine: {
          attack: 16,
          damage_type: 'physical',
          dreturn: 4800,
          frequency: 0.5,
          range: 20,
          speed: 10,
          xp: 1000,
        },
      },
      {
        main: { monsters: [{ type: 'iceroamer' }, { type: 'porcupine' }] },
      },
    );
    const setups = generateMonsterSetups(gData);
    const porcupineSetup = setups.find((setup) => setup.name === 'porcupine')!;
    const iceroamerSetup = setups.find((setup) => setup.name === 'iceroamer')!;

    const meleeWarrior = createMockBot(gData, { damage_type: 'physical', range: 50 });
    const ranger = createMockBot(gData, { damage_type: 'physical', range: 180 });
    const mage = createMockBot(gData, { damage_type: 'magical', range: 180 });

    expect(matchesSetup(porcupineSetup, meleeWarrior)).toBe(false);
    expect(matchesSetup(porcupineSetup, ranger)).toBe(true);
    expect(matchesSetup(porcupineSetup, mage)).toBe(true);

    expect(matchesSetup(iceroamerSetup, mage)).toBe(false);
    expect(matchesSetup(iceroamerSetup, ranger)).toBe(true);
  });

  test('blocks physical bots when monster evasion is 95 or higher', () => {
    const gData = createMockGData(
      {
        frog: { attack: 24, damage_type: 'physical', evasion: 99, frequency: 0.5, range: 15, speed: 10, xp: 100 },
        ghost: { attack: 20, damage_type: 'magical', evasion: 80, frequency: 0.5, range: 20, speed: 10, xp: 100 },
      },
      {
        main: { monsters: [{ type: 'frog' }, { type: 'ghost' }] },
      },
    );
    const setups = generateMonsterSetups(gData);
    const frogSetup = setups.find((setup) => setup.name === 'frog')!;
    const ghostSetup = setups.find((setup) => setup.name === 'ghost')!;

    const ranger = createMockBot(gData, { damage_type: 'physical', range: 180 });
    const mage = createMockBot(gData, { damage_type: 'magical', range: 180 });

    expect(matchesSetup(frogSetup, ranger)).toBe(false);
    expect(matchesSetup(frogSetup, mage)).toBe(true);
    expect(matchesSetup(ghostSetup, ranger)).toBe(true);
  });

  test('replaces generated setups by default unless keepGenerated is true', () => {
    const gData = createMockGData(
      {
        bee: { attack: 16, damage_type: 'physical', frequency: 0.5, range: 20, speed: 12, xp: 100 },
        crab: { attack: 24, damage_type: 'physical', frequency: 0.4, range: 15, speed: 6, xp: 100 },
      },
      {
        main: { monsters: [{ type: 'bee' }, { type: 'crab' }] },
      },
    );

    const setups = generateMonsterSetups(gData, [
      { monsters: ['bee'], setups: [{ configs: [], name: 'custom-bee', priority: 10 }] },
      { keepGenerated: true, monsters: ['crab'], setups: [{ configs: [], name: 'custom-crab', priority: 10 }] },
    ]);
    const names = setups.map((setup) => setup.name);

    expect(names).toContain('custom-bee');
    expect(names).not.toContain('bee');
    expect(names).toContain('custom-crab');
    expect(names).toContain('crab');
  });
});
