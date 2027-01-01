import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { ImprovedMoveStrategy } from '@/strategies/move/improved';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const SQUIG_MOVE_STRATEGY = new ImprovedMoveStrategy({ spread: 'auto', typeList: ['squigtoad', 'squig'] });

// TODO: Prioritize squigtoads

export const squigSetups: Setups = [
  {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        strategies: (ctype) => [createAttackStrategy(ctype, { typeList: ['squigtoad', 'squig'] }), SQUIG_MOVE_STRATEGY],
      },
    ],
    name: 'squig',
    priority: (bots) => getPriority(bots, { typeList: ['squigtoad', 'squig'] }),
  },
];

export const squigOverride: MonsterSetupOverride = {
  monsters: ['squigtoad', 'squig'],
  setups: squigSetups,
};
