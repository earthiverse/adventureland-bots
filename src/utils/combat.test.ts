import type { GMonster, MonsterName } from 'alclient';
import { describe, expect, test } from 'bun:test';

import {
  canAvoidDreturn,
  canAvoidReflection,
  canKite,
  canSurviveKiteHit,
  canTankMonster,
  type TankCheckBot,
} from '@/utils/combat';

function createTankBot(
  monsters: Partial<Record<MonsterName, Partial<GMonster>>>,
  stats: { armor?: number; resistance?: number; max_hp?: number } = {},
): TankCheckBot {
  return {
    G: { monsters },
    armor: stats.armor ?? 200,
    max_hp: stats.max_hp ?? 2500,
    resistance: stats.resistance ?? 200,
  } as unknown as TankCheckBot;
}

describe('canAvoidDreturn', () => {
  test('allows magical and pure attackers at any range', () => {
    expect(canAvoidDreturn({ damage_type: 'magical', range: 20 })).toBe(true);
    expect(canAvoidDreturn({ damage_type: 'pure', range: 20 })).toBe(true);
  });

  test('allows physical attackers at range >= 75', () => {
    expect(canAvoidDreturn({ damage_type: 'physical', range: 75 })).toBe(true);
    expect(canAvoidDreturn({ damage_type: 'physical', range: 74 })).toBe(false);
  });
});

describe('canAvoidReflection', () => {
  test('blocks magical attackers', () => {
    expect(canAvoidReflection({ damage_type: 'magical' })).toBe(false);
    expect(canAvoidReflection({ damage_type: 'physical' })).toBe(true);
    expect(canAvoidReflection({ damage_type: 'pure' })).toBe(true);
  });
});

describe('canTankMonster', () => {
  test('allows zero-attack training targets', () => {
    const bot = createTankBot({ target_a500: { attack: 0, damage_type: 'physical', frequency: 0.1 } });

    expect(canTankMonster(bot, 'target_a500')).toBe(true);
  });

  test('allows low-DPS monsters within HP and potion budget', () => {
    const bot = createTankBot({ bee: { attack: 16, damage_type: 'physical', frequency: 0.5 } });

    expect(canTankMonster(bot, 'bee')).toBe(true);
  });

  test('rejects high-DPS monsters above potion sustain', () => {
    const bot = createTankBot({ bigbird: { attack: 480, damage_type: 'physical', frequency: 0.8 } });

    expect(canTankMonster(bot, 'bigbird')).toBe(false);
  });

  test('rejects burst hits exceeding one quarter of max HP', () => {
    // Low frequency keeps DPS low, but a 400 pure hit on 1000 max HP is still unsafe to tank
    const bot = createTankBot({ crabx: { attack: 400, damage_type: 'pure', frequency: 0.2 } }, { max_hp: 1000 });

    expect(canTankMonster(bot, 'crabx')).toBe(false);
  });
});

describe('canSurviveKiteHit', () => {
  test('rejects monsters that can two-shot the bot', () => {
    const bot = createTankBot({ kobold: { attack: 1400, damage_type: 'pure' } }, { max_hp: 2000 });

    expect(canSurviveKiteHit(bot, 'kobold')).toBe(false);
  });
});

describe('canKite', () => {
  test('requires outranging and outrunning charge speed', () => {
    const bot = {
      G: {
        monsters: {
          bigbird: { charge: 52, range: 20, speed: 24 },
          wolf: { charge: 152, range: 20, speed: 24 },
        },
      },
      range: 180,
      speed: 65,
    } as unknown as Parameters<typeof canKite>[0];

    expect(canKite(bot, 'bigbird')).toBe(true);
    expect(canKite(bot, 'wolf')).toBe(false);
  });
});
