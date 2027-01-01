import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { ImprovedMoveStrategy } from '@/strategies/move/improved';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const GREENJR_MOVE_STRATEGY = new ImprovedMoveStrategy({ type: 'greenjr' });

export const greenjrSetups: Setups = [
  {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        strategies: (ctype) => [createAttackStrategy(ctype, { type: 'greenjr' }), GREENJR_MOVE_STRATEGY],
      },
    ],
    name: 'greenjr',
    priority: (bots) => getPriority(bots, { typeList: ['greenjr'] }),
  },
];

export const greenjrOverride: MonsterSetupOverride = {
  monsters: ['greenjr'],
  setups: greenjrSetups,
};
