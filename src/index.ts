import AL from 'alclient';

import { botsConfig } from './config/bots';
import { env } from './config/env';
import { ITEM_OVERRIDES } from './config/items';
import { Context } from './context/context';
import { buildSetups } from './setups';
import { createBaseStrategies } from './setups/base_strategies';
import { SetupManager } from './setups/manager';
import { state } from './state/state';
import { buildItemsConfig } from './utils/items/builder';
import { validateItemsConfig } from './utils/items/validate';

// Shut down cleanly on SIGINT (Ctrl+C) and SIGTERM
const shutdownHandlers: (() => void)[] = [() => state.stopAll()];
const runShutdownHandlers = (): void => {
  for (const handler of shutdownHandlers) handler();
};
process.on('SIGINT', () => {
  runShutdownHandlers();
  process.exit(0);
});
process.on('SIGTERM', () => {
  runShutdownHandlers();
  process.exit(0);
});

// Login
await AL.Game.login(env.EMAIL, env.PASSWORD, env.MONGO_URI, true);

// Get game data & prepare the pathfinder
await AL.Game.getGData(true);
await AL.Pathfinder.prepare(AL.Game.G);

// Build and check item rules from game data and manual overrides
const builtItemsConfig = buildItemsConfig(AL.Game.G, ITEM_OVERRIDES);
const {
  config: itemsConfig,
  errors: itemConfigErrors,
  warnings: itemConfigWarnings,
} = validateItemsConfig(builtItemsConfig, AL.Game.G);
for (const warning of itemConfigWarnings) {
  console.warn(`[ItemsConfig] ${warning}`);
}
if (itemConfigErrors.length > 0) {
  throw new Error(`Invalid items config:\n${itemConfigErrors.join('\n')}`);
}

const getBaseStrategies = createBaseStrategies({
  enableMonsterHunts: botsConfig.flags.enableMonsterHunts,
  itemsConfig,
  partyLeader: botsConfig.partyLeader ?? botsConfig.characters[0],
});

// Start configured characters; AL.Game.startCharacter picks each character's class from account data
const contexts: Context[] = [];
for (const characterName of botsConfig.characters) {
  const bot = await AL.Game.startCharacter(characterName, botsConfig.server.region, botsConfig.server.identifier);
  const context = new Context(bot, botsConfig.server.region, botsConfig.server.identifier);
  state.addContext(context);
  contexts.push(context);
}

// Base strategies (shared + class-specific)
for (const context of contexts) {
  for (const strategy of getBaseStrategies(context.bot.ctype)) {
    context.applyStrategy(strategy);
  }
}

const manager = new SetupManager(buildSetups({ gData: AL.Game.G, itemsConfig }));
shutdownHandlers.unshift(() => manager.stop());
manager.start();
