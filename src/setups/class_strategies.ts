import type { CharacterType } from 'alclient';

import { AttackStrategy, type AttackStrategyOptions } from '@/strategies/attack';
import { PriestAttackStrategy, type PriestAttackStrategyOptions } from '@/strategies/priest/attack';
import { RangerAttackStrategy, type RangerAttackStrategyOptions } from '@/strategies/ranger/attack';
import type { CharacterTypeMap, ClassStrategy } from '@/types/setup';
import type { Strategy } from '@/types/strategy';

export interface ClassAttackOverrides {
  // TODO: mage
  // TODO: merchant
  // TODO: paladin
  priest?: Partial<PriestAttackStrategyOptions>;
  ranger?: Partial<RangerAttackStrategyOptions>;
  // TODO: rogue
  // TODO: warrior
}

type AttackStrategyFactory<T extends CharacterType> = (
  options: AttackStrategyOptions,
  overrides: ClassAttackOverrides,
) => Strategy<CharacterTypeMap[T]>;

type AttackStrategyRegistry = Partial<{
  [K in CharacterType]: AttackStrategyFactory<K>;
}>;

// Add new class-specific attack strategies here so all setups pick them up automatically
const ATTACK_STRATEGY_REGISTRY: AttackStrategyRegistry = {
  // TODO: mage
  // TODO: merchant
  // TODO: paladin
  priest: (options, overrides) => new PriestAttackStrategy({ ...options, ...overrides.priest }),
  ranger: (options, overrides) => new RangerAttackStrategy({ ...options, ...overrides.ranger }),
  // TODO: rogue
  // TODO: warrior
};

/**
 * Build the attack strategy for a character class, falling back to the base
 * AttackStrategy for classes without a custom one.
 */
export function createAttackStrategy<T extends CharacterType>(
  ctype: T,
  options: AttackStrategyOptions = {},
  overrides: ClassAttackOverrides = {},
): ClassStrategy<T> {
  const factory = ATTACK_STRATEGY_REGISTRY[ctype];
  return factory ? factory(options, overrides) : new AttackStrategy<CharacterTypeMap[T]>({ ...options });
}
