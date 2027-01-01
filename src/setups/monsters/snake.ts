import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { BasicMoveStrategy } from '@/strategies/move/basic';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const SNAKE_MOVE_STRATEGY = new BasicMoveStrategy({ typeList: ['osnake', 'snake'] });

// TODO: Prioritize osnakes

export const snakeSetups: Setups = [
  {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        strategies: (ctype) => [createAttackStrategy(ctype, { typeList: ['osnake', 'snake'] }), SNAKE_MOVE_STRATEGY],
      },
    ],
    name: 'snake',
    priority: (bots) => getPriority(bots, { typeList: ['osnake', 'snake'] }),
  },
];

export const snakeOverride: MonsterSetupOverride = {
  monsters: ['osnake', 'snake'],
  setups: snakeSetups,
};
