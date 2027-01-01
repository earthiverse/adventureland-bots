import type { PingCompensatedCharacter } from 'alclient';

import { MonsterHuntStrategy } from '@/strategies/monsterhunt';
import { COMBAT_CLASSES, type Setup } from '@/types/setup';
import { SETUP_PRIORITY } from '@/utils/priority';

/**
 * Return true when a combat bot needs to visit the monster hunter to turn in
 * a completed hunt or pick up a new one.
 */
export function needsMonsterHuntVisit(bot: PingCompensatedCharacter): boolean {
  return !bot.s.monsterhunt || bot.s.monsterhunt.c <= 0;
}

/**
 * Create a high-priority 1-bot errand setup that sends combat bots to turn in
 * finished hunts and pick up new ones without blocking other bots.
 */
export function createMonsterHuntSetup(): Setup {
  const strategy = new MonsterHuntStrategy();
  return {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        require: needsMonsterHuntVisit,
        strategies: [strategy],
      },
    ],
    name: 'monsterhunt',
    priority: SETUP_PRIORITY.monsterHuntErrand,
  };
}
