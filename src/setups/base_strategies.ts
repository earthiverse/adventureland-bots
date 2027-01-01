import type { CharacterType } from 'alclient';

import { AvoidDeathStrategy } from '@/strategies/avoid_death';
import { ItemStrategy } from '@/strategies/item';
import { LootStrategy } from '@/strategies/loot';
import { MonsterHuntStrategy } from '@/strategies/monsterhunt';
import { AvoidStackingStrategy } from '@/strategies/move/avoid_stacking';
import { PartyStrategy } from '@/strategies/party';
import { PartyHealStrategy } from '@/strategies/priest/partyheal';
import { RegenStrategy } from '@/strategies/regen';
import { RespawnStrategy } from '@/strategies/respawn';
import { RspeedStrategy } from '@/strategies/rogue/rspeed';
import type { ItemsConfig } from '@/types/items';
import type { CharacterTypeMap, ClassStrategy } from '@/types/setup';
import type { Strategy } from '@/types/strategy';

export interface BaseStrategiesOptions {
  itemsConfig: ItemsConfig;
  partyLeader?: string | undefined;
  enableMonsterHunts?: boolean;
}

/**
 * Create shared permanent strategies and return a lookup by character class
 * so every bot gets both common strategies and its class-specific ones.
 */
export function createBaseStrategies(options: BaseStrategiesOptions): (ctype: CharacterType) => Strategy[] {
  const shared: Strategy[] = [
    new AvoidDeathStrategy(),
    new AvoidStackingStrategy(),
    new ItemStrategy({ config: options.itemsConfig }),
    new LootStrategy(),
    new RegenStrategy(),
    new RespawnStrategy(),
  ];

  if (options.partyLeader) {
    shared.push(new PartyStrategy({ partyLeader: options.partyLeader }));
  }

  if (options.enableMonsterHunts) {
    shared.push(new MonsterHuntStrategy());
  }

  // Class-specific permanent strategies stay active across all setups
  const byClass: Partial<{
    [K in CharacterType]: Strategy<CharacterTypeMap[K]>[];
  }> = {
    // TODO: mage
    // TODO: merchant
    // TODO: paladin
    priest: [new PartyHealStrategy({ healIfMissingHp: 'optimal' })],
    // TODO: ranger
    rogue: [new RspeedStrategy()],
    // TODO: warrior
  };

  return (ctype: CharacterType): Strategy[] => {
    const classStrategies: ClassStrategy[] = byClass[ctype] ?? [];
    return [...shared, ...(classStrategies as Strategy[])];
  };
}
