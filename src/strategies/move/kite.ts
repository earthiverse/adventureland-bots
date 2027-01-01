import { type Entity, type IPosition, type MonsterName, type PingCompensatedCharacter, Tools } from 'alclient';

import { state } from '@/state/state';
import type { Strategy, StrategyLoops } from '@/types/strategy';
import { ignoreErrors } from '@/utils/errors';
import { findContextSteeringStep, type KiteDirection } from '@/utils/kiting';

export interface KiteMoveStrategyOptions {
  type?: MonsterName | undefined;
  typeList?: MonsterName[] | undefined;
  distance?: number | undefined;
  /** Minimum distance to the next step required to issue a move command (defaults to 1). */
  moveThreshold?: number | undefined;
  /** Distance from spawn center before the tether gently pulls the bot back. */
  maxSpawnDrift?: number | undefined;
}

interface SpawnArea {
  center: IPosition;
  radius: number;
}

/**
 * Find the nearest matching monster spawn center on the bot's current map so
 * kiting stays near the spawn instead of drifting across the map.
 */
function findNearestSpawnArea(
  bot: PingCompensatedCharacter,
  monsterType: MonsterName | undefined,
): SpawnArea | undefined {
  if (!monsterType) return undefined;

  const mapData = bot.G?.maps?.[bot.map];
  if (!mapData?.monsters) return undefined;

  let nearest: SpawnArea | undefined;
  let nearestDistance = Infinity;

  for (const spawn of mapData.monsters) {
    if (spawn.type !== monsterType || !spawn.boundary) continue;

    const [x1, y1, x2, y2] = spawn.boundary;
    const center: IPosition = { map: bot.map, x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    const distance = Tools.distance(bot, center);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = {
        center,
        radius: Math.min(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 2,
      };
    }
  }

  return nearest;
}

export class KiteMoveStrategy<
  BotType extends PingCompensatedCharacter = PingCompensatedCharacter,
> implements Strategy<BotType> {
  protected readonly headings = new Map<string, KiteDirection>();

  public readonly loops: StrategyLoops<BotType> = {
    move: {
      fn: (bot) => this.move(bot),
      getDelay: () => 250,
    },
  };

  public constructor(protected readonly options: KiteMoveStrategyOptions = {}) {}

  protected async move(bot: BotType): Promise<void> {
    if (bot.isDisabled()) return;

    const target = this.getTarget(bot);
    if (!target) {
      const spawnMonster = this.options.type ?? this.options.typeList?.[0];
      if (spawnMonster && !bot.smartMoving) {
        void ignoreErrors(bot.smartMove(spawnMonster, { getWithin: 50 }));
      }
      return;
    }

    if (bot.map !== target.map) {
      if (!bot.smartMoving) {
        void ignoreErrors(
          bot.smartMove(target, {
            getWithin: Math.max(50, bot.range - 25),
            useBlink: true,
          }),
        );
      }
      return;
    }

    const threats = this.getThreats(bot, target);
    const spawnArea = findNearestSpawnArea(bot, target.type);
    const maxSpawnDrift = this.options.maxSpawnDrift ?? (spawnArea ? Math.max(180, spawnArea.radius + 80) : undefined);

    const step = findContextSteeringStep({
      botPosition: bot,
      botRange: bot.range,
      configuredDistance: this.options.distance,
      heading: this.headings.get(bot.id),
      maxSpawnDrift,
      spawnCenter: spawnArea?.center,
      target,
      threats,
    });

    if (!step) {
      // Fall back to pathfinding if every direction around the bot is blocked
      if (!bot.smartMoving) {
        void ignoreErrors(
          bot.smartMove(spawnArea?.center ?? target, {
            avoidTownWarps: true,
            getWithin: Math.max(50, bot.range - 25),
            resolveOnFinalMoveStart: true,
          }),
        );
      }
      return;
    }

    this.headings.set(bot.id, step.heading);

    if (bot.smartMoving) {
      await ignoreErrors(bot.stopSmartMove());
    }

    const distance = Tools.distance(bot, step.position);
    if (distance > (this.options.moveThreshold ?? 1)) {
      await ignoreErrors(bot.move(step.position.x, step.position.y, { resolveOnStart: true }));
    }
  }

  protected getTarget(bot: BotType): Entity | undefined {
    const ignoreIDs = [...state.ignoredMonsters.keys()];
    const aggroTarget = bot.getEntity({
      couldGiveCredit: true,
      ignoreIDs,
      returnNearest: true,
      targetingMe: true,
      type: this.options.type,
      typeList: this.options.typeList,
    });
    if (aggroTarget) return aggroTarget;

    return bot.getEntity({
      ignoreIDs,
      returnNearest: true,
      type: this.options.type,
      typeList: this.options.typeList,
    });
  }

  /**
   * Collect the primary target plus any nearby monsters targeting the bot so
   * Context Steering avoids all incoming threats at once.
   */
  protected getThreats(bot: BotType, target: Entity): Entity[] {
    const byId = new Map<string, Entity>([[target.id, target]]);
    const attackers = bot.getEntities?.({ targetingMe: true, withinRange: Math.max(300, bot.range + 100) }) ?? [];
    for (const attacker of attackers) {
      byId.set(attacker.id, attacker);
    }
    return [...byId.values()];
  }

  public onRemove(bot: BotType): void {
    this.headings.delete(bot.id);
    if (bot.smartMoving) {
      void ignoreErrors(bot.stopSmartMove());
    }
  }
}
