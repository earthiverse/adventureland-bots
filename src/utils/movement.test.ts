import type { Entity, IPosition, MonsterName, PingCompensatedCharacter, Warrior } from 'alclient';
import { describe, expect, mock, test } from 'bun:test';

import {
  clipSegmentToAttackRange,
  findApproachPoint,
  findOffscreenTargetPosition,
  getHitboxDistanceAt,
  getSafeAttackRange,
  offsetPositionForParty,
  predictTargetPosition,
  shouldPreMoveWhileAttacking,
  shouldSendDirectMove,
  shouldSpreadForTargets,
  sortTargetsByPriority,
  tryWarriorCharge,
  tryWarriorDash,
} from '@/utils/movement';

const BOT_HITBOX = { height: 34, map: 'main' as const, width: 26, x: 0, y: 0 };
const MONSTER_HITBOX = { height: 30, map: 'main' as const, width: 28, x: 0, y: 0 };

describe('getSafeAttackRange', () => {
  test('subtracts default buffer on long range', () => {
    expect(getSafeAttackRange(200)).toBe(185);
  });

  test('caps buffer at 25 percent on melee range', () => {
    expect(getSafeAttackRange(40)).toBe(30);
  });

  test('enforces minimum range of 10', () => {
    expect(getSafeAttackRange(10)).toBe(10);
  });
});

describe('predictTargetPosition', () => {
  test('returns current spot when stationary', () => {
    const pos = predictTargetPosition({ map: 'main', moving: false, speed: 40, x: 10, y: 20 });
    expect(pos).toEqual({ map: 'main', x: 10, y: 20 });
  });

  test('leads along movement direction clamped to destination', () => {
    const pos = predictTargetPosition(
      { going_x: 100, going_y: 0, map: 'main', moving: true, speed: 40, x: 0, y: 0 },
      0.5,
      () => true,
    );
    expect(pos).toEqual({ map: 'main', x: 20, y: 0 });

    // Does not overshoot going_x when remaining distance is shorter than lead distance
    const clamped = predictTargetPosition(
      { going_x: 10, going_y: 0, map: 'main', moving: true, speed: 100, x: 0, y: 0 },
      0.5,
      () => true,
    );
    expect(clamped).toEqual({ map: 'main', x: 10, y: 0 });
  });

  test('falls back to current spot when predicted tile is unstandable', () => {
    const pos = predictTargetPosition(
      { going_x: 100, going_y: 0, map: 'main', moving: true, speed: 40, x: 0, y: 0 },
      0.5,
      () => false,
    );
    expect(pos).toEqual({ map: 'main', x: 0, y: 0 });
  });
});

describe('findApproachPoint', () => {
  test('stops at exact hitbox safe range instead of monster center', () => {
    const bot = { ...BOT_HITBOX, x: 300, y: 0 };
    const target = { ...MONSTER_HITBOX, x: 0, y: 0 };
    const point = findApproachPoint(bot, target, target, 165);

    const dist = getHitboxDistanceAt(bot, point, target);
    expect(dist).toBeLessThanOrEqual(165);
    expect(dist).toBeGreaterThanOrEqual(164);
    expect(point.x).toBeGreaterThan(165);
  });
});

describe('clipSegmentToAttackRange', () => {
  test('advances past target to far edge of attack range', () => {
    const bot = { ...BOT_HITBOX, x: -50, y: 0 };
    const anchor = { ...MONSTER_HITBOX, x: 0, y: 0 };
    const goal: IPosition = { map: 'main', x: 400, y: 0 };

    const clipped = clipSegmentToAttackRange(bot, anchor, goal, 165);

    expect(clipped).toBeDefined();
    expect(clipped!.x).toBeGreaterThan(0);
    const dist = getHitboxDistanceAt(bot, clipped!, anchor);
    expect(dist).toBeLessThanOrEqual(165);
    expect(dist).toBeGreaterThanOrEqual(164);
  });

  test('returns goal directly when entire step stays in range', () => {
    const bot = { ...BOT_HITBOX, x: 0, y: 0 };
    const anchor = { ...MONSTER_HITBOX, x: 20, y: 0 };
    const goal: IPosition = { map: 'main', x: 80, y: 0 };

    const clipped = clipSegmentToAttackRange(bot, anchor, goal, 165);

    expect(clipped).toEqual({ map: 'main', x: 80, y: 0 });
  });

  test('returns undefined when moving further away from boundary', () => {
    const bot = { ...BOT_HITBOX, x: 220, y: 0 };
    const anchor = { ...MONSTER_HITBOX, x: 0, y: 0 };
    const goal: IPosition = { map: 'main', x: 400, y: 0 };

    expect(clipSegmentToAttackRange(bot, anchor, goal, 165)).toBeUndefined();
  });
});

