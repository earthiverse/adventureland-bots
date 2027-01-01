import { botsConfig } from '@/config/bots';
import { createMonsterHuntSetup } from '@/setups/errands/monsterhunt';
import { createRestockSetup } from '@/setups/errands/restock';
import { bbpompomOverride } from '@/setups/monsters/bbpompom';
import {
  generateMonsterSetups,
  type MonsterGeneratorGData,
  type MonsterSetupOverride,
} from '@/setups/monsters/generate';
import { greenjrOverride } from '@/setups/monsters/greenjr';
import { jrOverride } from '@/setups/monsters/jr';
import { phoenixOverride } from '@/setups/monsters/phoenix';
import { pratOverride } from '@/setups/monsters/prat';
import { snakeOverride } from '@/setups/monsters/snake';
import { squigOverride } from '@/setups/monsters/squig';
import { targetr750Override } from '@/setups/monsters/target_r750';
import type { ItemsConfig } from '@/types/items';
import type { Setups } from '@/types/setup';

export interface BuildSetupsOptions {
  gData: MonsterGeneratorGData;
  itemsConfig: ItemsConfig;
  enableMonsterHunts?: boolean;
}

const CUSTOM_MONSTER_OVERRIDES: readonly MonsterSetupOverride[] = [
  bbpompomOverride,
  greenjrOverride,
  jrOverride,
  phoenixOverride,
  pratOverride,
  snakeOverride,
  squigOverride,
  targetr750Override,
];

/**
 * Assemble all setups for SetupManager after game data and item rules are ready.
 */
export function buildSetups(options: BuildSetupsOptions): Setups {
  const enableMonsterHunts = options.enableMonsterHunts ?? botsConfig.flags.enableMonsterHunts;

  return [
    createRestockSetup(options.itemsConfig),
    ...(enableMonsterHunts ? [createMonsterHuntSetup()] : []),
    ...generateMonsterSetups(options.gData, CUSTOM_MONSTER_OVERRIDES),
  ];
}
