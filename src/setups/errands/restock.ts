import { Constants, type PingCompensatedCharacter } from 'alclient';

import type { ItemsConfig } from '@/types/items';
import type { Setup } from '@/types/setup';
import type { Strategy, StrategyLoops } from '@/types/strategy';
import { ignoreErrors } from '@/utils/errors';
import { buyReplenishablesNearby, findItemNeedingRestockTravel } from '@/utils/items/replenish';
import { SETUP_PRIORITY } from '@/utils/priority';

export interface RestockStrategyOptions {
  config: ItemsConfig;
}

export class RestockStrategy<
  BotType extends PingCompensatedCharacter = PingCompensatedCharacter,
> implements Strategy<BotType> {
  public readonly priority = 50;

  public readonly loops: StrategyLoops<BotType> = {
    move: {
      fn: (bot) => this.restock(bot),
      getDelay: () => 1000,
    },
  };

  public constructor(protected readonly options: RestockStrategyOptions) {}

  protected async restock(bot: BotType): Promise<false | void> {
    if (bot.isDisabled()) return;

    const item = findItemNeedingRestockTravel(bot, this.options.config);
    if (!item) return;

    if (!bot.canBuy(item)) {
      await ignoreErrors(bot.smartMove(item, { getWithin: Constants.NPC_INTERACTION_DISTANCE - 50 }));
    }

    // Buy right away once in range so SetupManager does not switch back to combat before ItemStrategy runs
    if (bot.canBuy(item)) {
      await buyReplenishablesNearby(bot, this.options.config);
    }

    return false;
  }

  public onRemove(bot: BotType): void {
    if (bot.smartMoving) {
      void ignoreErrors(bot.stopSmartMove());
    }
  }
}

/**
 * Create a high-priority 1-bot errand setup that walks to an NPC when any
 * NPC-buyable hold.replenish item drops low.
 */
export function createRestockSetup(itemsConfig: ItemsConfig): Setup {
  const strategy = new RestockStrategy({ config: itemsConfig });
  return {
    configs: [
      {
        require: (bot) => findItemNeedingRestockTravel(bot, itemsConfig) !== undefined,
        strategies: [strategy],
      },
    ],
    name: 'restock',
    priority: SETUP_PRIORITY.restockErrand,
  };
}
