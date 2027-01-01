import type { IPosition } from 'alclient';
import { describe, expect, test } from 'bun:test';

import { calculateKiteDistance, findContextSteeringStep, type KiteThreat } from '@/utils/kiting';

describe('calculateKiteDistance', () => {
  test('uses configured distance within bot range', () => {
    expect(calculateKiteDistance(300, { range: 50, speed: 40 }, 200)).toBe(200);
  });

  test('caps configured distance at bot range minus 25', () => {
    expect(calculateKiteDistance(200, { range: 50, speed: 40 }, 250)).toBe(175);
  });

  test('uses charge speed when higher than walk speed', () => {
    // max(200, 50) + 40 range + 45 buffer = 285
    expect(calculateKiteDistance(350, { charge: 200, range: 40, speed: 50 })).toBe(285);
  });

  test('enforces minimum distance of 50', () => {
    expect(calculateKiteDistance(300, { range: 0, speed: 0 })).toBe(50);
  });
});

describe('findContextSteeringStep', () => {
  test('steps away when target is too close', () => {
    const botPosition: IPosition = { map: 'main', x: 60, y: 0 };
    const target: KiteThreat = { range: 20, speed: 24, x: 0, y: 0 };

    const step = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => true,
      canWalkPath: () => true,
      target,
      threats: [target],
    });

    expect(step).toBeDefined();
    expect(step!.position.x).toBeGreaterThan(botPosition.x);
  });

  test('steps closer when target is outside attack range', () => {
    const botPosition: IPosition = { map: 'main', x: 300, y: 0 };
    const target: KiteThreat = { range: 20, speed: 24, x: 0, y: 0 };

    const step = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => true,
      canWalkPath: () => true,
      target,
      threats: [target],
    });

    expect(step).toBeDefined();
    expect(step!.position.x).toBeLessThan(botPosition.x);
  });

  test('steers around a wall blocking direct retreat', () => {
    const botPosition: IPosition = { map: 'main', x: 60, y: 0 };
    const target: KiteThreat = { range: 20, speed: 24, x: 0, y: 0 };

    // Wall blocks everything past x = 85
    const step = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: (pos) => pos.x <= 85,
      canWalkPath: (_from, to) => to.x <= 85,
      target,
      threats: [target],
    });

    expect(step).toBeDefined();
    expect(step!.position.x).toBeLessThanOrEqual(85);
    expect(Math.abs(step!.position.y)).toBeGreaterThan(20);
  });

  test('escapes through open gap when flanked by multiple threats', () => {
    const botPosition: IPosition = { map: 'main', x: 0, y: 0 };
    // Threats on west, north, and south leave east (+x) as the only open escape
    const threats: KiteThreat[] = [
      { range: 20, speed: 24, x: -60, y: 0 },
      { range: 20, speed: 24, x: 0, y: -60 },
      { range: 20, speed: 24, x: 0, y: 60 },
    ];

    const step = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => true,
      canWalkPath: () => true,
      target: threats[0]!,
      threats,
    });

    expect(step).toBeDefined();
    expect(step!.position.x).toBeGreaterThan(30);
  });

  test('prefers continuing near current heading', () => {
    const botPosition: IPosition = { map: 'main', x: 130, y: 0 };
    const target: KiteThreat = { range: 20, speed: 24, x: 0, y: 0 };

    const upStep = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => true,
      canWalkPath: () => true,
      heading: { dx: 0, dy: 1 },
      target,
      threats: [target],
    });
    const downStep = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => true,
      canWalkPath: () => true,
      heading: { dx: 0, dy: -1 },
      target,
      threats: [target],
    });

    expect(upStep!.position.y).toBeGreaterThan(0);
    expect(downStep!.position.y).toBeLessThan(0);
  });

  test('pulls back toward spawn when past maxSpawnDrift', () => {
    const botPosition: IPosition = { map: 'main', x: 130, y: 400 };
    const target: KiteThreat = { range: 20, speed: 24, x: 0, y: 400 };

    // Both +y and -y strafe equally well, so spawnCenter at y=0 should pull the bot toward -y
    const step = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => true,
      canWalkPath: () => true,
      maxSpawnDrift: 200,
      spawnCenter: { map: 'main', x: 0, y: 0 },
      target,
      threats: [target],
    });

    expect(step).toBeDefined();
    expect(step!.position.y).toBeLessThan(botPosition.y);
  });

  test('returns undefined when all directions are blocked', () => {
    const botPosition: IPosition = { map: 'main', x: 100, y: 0 };
    const target: KiteThreat = { range: 20, speed: 24, x: 0, y: 0 };

    const step = findContextSteeringStep({
      botPosition,
      botRange: 200,
      canStand: () => false,
      canWalkPath: () => false,
      target,
      threats: [target],
    });

    expect(step).toBeUndefined();
  });
});
