import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { BasicMoveStrategy } from '@/strategies/move/basic';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const JR_MOVE_STRATEGY = new BasicMoveStrategy({ type: 'jr' });

export const jrSetups: Setups = [
  {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        strategies: (ctype) => [createAttackStrategy(ctype, { type: 'jr' }), JR_MOVE_STRATEGY],
      },
    ],
    name: 'jr',
    priority: (bots) => getPriority(bots, { typeList: ['jr'] }),
  },
];

export const jrOverride: MonsterSetupOverride = {
  monsters: ['jr'],
  setups: jrSetups,
};
