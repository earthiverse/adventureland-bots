import type { ItemName, PingCompensatedCharacter } from 'alclient';

import { REGEN_ITEMS } from '@/config/items';
import type { Strategy, StrategyLoops } from '@/types/strategy';

// Never drink negative potions or rare 10k potions automatically
const BLOCKED_POTIONS = new Set<ItemName>(['hpotx', 'mpotx', 'snakeoil']);

export interface RegenStrategyOptions {
  /**
   * Which potions to drink for regen.
   * Defaults to REGEN_ITEMS (`hpot0`, `hpot1`, `mpot0`, `mpot1`).
   */
  potionsToUse?: readonly ItemName[];
}

export class RegenStrategy<BotType extends PingCompensatedCharacter> implements Strategy<BotType> {
  protected readonly potionsToUse: readonly ItemName[];
  public readonly priority = 10;

  public readonly loops: StrategyLoops<BotType> = {
    regen: {
      fn: (bot) => this.regen(bot),
      getDelay: (bot) => this.getRegenDelay(bot),
    },
  };

  public constructor(options: RegenStrategyOptions = {}) {
    const requested = options.potionsToUse ?? REGEN_ITEMS;
    this.potionsToUse = requested.filter((potion) => !BLOCKED_POTIONS.has(potion));
  }

  protected async regen(bot: BotType): Promise<void> {
    if (!bot.canUse('use_hp')) return; // Can't use

    const missingHP = bot.max_hp - bot.hp;
    const missingMP = bot.max_mp - bot.mp;

    if (missingHP === 0 && missingMP === 0) return; // We have full HP and MP

    let bestHpGain = Math.min(bot.G.skills.regen_hp.output ?? 50, missingHP); // If we use `regen_hp` skill
    let bestMpGain = Math.min(bot.G.skills.regen_mp.output ?? 100, missingMP); // If we use `regen_mp` skill
    let bestCombinedGain = Math.max(bestHpGain, bestMpGain);

    const hpRatio = bot.hp / bot.max_hp;
    const mpRatio = bot.mp / bot.max_mp;

    if (bot.c.town || bot.c.fishing || bot.c.mining || bot.c.pickpocket) {
      // Channeled skills will stop channelling if you use a potion
      return hpRatio <= mpRatio ? bot.regenHP() : bot.regenMP();
    }

    let bestHpSource: ItemName | 'regen_hp' = 'regen_hp';
    let bestMpSource: ItemName | 'regen_mp' = 'regen_mp';
    let bestCombinedSource: ItemName | undefined;

    for (const potion of this.potionsToUse) {
      const itemData = bot.G.items[potion];
      if (!itemData?.gives) continue; // Missing restore info
      if (itemData.gives.some(([, amount]) => amount <= 0)) continue; // Skip negative or zero-gain potions
      if (!bot.hasItem(potion)) continue; // We don't have any

      let hpGain = 0;
      let mpGain = 0;
      for (const [stat, amount] of itemData.gives) {
        if (stat === 'hp') hpGain += Math.min(amount, missingHP);
        else if (stat === 'mp') mpGain += Math.min(amount, missingMP);
      }
      if (hpGain > bestHpGain) {
        bestHpGain = hpGain;
        bestHpSource = potion;
      }
      if (mpGain > bestMpGain) {
        bestMpGain = mpGain;
        bestMpSource = potion;
      }
      const combinedGain = hpGain + mpGain;
      if (combinedGain > bestCombinedGain) {
        bestCombinedGain = combinedGain;
        bestCombinedSource = potion;
      }
    }

    // Our ratios are pretty similar, prefer both
    if (Math.abs(hpRatio - mpRatio) < 0.25 && bestCombinedSource) {
      return this.useFromSmallestStack(bot, bestCombinedSource);
    }

    if (hpRatio <= mpRatio) {
      // HP ratio is the same, or lower than the MP ratio, prefer HP
      return bestHpSource === 'regen_hp' ? bot.regenHP() : this.useFromSmallestStack(bot, bestHpSource);
    }

    // MP ratio is lower, prefer MP
    return bestMpSource === 'regen_mp' ? bot.regenMP() : this.useFromSmallestStack(bot, bestMpSource);
  }

  protected getRegenDelay(bot: BotType): number {
    const cooldown = bot.getCooldown('use_hp');
    return cooldown > 0 ? Math.max(50, cooldown) : 250;
  }

  /**
   * Uses the potion from the stack with the fewest items
   */
  protected async useFromSmallestStack(bot: BotType, potion: ItemName): Promise<void> {
    const potionLocation = bot.locateItem(potion, bot.items, { returnLowestQuantity: true });
    if (potionLocation !== undefined) await bot.usePotion(potionLocation);
  }
}
