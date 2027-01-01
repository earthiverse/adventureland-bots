import {
  type Entity,
  type IPosition,
  Pathfinder,
  type PingCompensatedCharacter,
  type Player,
  type Warrior,
} from 'alclient';
import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';

import { ImprovedMoveStrategy } from '@/strategies/move/improved';

function createMockEntity(overrides: Partial<Entity> = {}): Entity {
  return {
    going_x: overrides.x ?? 0,
    going_y: overrides.y ?? 0,
    height: 30,
    hp: 500,
    id: 'mob1',
    in: 'main',
    map: 'main',
    max_hp: 500,
    moving: false,
    range: 20,
    speed: 12,
    type: 'bee',
    width: 26,
    x: 0,
    y: 0,
    ...overrides,
  } as unknown as Entity;
}

function createMockBot(overrides: Partial<PingCompensatedCharacter> = {}): PingCompensatedCharacter {
  return {
    G: {
      maps: { halloween: {}, main: {} },
      skills: { '3shot': { level: 60 }, dash: { mp: 120 } },
    },
    S: {},
    attack: 500,
    canUse: () => false,
    ctype: 'mage',
    frequency: 1.2,
    getEntities: () => [],
    getEntity: () => {},
    getPlayer: () => {},
    getPlayers: () => [],
    going_x: 0,
    going_y: 0,
    height: 34,
    hp: 2000,
    id: 'Magzair',
    in: 'main',
    isDisabled: () => false,
    level: 75,
    map: 'main',
    max_hp: 2000,
    max_mp: 2000,
    move: mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 })),
    moving: false,
    mp: 2000,
    party: 'Warzair',
    partyData: { list: ['Warzair', 'Magzair', 'Ranzair'] },
    players: new Map(),
    range: 180,
    ready: true,
    s: {},
    serverData: { name: 'I', region: 'ASIA' },
    smartMove: mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 })),
    smartMoving: undefined,
    speed: 65,
    stopSmartMove: mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 })),
    targets: 0,
    width: 26,
    x: 0,
    y: 0,
    ...overrides,
  } as unknown as PingCompensatedCharacter;
}

