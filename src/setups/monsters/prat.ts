import type { PingCompensatedCharacter } from 'alclient';

import { createAttackStrategy } from '@/setups/class_strategies';
import type { MonsterSetupOverride } from '@/setups/monsters/generate';
import { HoldPositionMoveStrategy } from '@/strategies/move/hold_position';
import { ScareStrategy } from '@/strategies/scare';
import { COMBAT_CLASSES, type Setups } from '@/types/setup';
import { getPriority } from '@/utils/priority';
import { furthestPrioritization } from '@/utils/targeting';

const PRAT_HOLD_1_MOVE_STRATEGY = new HoldPositionMoveStrategy({ location: { map: 'level1', x: -281, y: 541 } });
const PRAT_HOLD_2_MOVE_STRATEGY = new HoldPositionMoveStrategy({ location: { map: 'level1', x: -327, y: 557 } });
const PRAT_SCARE_STRATEGY = new ScareStrategy({
  condition: (bot) =>
    Boolean(
      bot.getEntity({
        canWalkTo: true,
        returnNearest: true,
        type: 'prat',
        withinRange: bot.G.monsters.prat.range + 30,
      }),
    ),
});

const NON_RANGER_COMBAT_CLASSES = COMBAT_CLASSES.filter((ctype) => ctype !== 'ranger');

const require = (bot: PingCompensatedCharacter): boolean => bot.range > bot.G.monsters.prat.range + 25;

// TODO: Remove cheese move strategy, add a scare if close strategy

export const pratSetups: Setups = [
  {
    configs: [
      {
        ctype: 'ranger',
        require,
        strategies: [PRAT_SCARE_STRATEGY, createAttackStrategy('ranger', { type: 'prat' }), PRAT_HOLD_1_MOVE_STRATEGY],
      },
    ],
    name: 'prat (ranger)',
    priority: (bots) => getPriority(bots, { typeList: ['prat'] }),
  },
  {
    configs: [
      {
        ctype: NON_RANGER_COMBAT_CLASSES,
        require,
        strategies: (ctype) => [
          PRAT_SCARE_STRATEGY,
          createAttackStrategy(ctype, { prioritization: furthestPrioritization, type: 'prat' }),
          PRAT_HOLD_2_MOVE_STRATEGY,
        ],
      },
    ],
    name: 'prat',
    priority: (bots) => getPriority(bots, { typeList: ['prat'] }),
  },
];

export const pratOverride: MonsterSetupOverride = {
  monsters: ['prat'],
  setups: pratSetups,
};
