import type { Entity, MonsterName, PingCompensatedCharacter } from 'alclient';
import { afterEach, describe, expect, mock, test } from 'bun:test';

import { Context } from '@/context/context';
import { state } from '@/state/state';
import { getPriority } from '@/utils/priority';

interface MockBotOptions {
  id: string;
  owner?: string;
  party?: string;
  serverRegion?: 'ASIA' | 'EU' | 'US';
  serverName?: 'I' | 'II' | 'III';
  hunt?: { id: MonsterName; c: number; ms: number; sn: string };
  visibleEntities?: Entity[];
}

function createMockBot(options: MockBotOptions): PingCompensatedCharacter {
  return {
    disconnect: mock(() => {}),
    getEntities: () => options.visibleEntities ?? [],
    id: options.id,
    owner: options.owner ?? 'owner1',
    party: options.party,
    s: options.hunt ? { monsterhunt: options.hunt } : {},
    server: {
      name: options.serverName ?? 'I',
      region: options.serverRegion ?? 'ASIA',
    },
    socket: {
      off: mock(() => {}),
      on: mock(() => {}),
    },
  } as unknown as PingCompensatedCharacter;
}

describe('getPriority', () => {
  afterEach(() => {
    state.stopAll();
  });

  test('scores ranked defaultMonsters in strictly descending order and returns 0 for unlisted monsters', () => {
    const bot = createMockBot({ id: 'bot1' });
    const defaultMonsters: MonsterName[] = ['bbpompom', 'minimush', 'goo'];

    const first = getPriority([bot], { defaultMonsters, typeList: ['bbpompom'] });
    const second = getPriority([bot], { defaultMonsters, typeList: ['minimush'] });
    const third = getPriority([bot], { defaultMonsters, typeList: ['goo'] });
    const unlisted = getPriority([bot], { defaultMonsters, typeList: ['bee'] });

    expect(first).toBe(10);
    expect(first).toBeGreaterThan(second);
    expect(second).toBeGreaterThan(third);
    expect(third).toBeGreaterThan(0);
    expect(unlisted).toBe(0);
  });

  test('uses the highest-ranked default monster when typeList matches multiple defaults', () => {
    const bot = createMockBot({ id: 'bot1' });
    const defaultMonsters: MonsterName[] = ['bbpompom', 'snake', 'osnake'];

    const combined = getPriority([bot], { defaultMonsters, typeList: ['osnake', 'snake'] });
    const snakeOnly = getPriority([bot], { defaultMonsters, typeList: ['snake'] });

    expect(combined).toBe(snakeOnly);
  });

  test('counts a party monster hunt only once across multi-bot setups', () => {
    const hunt = { c: 10, id: 'bbpompom' as MonsterName, ms: 900_000, sn: 'ASIA I' };
    const priest = createMockBot({ hunt, id: 'priest1', party: 'party1' });
    const mage = createMockBot({ id: 'mage1', party: 'party1' });
    const warrior = createMockBot({ id: 'warrior1', party: 'party1' });

    state.addContext(new Context(priest, 'ASIA', 'I'));
    state.addContext(new Context(mage, 'ASIA', 'I'));
    state.addContext(new Context(warrior, 'ASIA', 'I'));

    const soloScore = getPriority([priest], { defaultMonsters: [], typeList: ['bbpompom'] });
    const partyScore = getPriority([priest, mage, warrior], { defaultMonsters: [], typeList: ['bbpompom'] });

    // 100 - (900_000 / 1_800_000) = 99.5, counted once regardless of how many bots are in the setup
    expect(soloScore).toBeCloseTo(99.5, 5);
    expect(partyScore).toBeCloseTo(99.5, 5);
  });

  test('sums distinct hunts held by different party members on the same server', () => {
    const ownHunt = { c: 5, id: 'bee' as MonsterName, ms: 900_000, sn: 'ASIA I' };
    const allyHunt = { c: 5, id: 'bee' as MonsterName, ms: 900_000, sn: 'ASIA I' };

    const myBot = createMockBot({ hunt: ownHunt, id: 'myBot', owner: 'me', party: 'party1' });
    const friendBot = createMockBot({ hunt: allyHunt, id: 'friendBot', owner: 'friend', party: 'party1' });

    state.addContext(new Context(myBot, 'ASIA', 'I'));
    state.addContext(new Context(friendBot, 'ASIA', 'I'));

    // Evaluating only myBot: own hunt = 99.5, other-owner party hunt = 49.5
    const score = getPriority([myBot], { defaultMonsters: [], typeList: ['bee'] });
    expect(score).toBeCloseTo(149, 5);
  });

  test('ignores finished hunts, wrong-server hunts, and hunts when enableMonsterHunts is false', () => {
    const finished = createMockBot({
      hunt: { c: 0, id: 'bee', ms: 600_000, sn: 'ASIA I' },
      id: 'bot1',
    });
    const wrongServer = createMockBot({
      hunt: { c: 5, id: 'bee', ms: 600_000, sn: 'US I' },
      id: 'bot2',
    });
    const valid = createMockBot({
      hunt: { c: 5, id: 'bee', ms: 600_000, sn: 'ASIA I' },
      id: 'bot3',
    });

    expect(getPriority([finished], { defaultMonsters: [], typeList: ['bee'] })).toBe(0);
    expect(getPriority([wrongServer], { defaultMonsters: [], typeList: ['bee'] })).toBe(0);
    expect(getPriority([valid], { defaultMonsters: [], enableMonsterHunts: false, typeList: ['bee'] })).toBe(0);
  });

  test('adds +1000 when a special monster is visible to any bot in the setup', () => {
    const bot = createMockBot({
      id: 'bot1',
      visibleEntities: [{ id: 'phoenix1', type: 'phoenix' } as unknown as Entity],
    });

    expect(getPriority([bot], { defaultMonsters: [], typeList: ['phoenix'] })).toBe(1000);
  });
});
