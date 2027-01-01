import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { BasicMoveStrategy } from '@/strategies/move/basic';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const PHOENIX_MOVE_STRATEGY = new BasicMoveStrategy({ type: 'phoenix' });

export const phoenixSetups: Setups = [
  {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        strategies: (ctype) => [createAttackStrategy(ctype, { type: 'phoenix' }), PHOENIX_MOVE_STRATEGY],
      },
    ],
    name: 'phoenix',
    priority: (bots) => getPriority(bots, { typeList: ['phoenix'] }),
  },
];

export const phoenixOverride: MonsterSetupOverride = {
  monsters: ['phoenix'],
  setups: phoenixSetups,
};
