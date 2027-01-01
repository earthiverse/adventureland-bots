import type { CharacterType, ItemName, PingCompensatedCharacter } from 'alclient';

import type { ItemsConfig } from '@/types/items';
import { ignoreErrors } from '@/utils/errors';

export interface ReplenishTarget {
  name: ItemName;
  target: number;
}

// Start a restock trip when stock is at or below this count (scaled down for small targets)
const MAX_LOW_STOCK_THRESHOLD = 10;
// Require enough gold for this many copies before walking to town (scaled down for small targets)
const MAX_MIN_RESTOCK_PURCHASE = 50;

/**
 * List every item with a positive hold.replenish target for the given character class.
 */
export function getReplenishTargets(config: ItemsConfig, ctype: CharacterType): ReplenishTarget[] {
  const targets: ReplenishTarget[] = [];

  for (const [itemName, itemConfig] of Object.entries(config) as [ItemName, ItemsConfig[ItemName]][]) {
    const hold = itemConfig?.hold;
    if (!hold?.replenish || hold.replenish <= 0) continue;
    if (Array.isArray(hold.characterTypes) && !hold.characterTypes.includes(ctype)) continue;

    targets.push({ name: itemName, target: hold.replenish });
  }

  return targets;
}

function getUnitNpcPrice(bot: PingCompensatedCharacter, itemName: ItemName): number {
  const gItem = bot.G.items[itemName];
  return gItem ? gItem.g * (gItem.markup ?? 1) : 0;
}

/**
 * Buy missing hold.replenish items that the bot can already buy from its current spot,
 * splitting available gold evenly by topping up the lowest-count items first.
 */
export async function buyReplenishablesNearby(bot: PingCompensatedCharacter, config: ItemsConfig): Promise<void> {
  const targets = getReplenishTargets(config, bot.ctype);
  const buyable = targets.filter((entry) => bot.countItem(entry.name) < entry.target && bot.canBuy(entry.name));
  if (buyable.length === 0) return;

  const currentCounts = new Map(buyable.map((entry) => [entry.name, bot.countItem(entry.name)]));
  const plannedCounts = new Map(
    buyable.map((entry) => [entry.name, Math.min(entry.target, currentCounts.get(entry.name)!)]),
  );

  // Raise the lowest-count items round by round so gold is shared evenly (for example HP and MP potions)
  let remainingGold = bot.gold;
  while (remainingGold > 0) {
    const stillNeeded = buyable.filter((entry) => plannedCounts.get(entry.name)! < entry.target);
    if (stillNeeded.length === 0) break;

    const lowestCount = Math.min(...stillNeeded.map((entry) => plannedCounts.get(entry.name)!));
    const lowestItems = stillNeeded.filter((entry) => plannedCounts.get(entry.name) === lowestCount);

    const higherPlanned = stillNeeded
      .map((entry) => plannedCounts.get(entry.name)!)
      .filter((count) => count > lowestCount);
    const lowestTargets = lowestItems.map((entry) => entry.target);
    const nextMilestone = Math.min(...lowestTargets, ...higherPlanned);

    const gap = nextMilestone - lowestCount;
    const costPerRound = lowestItems.reduce((sum, entry) => sum + getUnitNpcPrice(bot, entry.name), 0);
    if (costPerRound <= 0) break;

    const roundsToBuy = Math.min(gap, Math.floor(remainingGold / costPerRound));
    if (roundsToBuy <= 0) break;

    for (const entry of lowestItems) {
      plannedCounts.set(entry.name, lowestCount + roundsToBuy);
    }
    remainingGold -= roundsToBuy * costPerRound;
  }

  for (const entry of buyable) {
    const numToBuy = plannedCounts.get(entry.name)! - currentCounts.get(entry.name)!;
    if (numToBuy > 0) {
      await ignoreErrors(bot.buy(entry.name, numToBuy));
    }
  }
}

/**
 * Return the first replenish item that is low enough to justify walking to an NPC.
 * Skips items when the bot has a computer (ItemStrategy buys remotely) or cannot buy enough from any NPC.
 */
export function findItemNeedingRestockTravel(bot: PingCompensatedCharacter, config: ItemsConfig): ItemName | undefined {
  if (bot.hasItem('computer') || bot.hasItem('supercomputer')) return undefined; // Can buy remotely without moving

  for (const { name, target } of getReplenishTargets(config, bot.ctype)) {
    const count = bot.countItem(name);
    const lowThreshold = Math.min(MAX_LOW_STOCK_THRESHOLD, Math.floor(target / 2));
    if (count > lowThreshold) continue;

    const minPurchase = Math.min(MAX_MIN_RESTOCK_PURCHASE, target - count);
    if (minPurchase <= 0) continue;

    if (bot.canBuy(name, { ignoreLocation: true, quantity: minPurchase })) {
      return name;
    }
  }

  return undefined;
}