describe('shouldSendDirectMove', () => {
  test('skips move when already within deadband of destination', () => {
    const bot = { going_x: 0, going_y: 0, moving: false, smartMoving: undefined, x: 0, y: 0 };
    expect(shouldSendDirectMove(bot, { x: 8, y: 0 }, 20)).toBe(false);
    expect(shouldSendDirectMove(bot, { x: 30, y: 0 }, 20)).toBe(true);
  });

  test('skips move when already gliding toward nearly the same spot', () => {
    const bot = { going_x: 100, going_y: 0, moving: true, smartMoving: undefined, x: 0, y: 0 };
    expect(shouldSendDirectMove(bot, { x: 110, y: 0 }, 20)).toBe(false);
    expect(shouldSendDirectMove(bot, { x: 130, y: 0 }, 20)).toBe(true);
  });
});

describe('offsetPositionForParty', () => {
  test('keeps party leader at center position', () => {
    const bot = {
      id: 'Warzair',
      party: 'Warzair',
      partyData: { list: ['Warzair', 'Magzair', 'Ranzair'] },
      players: new Map(),
    };
    const pos = offsetPositionForParty({ map: 'main', x: 100, y: 200 }, bot, 20, () => true);
    expect(pos).toEqual({ map: 'main', x: 100, y: 200 });
  });

  test('gives party members distinct walkable spiral spots', () => {
    const partyData = { list: ['Warzair', 'Magzair', 'Ranzair'] };
    const mag = offsetPositionForParty(
      { map: 'main', x: 100, y: 200 },
      { id: 'Magzair', party: 'Warzair', partyData, players: new Map() },
      20,
      () => true,
    );
    const ran = offsetPositionForParty(
      { map: 'main', x: 100, y: 200 },
      { id: 'Ranzair', party: 'Warzair', partyData, players: new Map() },
      20,
      () => true,
    );

    expect(mag).not.toEqual({ map: 'main', x: 100, y: 200 });
    expect(ran).not.toEqual(mag);
  });

  test('falls back to center when all spiral spots are blocked', () => {
    const bot = {
      id: 'Magzair',
      party: 'Warzair',
      partyData: { list: ['Warzair', 'Magzair'] },
      players: new Map(),
    };
    const pos = offsetPositionForParty({ map: 'main', x: 100, y: 200 }, bot, 20, () => false);
    expect(pos).toEqual({ map: 'main', x: 100, y: 200 });
  });
});

describe('shouldSpreadForTargets', () => {
  test('checks killable hit threshold in auto mode', () => {
    const bot = { attack: 500 };
    // Auto-spread allows up to 4 hits (500 * 4 = 2000)
    expect(shouldSpreadForTargets('auto', bot, { max_hp: 2000 })).toBe(true);
    expect(shouldSpreadForTargets('auto', bot, { max_hp: 2001 })).toBe(false);
    expect(shouldSpreadForTargets(true, bot, { max_hp: 50_000 })).toBe(true);
    expect(shouldSpreadForTargets(false, bot, { max_hp: 100 })).toBe(false);
  });
});

describe('sortTargetsByPriority', () => {
  test('orders by typeList priority before distance', () => {
    const bot: IPosition = { map: 'main', x: 0, y: 0 };
    const targets: (IPosition & { id: string; type: MonsterName })[] = [
      { id: 'near-snake', map: 'main', type: 'snake', x: 10, y: 0 },
      { id: 'far-osnake', map: 'main', type: 'osnake', x: 200, y: 0 },
    ];

    const sorted = sortTargetsByPriority(bot, targets, ['osnake', 'snake']);
    expect(sorted.map((t) => t.id)).toEqual(['far-osnake', 'near-snake']);
  });

  test('ranks walkable targets ahead of walled targets when spreading', () => {
    const bot: IPosition = { map: 'cave', x: 0, y: 0 };
    const friend: IPosition = { map: 'cave', x: 10, y: 0 };
    const targets: (IPosition & { id: string; type: MonsterName })[] = [
      { id: 'other-room', map: 'cave', type: 'bat', x: 300, y: 0 },
      { id: 'same-room', map: 'cave', type: 'bat', x: 50, y: 0 },
    ];

    // Other-room bat is far from friend but blocked by a wall
    const sorted = sortTargetsByPriority(bot, targets, ['bat'], {
      canWalkPath: (_from, to) => to.x < 100,
      friends: [friend],
      spread: true,
    });
    expect(sorted.map((t) => t.id)).toEqual(['same-room', 'other-room']);
  });

  test('orders claimed targets by closest distance when bot is closest to multiple', () => {
    const bot: IPosition = { map: 'main', x: 0, y: 0 };
    const friend: IPosition = { map: 'main', x: 500, y: 0 };
    const targets: (IPosition & { id: string; type: MonsterName })[] = [
      { id: 'farther-claim', map: 'main', type: 'bee', x: 120, y: 0 },
      { id: 'closer-claim', map: 'main', type: 'bee', x: 40, y: 0 },
    ];

    const sorted = sortTargetsByPriority(bot, targets, ['bee'], {
      canWalkPath: () => true,
      friends: [friend],
      spread: true,
    });
    expect(sorted.map((t) => t.id)).toEqual(['closer-claim', 'farther-claim']);
  });
});

