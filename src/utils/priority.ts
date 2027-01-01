import { Constants, type MonsterName, type PingCompensatedCharacter } from 'alclient';

import { botsConfig } from '@/config/bots';
import { state } from '@/state/state';

/**
 * Named priority tiers so errands, special monsters, hunts, and defaults
 * stay ordered clearly across setup files.
 */
export const SETUP_PRIORITY = {
  /** Top fallback default monster score; later defaults step down from this. */
  defaultMonster: 10,
  /** Turning in or picking up a monster hunt quest. */
  monsterHuntErrand: 10_000,
  /** Walking to an NPC to buy low potions or other replenishables. */
  restockErrand: 20_000,
  /** Bonus when a special monster (such as phoenix or jr) is visible nearby. */
  specialMonster: 1000,
} as const;

export interface PriorityOptions {
  typeList?: MonsterName[];
  defaultMonsters?: readonly MonsterName[];
  enableMonsterHunts?: boolean;
}

function getDefaultMonsterPriority(types: ReadonlySet<MonsterName>, defaultMonsters: readonly MonsterName[]): number {
  const bestIndex = defaultMonsters.findIndex((monster) => types.has(monster));
  // Strictly descending score in (0, defaultMonster] so fallback defaults stay positive and below hunt priority
  return bestIndex === -1 ? 0 : SETUP_PRIORITY.defaultMonster / (bestIndex + 1);
}

function getHuntPriority(bots: PingCompensatedCharacter[], types: ReadonlySet<MonsterName>): number {
  const botOwners = new Set(bots.map((bot) => bot.owner));
  const countedPlayers = new Set<string>();
  let priority = 0;

  for (const bot of bots) {
    const serverName = `${bot.server.region} ${bot.server.name}`;
    const partyBots = bot.party ? state.getBotsByParty(bot.party) : [];
    for (const player of [bot, ...partyBots]) {
      if (countedPlayers.has(player.id)) continue; // Avoid counting the same party hunt once per setup slot

      const hunt = player.s.monsterhunt;
      if (!hunt || hunt.c <= 0) continue; // No hunt, or already finished
      if (!types.has(hunt.id)) continue; // Different type
      if (hunt.sn !== serverName) continue; // Different server

      countedPlayers.add(player.id);
      priority += (botOwners.has(player.owner) ? 100 : 50) - hunt.ms / 1_800_000;
    }
  }

  return priority;
}

export function getPriority(bots: PingCompensatedCharacter[], options: PriorityOptions = {}): number {
  if (!options.typeList?.length) return 0;

  const types = new Set(options.typeList);
  const defaultMonsters = options.defaultMonsters ?? botsConfig.defaultMonsters;
  const enableMonsterHunts = options.enableMonsterHunts ?? botsConfig.flags.enableMonsterHunts;

  let priority = getDefaultMonsterPriority(types, defaultMonsters);

  // Increase priority if it's a special monster and one of our bots can see it
  if (
    options.typeList.some((t) => Constants.SPECIAL_MONSTERS_SET.has(t)) &&
    bots.some((bot) => bot.getEntities({ typeList: options.typeList }).length > 0)
  ) {
    priority += SETUP_PRIORITY.specialMonster;
  }

  // Increase priority for active monster hunts in our party on the same server
  if (enableMonsterHunts) {
    priority += getHuntPriority(bots, types);
  }

  return priority;
}
