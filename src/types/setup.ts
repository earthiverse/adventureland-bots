import type {
  CharacterType,
  Mage,
  Merchant,
  Paladin,
  PingCompensatedCharacter,
  Priest,
  Ranger,
  Rogue,
  Warrior,
} from 'alclient';

import type { Context } from '@/context/context';
import type { Strategy } from '@/types/strategy';

export const COMBAT_CLASSES = [
  'mage',
  'paladin',
  'priest',
  'ranger',
  'rogue',
  'warrior',
] as const satisfies readonly CharacterType[];

export type CombatCharacterType = (typeof COMBAT_CLASSES)[number];

export interface CharacterTypeMap {
  mage: Mage;
  merchant: Merchant;
  paladin: Paladin;
  priest: Priest;
  ranger: Ranger;
  rogue: Rogue;
  warrior: Warrior;
}

export type ClassStrategy<T extends CharacterType = CharacterType> = {
  [K in T]: Strategy<CharacterTypeMap[K]>;
}[T];

export type StrategyResolver<T extends CharacterType = CharacterType> = (ctype: T) => ClassStrategy<T>[];

export type SpecificCharacterConfig<T extends CharacterType = CharacterType> = {
  [K in T]: {
    ctype: K;
    require?(bot: CharacterTypeMap[K]): boolean;
    strategies: Strategy<CharacterTypeMap[K]>[] | ((ctype: K) => Strategy<CharacterTypeMap[K]>[]);
  };
}[T];

export interface GenericCharacterConfig {
  ctype?: CharacterType[] | readonly CharacterType[];
  require?(bot: PingCompensatedCharacter): boolean;
  strategies: Strategy<PingCompensatedCharacter>[] | StrategyResolver;
}

export type CharacterConfig<T extends CharacterType = CharacterType> =
  SpecificCharacterConfig<T> | GenericCharacterConfig;

export interface Setup {
  /** Optional label shown in logs and used to identify a setup. */
  name?: string;

  /**
   * Priority of the setup. Higher priority setups will be applied first.
   * Defaults to 0 if not specified.
   */
  priority?: number | ((bots: PingCompensatedCharacter[]) => number);

  /**
   * Character configurations required for this setup.
   */
  configs: CharacterConfig[];
}
export type Setups = Setup[];

export interface MatchedSlot {
  context: Context;
  config: CharacterConfig;
}

export interface EvaluatedMatch {
  priority: number;
  slots: MatchedSlot[];
}
