import { describe, expect, test } from 'bun:test';

import { createBaseStrategies } from '@/setups/base_strategies';
import { MonsterHuntStrategy } from '@/strategies/monsterhunt';
import { PartyStrategy } from '@/strategies/party';
import { PartyHealStrategy } from '@/strategies/priest/partyheal';
import { RspeedStrategy } from '@/strategies/rogue/rspeed';

describe('createBaseStrategies', () => {
  test('adds PartyHealStrategy only for priests', () => {
    const getBaseStrategies = createBaseStrategies({ itemsConfig: {} });

    const priestStrategies = getBaseStrategies('priest');
    const warriorStrategies = getBaseStrategies('warrior');

    expect(priestStrategies.some((strategy) => strategy instanceof PartyHealStrategy)).toBe(true);
    expect(warriorStrategies.some((strategy) => strategy instanceof PartyHealStrategy)).toBe(false);
  });

  test('adds RspeedStrategy only for rogues', () => {
    const getBaseStrategies = createBaseStrategies({ itemsConfig: {} });

    const rogueStrategies = getBaseStrategies('rogue');
    const mageStrategies = getBaseStrategies('mage');

    expect(rogueStrategies.some((strategy) => strategy instanceof RspeedStrategy)).toBe(true);
    expect(mageStrategies.some((strategy) => strategy instanceof RspeedStrategy)).toBe(false);
  });

  test('includes PartyStrategy when partyLeader is set', () => {
    const withLeader = createBaseStrategies({ itemsConfig: {}, partyLeader: 'Warzair' })('warrior');
    const withoutLeader = createBaseStrategies({ itemsConfig: {} })('warrior');

    expect(withLeader.some((strategy) => strategy instanceof PartyStrategy)).toBe(true);
    expect(withoutLeader.some((strategy) => strategy instanceof PartyStrategy)).toBe(false);
  });

  test('includes MonsterHuntStrategy when enabled', () => {
    const enabled = createBaseStrategies({ enableMonsterHunts: true, itemsConfig: {} })('ranger');
    const disabled = createBaseStrategies({ enableMonsterHunts: false, itemsConfig: {} })('ranger');

    expect(enabled.some((strategy) => strategy instanceof MonsterHuntStrategy)).toBe(true);
    expect(disabled.some((strategy) => strategy instanceof MonsterHuntStrategy)).toBe(false);
  });

  test('shares base strategy instances across bots', () => {
    const getBaseStrategies = createBaseStrategies({ itemsConfig: {} });

    const first = getBaseStrategies('warrior');
    const second = getBaseStrategies('mage');

    expect(first[0]).toBe(second[0]);
  });
});