describe('ImprovedMoveStrategy', () => {
  afterEach(() => {
    mock.restore();
  });

  test('rejects out-of-range healMoveHpRatio values', () => {
    expect(() => new ImprovedMoveStrategy({ healMoveHpRatio: 0 })).toThrow();
    expect(() => new ImprovedMoveStrategy({ healMoveHpRatio: 1 })).toThrow();
    expect(() => new ImprovedMoveStrategy({ healMoveHpRatio: false })).not.toThrow();
  });

  test('skips moving while disabled or dashing', async () => {
    const strategy = new ImprovedMoveStrategy({ type: 'bee' });
    const move = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 }));

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);

    const disabledBot = createMockBot({ isDisabled: () => true, move });
    await strategy.loops.move?.fn(disabledBot);

    const dashingBot = createMockBot({ move, moving: true, s: { dash: { ms: 500 } } });
    await strategy.loops.move?.fn(dashingBot);

    expect(move).not.toHaveBeenCalled();
  });

  test('moves low-HP bot toward party Priest unless disabled', async () => {
    const priest = {
      ctype: 'priest',
      height: 34,
      id: 'Prizair',
      map: 'main',
      range: 150,
      width: 26,
      x: 300,
      y: 0,
    } as unknown as Player;
    const move = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 150, y: 0 }));
    const bot = createMockBot({
      getEntities: () => [createMockEntity({ x: -300, y: 0 })],
      getPlayer: () => priest,
      hp: 800,
      max_hp: 2000,
      move,
    });

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(true);

    // Enabled by default: steps east toward the Priest instead of west toward the mob
    const enabledStrategy = new ImprovedMoveStrategy({ type: 'bee' });
    await enabledStrategy.loops.move?.fn(bot);

    expect(move).toHaveBeenCalledTimes(1);
    const [healX] = move.mock.calls[0] as unknown as [number, number];
    expect(healX).toBeGreaterThan(0);

    // Disabled via healMoveHpRatio: false: moves west toward the monster instead
    move.mockClear();
    const disabledStrategy = new ImprovedMoveStrategy({ healMoveHpRatio: false, type: 'bee' });
    await disabledStrategy.loops.move?.fn(bot);

    expect(move).toHaveBeenCalledTimes(1);
    const [mobX] = move.mock.calls[0] as unknown as [number, number];
    expect(mobX).toBeLessThan(0);
  });

  test('uses direct move on open path and stops at hitbox safe range', async () => {
    const strategy = new ImprovedMoveStrategy({ type: 'bee' });
    const move = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 100, y: 0 }));
    const stopSmartMove = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 }));
    const target = createMockEntity({ x: 300, y: 0 });
    const bot = createMockBot({
      getEntities: () => [target],
      move,
      range: 180,
      smartMoving: { map: 'main', x: 500, y: 0 },
      stopSmartMove,
    });

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(true);

    await strategy.loops.move?.fn(bot);

    expect(stopSmartMove).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledTimes(1);
    const [destX] = move.mock.calls[0] as unknown as [number, number];
    expect(destX).toBeGreaterThan(50);
    expect(destX).toBeLessThan(200);
  });

  test('uses same-map smartMove around walls and skips duplicate calls', async () => {
    const strategy = new ImprovedMoveStrategy({ type: 'bat' });
    const smartMove = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 300, y: 0 }));
    const target = createMockEntity({ type: 'bat', x: 300, y: 0 });
    const bot = createMockBot({
      getEntities: () => [target],
      smartMove,
    });

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(false);

    await strategy.loops.move?.fn(bot);

    expect(smartMove).toHaveBeenCalledTimes(1);
    const [, options] = smartMove.mock.calls[0] as unknown as [
      unknown,
      { avoidMaps?: string[]; avoidTownWarps?: boolean },
    ];
    expect(options.avoidTownWarps).toBe(true);
    expect(options.avoidMaps).toEqual(['halloween']);

    // Skip restarting smartMove when already heading near the same target
    bot.smartMoving = { map: 'main', x: 305, y: 0 };
    await strategy.loops.move?.fn(bot);
    expect(smartMove).toHaveBeenCalledTimes(1);
  });

  test('uses Warrior dash and charge without cancelling the dash with move', async () => {
    const strategy = new ImprovedMoveStrategy({ type: 'arcticbee' });
    const dash = mock(() => Promise.resolve());
    const charge = mock(() => Promise.resolve());
    const move = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 }));
    const target = createMockEntity({ type: 'arcticbee', x: 200, y: 0 });
    const warrior = createMockBot({
      canUse: () => true,
      charge,
      ctype: 'warrior',
      dash,
      getEntities: () => [target],
      move,
      range: 50,
    } as unknown as Partial<Warrior>);

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(true);

    await strategy.loops.move?.fn(warrior);

    expect(charge).toHaveBeenCalledTimes(1);
    expect(dash).toHaveBeenCalledTimes(1);
    expect(move).not.toHaveBeenCalled();
  });

  test('creeps toward next target while attacking a dying target and holds for Ranger multi-shot', async () => {
    const strategy = new ImprovedMoveStrategy({ type: 'bee' });
    const move = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 }));
    const primary = createMockEntity({ hp: 300, id: 'm1', x: 50, y: 0 });
    const next = createMockEntity({ hp: 300, id: 'm2', x: 350, y: 0 });

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(true);
    spyOn(Pathfinder, 'locateMonster').mockReturnValue([{ map: 'main', x: 0, y: 0 }]);
    spyOn(Pathfinder, 'getPath').mockReturnValue([{ map: 'main', method: 'move', x: 0, y: 0 }]);
    spyOn(Pathfinder, 'computePathCost').mockReturnValue(0);

    // Mage creeps toward m2 while staying within range of m1
    const mage = createMockBot({
      getEntities: () => [primary, next],
      move,
      range: 180,
    });
    await strategy.loops.move?.fn(mage);

    expect(move).toHaveBeenCalledTimes(1);
    const [creepX] = move.mock.calls[0] as unknown as [number, number];
    expect(creepX).toBeGreaterThan(50);

    // Ranger with 3 targets in range holds position instead of breaking multi-shot
    move.mockClear();
    const extra1 = createMockEntity({ hp: 300, id: 'm3', x: -40, y: 0 });
    const extra2 = createMockEntity({ hp: 300, id: 'm4', x: 0, y: 40 });
    const ranger = createMockBot({
      ctype: 'ranger',
      getEntities: () => [primary, extra1, extra2, next],
      move,
      range: 240,
    });
    await strategy.loops.move?.fn(ranger);

    expect(move).not.toHaveBeenCalled();
  });

  test('keeps spawn order isolated per bot on a shared strategy instance', async () => {
    const strategy = new ImprovedMoveStrategy({ type: 'bee' });
    const westSpawn: IPosition = { map: 'main', x: 0, y: 0 };
    const eastSpawn: IPosition = { map: 'main', x: 1000, y: 0 };

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(false);
    spyOn(Pathfinder, 'locateMonster').mockReturnValue([westSpawn, eastSpawn]);
    spyOn(Pathfinder, 'getPath').mockImplementation((from, to) => [
      { map: from.map ?? 'main', method: 'move', x: from.x, y: from.y },
      { map: to.map ?? 'main', method: 'move', x: to.x, y: to.y },
    ]);
    spyOn(Pathfinder, 'computePathCost').mockImplementation((path) => {
      const a = path[0]!;
      const b = path.at(-1)!;
      return Math.hypot(b.x - a.x, b.y - a.y);
    });

    const westMove = mock(() => Promise.resolve<IPosition>(westSpawn));
    const eastMove = mock(() => Promise.resolve<IPosition>(eastSpawn));
    const westBot = createMockBot({
      id: 'WestBot',
      party: '',
      players: new Map(),
      smartMove: westMove,
      x: 50,
      y: 0,
    });
    const eastBot = createMockBot({
      id: 'EastBot',
      party: '',
      players: new Map(),
      smartMove: eastMove,
      x: 950,
      y: 0,
    });

    // Applying to eastBot must not overwrite westBot's closer westSpawn
    strategy.onApply(westBot);
    strategy.onApply(eastBot);

    await strategy.loops.move?.fn(westBot);
    await strategy.loops.move?.fn(eastBot);

    const [westDest] = westMove.mock.calls[0] as unknown as [IPosition];
    const [eastDest] = eastMove.mock.calls[0] as unknown as [IPosition];
    expect(westDest.x).toBe(0);
    expect(eastDest.x).toBe(1000);
  });

  test('stops smartMove on onRemove', () => {
    const strategy = new ImprovedMoveStrategy({ type: 'bee' });
    const stopSmartMove = mock(() => Promise.resolve<IPosition>({ map: 'main', x: 0, y: 0 }));
    const bot = createMockBot({
      smartMoving: { map: 'main', x: 100, y: 100 },
      stopSmartMove,
    });

    strategy.onRemove(bot);

    expect(stopSmartMove).toHaveBeenCalledTimes(1);
  });
});
