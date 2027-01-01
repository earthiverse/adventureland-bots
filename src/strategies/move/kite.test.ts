import { type Entity, type IPosition, Pathfinder, type PingCompensatedCharacter } from 'alclient';
import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';

import { KiteMoveStrategy } from '@/strategies/move/kite';

describe('KiteMoveStrategy', () => {
  afterEach(() => {
    mock.restore();
  });

  test('skips moving while bot is disabled', async () => {
    const strategy = new KiteMoveStrategy({ type: 'bigbird' });
    const smartMove = mock(() => Promise.resolve());
    const bot = {
      isDisabled: () => true,
      smartMove,
    } as unknown as PingCompensatedCharacter;

    await strategy.loops.move?.fn(bot);

    expect(smartMove).not.toHaveBeenCalled();
  });

  test('moves to monster spawn with blink when no target is visible', async () => {
    const strategy = new KiteMoveStrategy({ type: 'bigbird' });
    const spawn: IPosition = { map: 'main', x: 1340, y: 250 };
    const smartMove = mock(() => Promise.resolve(spawn));
    const bot = {
      S: {},
      ctype: 'ranger',
      getEntities: () => [],
      getEntity: () => {},
      id: 'bot1',
      in: 'main',
      isDisabled: () => false,
      map: 'winterland',
      players: new Map(),
      range: 200,
      serverData: { name: 'I', region: 'ASIA' },
      smartMove,
      smartMoving: undefined,
      speed: 65,
      targets: 0,
      x: 0,
      y: 0,
    } as unknown as PingCompensatedCharacter;

    spyOn(Pathfinder, 'locateMonster').mockReturnValue([spawn]);
    spyOn(Pathfinder, 'getPath').mockReturnValue([
      { map: 'winterland', method: 'move', x: 0, y: 0 },
      { map: 'main', method: 'move', x: 1340, y: 250 },
    ]);
    spyOn(Pathfinder, 'computePathCost').mockReturnValue(500);
    spyOn(Pathfinder, 'canStand').mockReturnValue(true);

    await strategy.loops.move?.fn(bot);

    expect(smartMove).toHaveBeenCalledTimes(1);
    const [dest, options] = smartMove.mock.calls[0] as unknown as [IPosition, { useBlink?: boolean }];
    expect(dest).toEqual(spawn);
    expect(options.useBlink).toBe(true);
  });

  test('moves to live bot.S boss coordinates when no target is visible', async () => {
    const strategy = new KiteMoveStrategy({ type: 'phoenix' });
    const smartMove = mock(() => Promise.resolve({ map: 'halloween', x: -50, y: 40 }));
    const bot = {
      S: { phoenix: { hp: 100_000, live: true, map: 'halloween', max_hp: 160_000, x: -50, y: 40 } },
      ctype: 'ranger',
      getEntities: () => [],
      getEntity: () => {},
      id: 'bot1',
      in: 'main',
      isDisabled: () => false,
      map: 'main',
      players: new Map(),
      range: 240,
      serverData: { name: 'I', region: 'ASIA' },
      smartMove,
      smartMoving: undefined,
      speed: 70,
      targets: 0,
      x: 0,
      y: 0,
    } as unknown as PingCompensatedCharacter;

    await strategy.loops.move?.fn(bot);

    expect(smartMove).toHaveBeenCalledTimes(1);
    const [dest, options] = smartMove.mock.calls[0] as unknown as [IPosition, { useBlink?: boolean }];
    expect(dest).toEqual({ map: 'halloween', x: -50, y: 40 });
    expect(options.useBlink).toBe(true);
  });

  test('smartMoves across maps when target is on another map', async () => {
    const strategy = new KiteMoveStrategy({ type: 'phoenix' });
    const smartMove = mock(() => Promise.resolve());
    const target = { id: 'phoenix1', map: 'halloween', type: 'phoenix', x: 100, y: 100 } as unknown as Entity;
    const bot = {
      getEntities: () => [target],
      id: 'bot1',
      isDisabled: () => false,
      map: 'main',
      range: 300,
      smartMove,
      smartMoving: undefined,
      targets: 0,
      x: 0,
      y: 0,
    } as unknown as PingCompensatedCharacter;

    await strategy.loops.move?.fn(bot);

    expect(smartMove).toHaveBeenCalledWith(target, { avoidTownWarps: false, getWithin: 275, useBlink: true });
  });

  test('moves directly and stops smartMove when a safe step exists', async () => {
    const strategy = new KiteMoveStrategy({ type: 'bigbird' });
    const move = mock(() => Promise.resolve({ map: 'main', x: 110, y: 0 }));
    const stopSmartMove = mock(() => Promise.resolve({ map: 'main', x: 60, y: 0 }));
    const target = {
      charge: 52,
      id: 'bigbird1',
      map: 'main',
      range: 20,
      speed: 24,
      type: 'bigbird',
      x: 0,
      y: 0,
    } as unknown as Entity;
    const bot = {
      getEntities: (filters?: { targetingMe?: boolean }) => (filters?.targetingMe ? [] : [target]),
      id: 'bot1',
      isDisabled: () => false,
      map: 'main',
      move,
      range: 200,
      smartMoving: { map: 'main', x: 200, y: 0 },
      stopSmartMove,
      x: 60,
      y: 0,
    } as unknown as PingCompensatedCharacter;

    spyOn(Pathfinder, 'canStand').mockReturnValue(true);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(true);

    await strategy.loops.move?.fn(bot);

    expect(stopSmartMove).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledTimes(1);
    const [moveX] = move.mock.calls[0] as unknown as [number, number];
    expect(moveX).toBeGreaterThan(60);
  });

  test('falls back to smartMove when all directions are blocked', async () => {
    const strategy = new KiteMoveStrategy({ type: 'bigbird' });
    const smartMove = mock(() => Promise.resolve());
    const target = {
      charge: 52,
      id: 'bigbird1',
      map: 'main',
      range: 20,
      speed: 24,
      type: 'bigbird',
      x: 0,
      y: 0,
    } as unknown as Entity;
    const bot = {
      getEntities: (filters?: { targetingMe?: boolean }) => (filters?.targetingMe ? [] : [target]),
      id: 'bot1',
      isDisabled: () => false,
      map: 'main',
      range: 200,
      smartMove,
      smartMoving: undefined,
      x: 60,
      y: 0,
    } as unknown as PingCompensatedCharacter;

    spyOn(Pathfinder, 'canStand').mockReturnValue(false);
    spyOn(Pathfinder, 'canWalkPath').mockReturnValue(false);

    await strategy.loops.move?.fn(bot);

    expect(smartMove).toHaveBeenCalledTimes(1);
  });

  test('stops smartMove on onRemove', () => {
    const strategy = new KiteMoveStrategy({ type: 'bigbird' });
    const stopSmartMove = mock(() => Promise.resolve({ map: 'main', x: 0, y: 0 }));
    const bot = {
      id: 'bot1',
      smartMoving: { map: 'main', x: 100, y: 100 },
      stopSmartMove,
    } as unknown as PingCompensatedCharacter;

    strategy.onRemove(bot);

    expect(stopSmartMove).toHaveBeenCalledTimes(1);
  });
});