describe('shouldPreMoveWhileAttacking', () => {
  const ranger = {
    G: { skills: { '3shot': { level: 60 } } },
    attack: 450,
    ctype: 'ranger' as const,
    frequency: 1.4,
    id: 'Ranzair',
    level: 75,
  } as unknown as PingCompensatedCharacter;

  const warrior = {
    G: { skills: {} },
    attack: 600,
    ctype: 'warrior' as const,
    frequency: 1.1,
    id: 'Warzair',
    level: 75,
  } as unknown as PingCompensatedCharacter;

  test('holds position when Ranger has 3 or more targets in range', () => {
    const target = { hp: 300, range: 20, target: 'Ranzair' } as unknown as Entity;
    expect(shouldPreMoveWhileAttacking(ranger, target, 3)).toBe(false);
    expect(shouldPreMoveWhileAttacking(ranger, target, 2)).toBe(true);
  });

  test('holds position on high-HP melee target chasing the bot', () => {
    const fullHpBat = { hp: 9600, range: 35, target: 'Warzair' } as unknown as Entity;
    const dyingBat = { hp: 1000, range: 35, target: 'Warzair' } as unknown as Entity;
    const rangedMob = { hp: 6400, range: 280, target: 'Warzair' } as unknown as Entity;

    expect(shouldPreMoveWhileAttacking(warrior, fullHpBat, 1)).toBe(false);
    expect(shouldPreMoveWhileAttacking(warrior, dyingBat, 1)).toBe(true);
    expect(shouldPreMoveWhileAttacking(warrior, rangedMob, 1)).toBe(true);
  });
});

describe('findOffscreenTargetPosition', () => {
  test('finds target visible to same-server teammate', () => {
    const bot = {
      S: {},
      id: 'Warzair',
      in: 'main',
      map: 'main' as const,
      serverData: { name: 'I' as const, region: 'ASIA' as const },
      x: 0,
      y: 0,
    };
    const teammate = {
      getEntities: () => [{ in: 'main', map: 'main', type: 'phoenix', x: 500, y: 100 }],
      id: 'Magzair',
      ready: true,
      serverData: { name: 'I' as const, region: 'ASIA' as const },
    } as unknown as PingCompensatedCharacter;

    const pos = findOffscreenTargetPosition(bot, ['phoenix'], { bots: [teammate] });
    expect(pos).toEqual({ in: 'main', map: 'main', x: 500, y: 100 });
  });

  test('falls back to live bot.S coordinates', () => {
    const bot = {
      S: { phoenix: { hp: 100_000, live: true as const, map: 'halloween' as const, max_hp: 160_000, x: -50, y: 40 } },
      id: 'Warzair',
      in: 'main',
      map: 'main' as const,
      serverData: { name: 'I' as const, region: 'ASIA' as const },
      x: 0,
      y: 0,
    };

    const pos = findOffscreenTargetPosition(bot, ['phoenix'], { bots: [] });
    expect(pos).toEqual({ map: 'halloween', x: -50, y: 40 });
  });
});

describe('warrior mobility helpers', () => {
  test('dashes within server distance limits and respects MP reserve', async () => {
    const dash = mock(() => Promise.resolve());
    const warrior = {
      G: { skills: { dash: { mp: 120 } } },
      canUse: () => true,
      ctype: 'warrior',
      dash,
      map: 'main',
      max_mp: 1000,
      mp: 700,
      s: {},
      x: 0,
      y: 0,
    } as unknown as Warrior;

    const didDash = await tryWarriorDash(warrior, { map: 'main', x: 100, y: 0 }, 37.5, 100, () => true);

    expect(didDash).toBe(true);
    expect(dash).toHaveBeenCalledTimes(1);
    const [dest] = dash.mock.calls[0] as unknown as [IPosition];
    expect(dest.x).toBeCloseTo(49.9, 1);

    // Skips dash when MP would drop below reserve + cost
    warrior.mp = 200;
    const lowMpDash = await tryWarriorDash(warrior, { map: 'main', x: 100, y: 0 }, 37.5, 100, () => true);
    expect(lowMpDash).toBe(false);
  });

  test('triggers charge only on longer walks or map changes', () => {
    const charge = mock(() => Promise.resolve());
    const warrior = {
      canUse: () => true,
      charge,
      ctype: 'warrior',
      map: 'main',
      range: 50,
      s: {},
      x: 0,
      y: 0,
    } as unknown as Warrior;

    expect(tryWarriorCharge(warrior, { map: 'main', x: 80, y: 0 })).toBe(false);
    expect(tryWarriorCharge(warrior, { map: 'main', x: 200, y: 0 })).toBe(true);
    expect(charge).toHaveBeenCalledTimes(1);
  });
});
