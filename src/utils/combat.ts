import { type MonsterName, type PingCompensatedCharacter, Tools } from 'alclient';

// Conservative solo HP/s ceiling for tanking with potions (leaving cooldown room for MP potions)
const DEFAULT_MAX_TANKABLE_DPS = 120;

export type TankCheckBot = Pick<PingCompensatedCharacter, 'G' | 'armor' | 'max_hp' | 'resistance'>;

/**
 * Check whether a character can attack without triggering physical damage return (dreturn).
 */
export function canAvoidDreturn(bot: Pick<PingCompensatedCharacter, 'damage_type' | 'range'>): boolean {
  return bot.damage_type !== 'physical' || bot.range >= 75;
}

/**
 * Check whether a character can attack without triggering magical reflection.
 */
export function canAvoidReflection(bot: Pick<PingCompensatedCharacter, 'damage_type'>): boolean {
  return bot.damage_type !== 'magical';
}

/**
 * Estimate mitigated damage from a single monster hit using Adventure Land's defense formula.
 */
export function getIncomingHitDamage(bot: TankCheckBot, monsterName: MonsterName): number {
  const gMonster = bot.G.monsters[monsterName];
  if (!gMonster || gMonster.attack <= 0) return 0;

  if (gMonster.damage_type === 'physical') {
    const defense = bot.armor - (gMonster.apiercing ?? 0);
    return gMonster.attack * Tools.damage_multiplier(defense);
  }

  if (gMonster.damage_type === 'magical') {
    const defense = bot.resistance - (gMonster.rpiercing ?? 0);
    return gMonster.attack * Tools.damage_multiplier(defense);
  }

  return gMonster.attack;
}

/**
 * Check whether a solo character can safely tank a monster with potions.
 */
export function canTankMonster(
  bot: TankCheckBot,
  monsterName: MonsterName,
  maxTankableDps = DEFAULT_MAX_TANKABLE_DPS,
): boolean {
  const hitDamage = getIncomingHitDamage(bot, monsterName);
  if (hitDamage <= 0) return true;

  const frequency = bot.G.monsters[monsterName]?.frequency ?? 1;
  return hitDamage * 4 <= bot.max_hp && hitDamage * frequency <= maxTankableDps;
}

/**
 * Check whether a character can survive at least two stray hits while kiting.
 */
export function canSurviveKiteHit(bot: TankCheckBot, monsterName: MonsterName): boolean {
  const hitDamage = getIncomingHitDamage(bot, monsterName);
  return hitDamage * 2 <= bot.max_hp;
}

/**
 * Check whether a character outranges and outruns a monster enough to kite it.
 */
export function canKite(
  bot: Pick<PingCompensatedCharacter, 'G' | 'speed' | 'range'>,
  monsterName: MonsterName,
): boolean {
  const gMonster = bot.G.monsters[monsterName];
  if (!gMonster) return false;

  const chaseSpeed = Math.max(gMonster.charge ?? 0, gMonster.speed);
  return bot.range > gMonster.range && bot.speed > chaseSpeed;
}
