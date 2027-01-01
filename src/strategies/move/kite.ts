import {
  type Entity,
  type GetEntitiesFilters,
  type IPosition,
  type MonsterName,
  type PingCompensatedCharacter,
  Tools,
} from 'alclient';

import { state } from '@/state/state';
import type { Strategy, StrategyLoops } from '@/types/strategy';
import { ignoreErrors } from '@/utils/errors';
import { findContextSteeringStep, type KiteDirection } from '@/utils/kiting';
import {
  collectMonsterSpawns,
  moveToOffscreenOrSpawn,
  normalizeMonsterTypes,
  type PositionOffset,
  sortSpawnsForBot,
  sortTargetsByPriority,
} from '@/utils/movement';

export interface KiteMoveStrategyOptions {
  type?: MonsterName | undefined;
  typeList?: MonsterName[] | undefined;
  distance?: number | undefined;
  /** Minimum distance to the next step required to issue a move command (defaults to 1). */
  moveThreshold?: number | undefined;
  /** Distance from spawn center before the tether gently pulls the bot back. */
  maxSpawnDrift?: number | undefined;
  /** Position to wait at instead of monster spawns when no targets are visible. */
  idlePosition?: IPosition | undefined;
  /** Coordinate offset applied to spawn or idle waiting positions. */
  offset?: PositionOffset | undefined;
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
  public readonly types: MonsterName[];

  protected readonly headings = new Map<string, KiteDirection>();
  // Resolved lazily because strategies are often constructed before Pathfinder.prepare runs
  protected baseSpawns: IPosition[] | undefined;
  protected readonly botSpawns = new Map<string, IPosition[]>();

  public readonly loops: StrategyLoops<BotType> = {
    move: {
      fn: (bot) => this.move(bot),
      getDelay: () => 250,
    },
  };

  public constructor(protected readonly options: KiteMoveStrategyOptions = {}) {
    this.types = normalizeMonsterTypes(options.type, options.typeList);
  }

  public onApply(bot: BotType): void {
    this.botSpawns.set(bot.id, sortSpawnsForBot(bot, this.getBaseSpawns()));
  }

  protected async move(bot: BotType): Promise<void> {
    if (bot.isDisabled()) return;

    const target = this.getTarget(bot);
    if (!target) {
      await moveToOffscreenOrSpawn(bot, {
        entityFilters: this.getEntityFilters(),
        getSpawns: () => this.getSpawnsForBot(bot),
        types: this.types,
      });
      return;
    }

    if (bot.map !== target.map) {
      if (!bot.smartMoving) {
        void ignoreErrors(
          bot.smartMove(target, {
            avoidTownWarps: bot.targets > 0,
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

  protected getEntityFilters(): GetEntitiesFilters {
    return {
      ignoreIDs: [...state.ignoredMonsters.keys()],
      type: this.options.type,
      typeList: this.options.typeList,
    };
  }

  protected getBaseSpawns(): IPosition[] {
    if (!this.baseSpawns) {
      this.baseSpawns = collectMonsterSpawns(this.types, {
        idlePosition: this.options.idlePosition,
        offset: this.options.offset,
      });
    }
    return this.baseSpawns;
  }

  protected getSpawnsForBot(bot: BotType): IPosition[] {
    const existing = this.botSpawns.get(bot.id);
    if (existing) return existing;

    const sorted = sortSpawnsForBot(bot, this.getBaseSpawns());
    this.botSpawns.set(bot.id, sorted);
    return sorted;
  }

  protected getTarget(bot: BotType): Entity | undefined {
    const baseFilters = this.getEntityFilters();
    const aggroTargets = bot.getEntities({
      ...baseFilters,
      couldGiveCredit: true,
      targetingMe: true,
    });
    if (aggroTargets.length > 0) {
      return sortTargetsByPriority(bot, aggroTargets, this.types)[0];
    }

    const visibleTargets = bot.getEntities(baseFilters);
    return sortTargetsByPriority(bot, visibleTargets, this.types)[0];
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
    this.botSpawns.delete(bot.id);
    if (bot.smartMoving) {
      void ignoreErrors(bot.stopSmartMove());
    }
  }
}
