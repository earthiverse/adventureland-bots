import { Constants, type GData, type GMonster, type MonsterName, type PingCompensatedCharacter } from 'alclient';

import { createAttackStrategy } from '@/setups/class_strategies';
import { ImprovedMoveStrategy } from '@/strategies/move/improved';
import { KiteMoveStrategy } from '@/strategies/move/kite';
import { COMBAT_CLASSES, type Setup, type Setups } from '@/types/setup';
import { canAvoidDreturn, canAvoidReflection, canKite, canSurviveKiteHit, canTankMonster } from '@/utils/combat';
import { getPriority } from '@/utils/priority';

export type MonsterGeneratorGData = Pick<GData, 'maps' | 'monsters'>;

export interface MonsterSetupOverride {
  /** Monsters handled by this override; generated setups for them are skipped unless keepGenerated is true. */
  monsters: readonly MonsterName[];
  /** Custom setups to include for these monsters. */
  setups: Setups;
  /** Keep auto-generated solo setups alongside the custom setups (for example adding a multi-bot setup). */
  keepGenerated?: boolean;
}

function collectOpenMapMonsters(maps: MonsterGeneratorGData['maps']): MonsterName[] {
  const openMonsters = new Set<MonsterName>();

  for (const mapData of Object.values(maps)) {
    if (!mapData || mapData.ignore || mapData.instance) continue;

    for (const spawn of mapData.monsters ?? []) {
      openMonsters.add(spawn.type);
    }
  }

  return [...openMonsters].toSorted((a, b) => a.localeCompare(b));
}

function isAutoGeneratableMonster(monsterName: MonsterName, gMonster: GMonster | undefined): boolean {
  if (!gMonster) return false;
  if (gMonster.xp <= 0) return false; // Skip town pets (kitty/puppy) and zero-XP mobs
  if (Constants.SPECIAL_MONSTERS_SET.has(monsterName)) return false; // Keep special bosses manual
  if (gMonster.abilities && Object.keys(gMonster.abilities).length > 0) return false; // Keep ability mobs manual
  return true;
}

// Physical attacks miss almost every hit above this evasion threshold (for example frog at 99%)
const HIGH_EVASION_THRESHOLD = 95;
// Spread out across lower-HP monsters that die quickly; keep high-HP spawns grouped
const MAX_SPREAD_MONSTER_HP = 5000;

function passesMonsterGuards(bot: PingCompensatedCharacter, gMonster: GMonster): boolean {
  if (gMonster.dreturn && !canAvoidDreturn(bot)) return false;
  if (gMonster.reflection && !canAvoidReflection(bot)) return false;
  if ((gMonster.evasion ?? 0) >= HIGH_EVASION_THRESHOLD && bot.damage_type === 'physical') return false;
  return true;
}

function createGeneratedMonsterSetups(monsterName: MonsterName, gMonster: GMonster): Setups {
  const spread = gMonster.hp <= MAX_SPREAD_MONSTER_HP ? 'auto' : false;
  const improvedMove = new ImprovedMoveStrategy({ spread, type: monsterName });
  const priority = (bots: PingCompensatedCharacter[]): number => getPriority(bots, { typeList: [monsterName] });

  const tankSetup: Setup = {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        require: (bot) => passesMonsterGuards(bot, gMonster) && canTankMonster(bot, monsterName),
        strategies: (ctype) => [createAttackStrategy(ctype, { type: monsterName }), improvedMove],
      },
    ],
    name: monsterName,
    priority,
  };

  if (gMonster.attack <= 0) {
    return [tankSetup];
  }

  const kiteMove = new KiteMoveStrategy({ type: monsterName });
  const kiteSetup: Setup = {
    configs: [
      {
        ctype: COMBAT_CLASSES,
        require: (bot) =>
          passesMonsterGuards(bot, gMonster) &&
          !canTankMonster(bot, monsterName) &&
          canKite(bot, monsterName) &&
          canSurviveKiteHit(bot, monsterName),
        strategies: (ctype) => [createAttackStrategy(ctype, { type: monsterName }), kiteMove],
      },
    ],
    name: `${monsterName} (kite)`,
    priority,
  };

  return [tankSetup, kiteSetup];
}

/**
 * Auto-generate safe solo setups from G.monsters for open-map, non-special,
 * non-ability monsters and merge manual overrides on top.
 */
export function generateMonsterSetups(
  gData: MonsterGeneratorGData,
  overrides: readonly MonsterSetupOverride[] = [],
): Setups {
  const replacedMonsters = new Set<MonsterName>();
  const customSetups: Setups = [];

  for (const override of overrides) {
    customSetups.push(...override.setups);
    if (!override.keepGenerated) {
      for (const monster of override.monsters) {
        replacedMonsters.add(monster);
      }
    }
  }

  const generatedSetups: Setups = [];
  for (const monsterName of collectOpenMapMonsters(gData.maps)) {
    if (replacedMonsters.has(monsterName)) continue;

    const gMonster = gData.monsters[monsterName];
    if (!isAutoGeneratableMonster(monsterName, gMonster)) continue;

    generatedSetups.push(...createGeneratedMonsterSetups(monsterName, gMonster));
  }

  return [...customSetups, ...generatedSetups];
}
