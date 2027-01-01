import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { ImprovedMoveStrategy } from '@/strategies/move/improved';
import { type CharacterConfig, COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';

const BBPOMPOM_MOVE_STRATEGY = new ImprovedMoveStrategy({ type: 'bbpompom' });

const BBPOMPOM_DPS_CONFIG: CharacterConfig = {
  ctype: COMBAT_CLASSES,
  strategies: (ctype) => [createAttackStrategy(ctype, { type: 'bbpompom' }), BBPOMPOM_MOVE_STRATEGY],
};

export const bbpompomSetups: Setups = [
  {
    configs: [
      {
        ctype: 'priest',
        strategies: [createAttackStrategy('priest', { type: 'bbpompom' }), BBPOMPOM_MOVE_STRATEGY],
      },
      BBPOMPOM_DPS_CONFIG,
      BBPOMPOM_DPS_CONFIG,
    ],
    name: 'bbpompom',
    priority: (bots) => getPriority(bots, { typeList: ['bbpompom'] }),
  },
];

export const bbpompomOverride: MonsterSetupOverride = {
  monsters: ['bbpompom'],
  setups: bbpompomSetups,
};
