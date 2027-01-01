import type { GData } from 'alclient';

import { botsConfig } from '@/config/bots';
import { createMonsterHuntSetup } from '@/setups/errands/monsterhunt';
import { createRestockSetup } from '@/setups/errands/restock';
import { arcticbeeSetups } from '@/setups/monsters/arcticbee';
import { armadilloSetups } from '@/setups/monsters/armadillo';
import { batSetups } from '@/setups/monsters/bat';
import { bbpompomSetups } from '@/setups/monsters/bbpompom';
import { beeSetups } from '@/setups/monsters/bee';
import { bigbirdSetups } from '@/setups/monsters/bigbird';
import { cgooSetups } from '@/setups/monsters/cgoo';
import { crabSetups } from '@/setups/monsters/crab';
import { crabxSetups } from '@/setups/monsters/crabx';
import { crocSetups } from '@/setups/monsters/croc';
import { frogSetups } from '@/setups/monsters/frog';
import { gooSetups } from '@/setups/monsters/goo';
import { greenjrSetups } from '@/setups/monsters/greenjr';
import { iceroamerSetups } from '@/setups/monsters/iceroamer';
import { jrSetups } from '@/setups/monsters/jr';
import { minimushSetups } from '@/setups/monsters/minimush';
import { phoenixSetups } from '@/setups/monsters/phoenix';
import { poisioSetups } from '@/setups/monsters/poisio';
import { porcupineSetups } from '@/setups/monsters/porcupine';
import { pratSetups } from '@/setups/monsters/prat';
import { ratSetups } from '@/setups/monsters/rat';
import { scorpionSetups } from '@/setups/monsters/scorpion';
import { snakeSetups } from '@/setups/monsters/snake';
import { spiderSetups } from '@/setups/monsters/spider';
import { squigSetups } from '@/setups/monsters/squig';
import { stonewormSetups } from '@/setups/monsters/stoneworm';
import { targeta500Setups } from '@/setups/monsters/target_a500';
import { targeta750Setups } from '@/setups/monsters/target_a750';
import { targetar900Setups } from '@/setups/monsters/target_ar900';
import { targetr750Setups } from '@/setups/monsters/target_r750';
import { tortoiseSetups } from '@/setups/monsters/tortoise';
import { xscorpionSetups } from '@/setups/monsters/xscorpion';
import type { ItemsConfig } from '@/types/items';
import type { Setups } from '@/types/setup';

export interface BuildSetupsOptions {
  gData: GData;
  itemsConfig: ItemsConfig;
  enableMonsterHunts?: boolean;
}

/**
 * Assemble all setups for SetupManager after game data and item rules are ready.
 */
export function buildSetups(options: BuildSetupsOptions): Setups {
  const enableMonsterHunts = options.enableMonsterHunts ?? botsConfig.flags.enableMonsterHunts;

  return [
    createRestockSetup(options.itemsConfig),
    ...(enableMonsterHunts ? [createMonsterHuntSetup()] : []),
    ...arcticbeeSetups,
    ...armadilloSetups,
    ...batSetups,
    ...bbpompomSetups,
    ...beeSetups,
    ...bigbirdSetups,
    ...cgooSetups,
    ...crabSetups,
    ...crabxSetups,
    ...crocSetups,
    ...frogSetups,
    ...gooSetups,
    ...greenjrSetups,
    ...iceroamerSetups,
    ...jrSetups,
    ...minimushSetups,
    ...phoenixSetups,
    ...poisioSetups,
    ...porcupineSetups,
    ...pratSetups,
    ...ratSetups,
    ...scorpionSetups,
    ...snakeSetups,
    ...spiderSetups,
    ...squigSetups,
    ...stonewormSetups,
    ...targeta500Setups,
    ...targeta750Setups,
    ...targetar900Setups,
    ...targetr750Setups,
    ...tortoiseSetups,
    ...xscorpionSetups,
  ];
}
