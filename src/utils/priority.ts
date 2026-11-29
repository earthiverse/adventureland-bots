import { Constants, type MonsterName, type PingCompensatedCharacter } from 'alclient';

import { botsConfig } from '@/config/bots';
import { state } from '@/state/state';

export interface PriorityOptions {
  typeList?: MonsterName[];
  defaultMonsters?: readonly MonsterName[];
  enableMonsterHunts?: boolean;
}

function getDefaultMonsterPriority(types: ReadonlySet<MonsterName>, defaultMonsters: readonly MonsterName[]): number {
  const bestIndex = defaultMonsters.findIndex((monster) => types.has(monster));
  // Strictly descending score in (0, 10] so fallback defaults stay positive and below hunt priority
  return bestIndex === -1 ? 0 : 10 / (bestIndex + 1);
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
    priority += 1000;
  }

  // Increase priority for active monster hunts in our party on the same server
  if (enableMonsterHunts) {
    priority += getHuntPriority(bots, types);
  }

  return priority;
}
