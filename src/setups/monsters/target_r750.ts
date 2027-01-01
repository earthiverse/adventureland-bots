import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { ImprovedMoveStrategy } from '@/strategies/move/improved';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const TARGETR750_MOVE_STRATEGY = new ImprovedMoveStrategy({ type: 'target_r750' });

export const targetr750Setups: Setups = [
  {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        strategies: (ctype) => [createAttackStrategy(ctype, { type: 'target_r750' }), TARGETR750_MOVE_STRATEGY],
      },
    ],
    name: 'target_r750',
    priority: (bots) => getPriority(bots, { typeList: ['target_r750'] }),
  },
];

export const targetr750Override: MonsterSetupOverride = {
  monsters: ['target_r750'],
  setups: targetr750Setups,
};
