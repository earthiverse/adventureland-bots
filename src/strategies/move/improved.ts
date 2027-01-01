import {
  type Entity,
  type GetEntitiesFilters,
  type IPosition,
  type MonsterName,
  Pathfinder,
  type PingCompensatedCharacter,
  type Player,
  Tools,
} from 'alclient';

import { botsConfig } from '@/config/bots';
import { state } from '@/state/state';
import type { Strategy, StrategyLoops } from '@/types/strategy';
import { ignoreErrors } from '@/utils/errors';
import {
  APPROACH_MOVE_DEADBAND,
  clipSegmentToAttackRange,
  collectMonsterSpawns,
  findApproachPoint,
  getSafeAttackRange,
  getSameMapAvoidMaps,
  isAlreadySmartMovingNear,
  moveToOffscreenOrSpawn,
  normalizeMonsterTypes,
  offsetPositionForParty,
  type PositionOffset,
  predictTargetPosition,
  PREMOVE_DEADBAND,
  shouldPreMoveWhileAttacking,
  shouldSendDirectMove,
  shouldSpreadForTargets,
  sortSpawnsForBot,
  sortTargetsByPriority,
  type SpreadMode,
  tryWarriorCharge,
  tryWarriorDash,
} from '@/utils/movement';

const DEFAULT_HEAL_MOVE_HP_RATIO = 0.5;
const HEAL_RANGE_BUFFER = 25;

export interface ImprovedMoveStrategyOptions {
  type?: MonsterName | undefined;
  typeList?: MonsterName[] | undefined;
  /** Position to wait at instead of monster spawns when no targets are visible. */
  idlePosition?: IPosition | undefined;
  /** Coordinate offset applied to spawn or idle waiting positions. */
  offset?: PositionOffset | undefined;
  /** Spread targets across party members: false (default), true, or 'auto' for fast-kill mobs. */
  spread?: SpreadMode | undefined;
  /**
   * Move into Priest heal range below this HP ratio (defaults to 0.5 when a party Priest exists).
   * Set to false to disable healing movement.
   */
  healMoveHpRatio?: number | false | undefined;
  /** Minimum MP to keep before Warrior dash. Defaults to botsConfig.combat.reserveMp. */
  reserveMp?: number | undefined;
  /** Disable Warrior dash and charge skills during movement. */
  disableMobilitySkills?: boolean | undefined;
  /** Whether to require targets to be able to give credit. Defaults to true. */
  couldGiveCredit?: boolean | undefined;
}

export class ImprovedMoveStrategy<
  BotType extends PingCompensatedCharacter = PingCompensatedCharacter,
> implements Strategy<BotType> {
  public readonly types: MonsterName[];
  public readonly spread: SpreadMode;

  // Resolved lazily because strategies are often constructed before Pathfinder.prepare runs
  protected baseSpawns: IPosition[] | undefined;
  protected readonly botSpawns = new Map<string, IPosition[]>();

  public readonly loops: StrategyLoops<BotType> = {
    move: {
      fn: (bot) => this.move(bot),
      getDelay: () => 250,
    },
  };

  public constructor(protected readonly options: ImprovedMoveStrategyOptions = {}) {
    if (typeof options.healMoveHpRatio === 'number' && (options.healMoveHpRatio <= 0 || options.healMoveHpRatio >= 1)) {
      throw new Error('healMoveHpRatio must be > 0 and < 1');
    }

    this.types = normalizeMonsterTypes(options.type, options.typeList);
    this.spread = options.spread ?? false;
  }

  public onApply(bot: BotType): void {
    this.botSpawns.set(bot.id, sortSpawnsForBot(bot, this.getBaseSpawns()));
  }

  public onRemove(bot: BotType): void {
    this.botSpawns.delete(bot.id);
    if (!bot.smartMoving) return;
    void ignoreErrors(bot.stopSmartMove());
  }

  protected async move(bot: BotType): Promise<void> {
    if (bot.isDisabled()) return;
    if (!Pathfinder.canStand(bot) && bot.moving) return; // Let unstuck or cheat movement finish
    if (bot.s?.dash && bot.moving) return; // Do not cancel an in-flight Warrior dash

    // Regroup with party Priest when low on HP
    const didMoveForHeal = await this.tryHealMove(bot);
    if (didMoveForHeal) return;

    // Query filtered targets and fall back to offscreen or spawn travel when none are visible
    const entityFilters = this.getEntityFilters();
    const visibleTargets = bot.getEntities(entityFilters);
    if (visibleTargets.length === 0) {
      await moveToOffscreenOrSpawn(bot, {
        disableMobilitySkills: this.options.disableMobilitySkills,
        entityFilters,
        getSpawns: () => this.getSpawnsForBot(bot),
        types: this.types,
      });
      return;
    }

    // Order targets by type priority and optional walkable Voronoi spreading
    const sortedTargets = this.sortVisibleTargets(bot, visibleTargets);
    const primary = sortedTargets[0];
    if (!primary) return;

    const safeRange = getSafeAttackRange(bot.range);
    if (Tools.distance(bot, primary) > safeRange) {
      await this.approachTarget(bot, primary, safeRange);
      return;
    }

    await this.preMoveWhileAttacking(bot, primary, sortedTargets, safeRange);
  }

  protected getEntityFilters(): GetEntitiesFilters {
    return {
      canDamage: true,
      couldBurnToDeath: false,
      couldDieToProjectiles: false,
      couldGiveCredit: this.options.couldGiveCredit ?? true,
      ignoreIDs: [...state.ignoredMonsters.keys()],
      type: this.options.type,
      typeList: this.options.typeList,
      willBurnToDeath: false,
      willDieToProjectiles: false,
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

  protected sortVisibleTargets(bot: BotType, visibleTargets: Entity[]): Entity[] {
    const topTarget = this.findHighestPriorityTarget(visibleTargets);
    const isSpreading = Boolean(topTarget && shouldSpreadForTargets(this.spread, bot, topTarget));
    const friends = isSpreading ? this.getSameMapFriends(bot) : [];

    return sortTargetsByPriority(bot, visibleTargets, this.types, {
      friends,
      spread: isSpreading,
    });
  }

  protected findHighestPriorityTarget(targets: readonly Entity[]): Entity | undefined {
    let best: Entity | undefined;
    let bestIndex = Infinity;
    for (const target of targets) {
      const index = this.types.indexOf(target.type);
      const rank = index === -1 ? Infinity : index;
      if (!best || rank < bestIndex) {
        best = target;
        bestIndex = rank;
      }
    }
    return best;
  }

  protected getSameMapFriends(bot: BotType): IPosition[] {
    const byId = new Map<string, IPosition>();
    const partyPlayers = bot.getPlayers?.({ isPartyMember: true }) ?? [];
    for (const player of partyPlayers) {
      if (player.id === bot.id || player.map !== bot.map) continue;
      byId.set(player.id, player);
    }

    for (const teammate of state.bots) {
      if (teammate.id === bot.id || !teammate.ready) continue;
      if (teammate.map !== bot.map || teammate.in !== bot.in) continue;
      const isSameServer =
        teammate.serverData?.region === bot.serverData?.region && teammate.serverData?.name === bot.serverData?.name;
      if (!isSameServer) continue;
      byId.set(teammate.id, teammate);
    }

    return [...byId.values()];
  }

  protected async tryHealMove(bot: BotType): Promise<boolean> {
    if (this.options.healMoveHpRatio === false) return false;

    const hpRatio = this.options.healMoveHpRatio ?? DEFAULT_HEAL_MOVE_HP_RATIO;
    let destination: Player | undefined;
    let healRange = 0;

    if (bot.ctype === 'priest') {
      const injuredFriend = bot.getPlayer?.({ isDead: false, isPartyMember: true, returnLowestHP: true });
      if (injuredFriend && injuredFriend.hp < injuredFriend.max_hp * hpRatio) {
        destination = injuredFriend;
        healRange = bot.range;
      }
    } else if (bot.hp < bot.max_hp * hpRatio) {
      const priest = bot.getPlayer?.({ ctype: 'priest', isDead: false, isPartyMember: true, returnNearest: true });
      if (priest) {
        destination = priest;
        healRange = priest.range;
      }
    }

    if (!destination) return false;
    if (Tools.distance(bot, destination) <= healRange) return false; // Already within healing range

    const stopRange = Math.max(25, healRange - HEAL_RANGE_BUFFER);
    if (Pathfinder.canWalkPath(bot, destination)) {
      const point = findApproachPoint(bot, destination, destination, stopRange);
      if (shouldSendDirectMove(bot, point, APPROACH_MOVE_DEADBAND)) {
        if (bot.smartMoving) await ignoreErrors(bot.stopSmartMove());
        void ignoreErrors(bot.move(point.x, point.y, { resolveOnStart: true }));
      }
      return true;
    }

    if (!isAlreadySmartMovingNear(bot, destination)) {
      void ignoreErrors(
        bot.smartMove(destination, {
          avoidTownWarps: bot.targets > 0,
          getWithin: stopRange,
          resolveOnFinalMoveStart: true,
        }),
      );
    }
    return true;
  }

  protected async approachTarget(bot: BotType, primary: Entity, safeRange: number): Promise<void> {
    const aimPosition = predictTargetPosition(primary);

    if (!this.options.disableMobilitySkills) {
      tryWarriorCharge(bot, aimPosition);
      const reserveMp = this.options.reserveMp ?? botsConfig.combat.reserveMp;
      const didDash = await tryWarriorDash(bot, aimPosition, safeRange, reserveMp);
      if (didDash) return;
    }

    if (Pathfinder.canWalkPath(bot, aimPosition)) {
      const approachPoint = findApproachPoint(bot, primary, aimPosition, safeRange);
      if (shouldSendDirectMove(bot, approachPoint, APPROACH_MOVE_DEADBAND)) {
        if (bot.smartMoving) await ignoreErrors(bot.stopSmartMove());
        void ignoreErrors(bot.move(approachPoint.x, approachPoint.y, { resolveOnStart: true }));
      }
      return;
    }

    if (isAlreadySmartMovingNear(bot, primary)) return;

    void ignoreErrors(
      bot.smartMove(primary, {
        avoidMaps: getSameMapAvoidMaps(bot),
        avoidTownWarps: true,
        getWithin: safeRange,
        resolveOnFinalMoveStart: true,
      }),
    );
  }

  protected async preMoveWhileAttacking(
    bot: BotType,
    primary: Entity,
    sortedTargets: readonly Entity[],
    safeRange: number,
  ): Promise<void> {
    let inRangeCount = 0;
    let nextOutOfRange: Entity | undefined;
    for (const target of sortedTargets) {
      const distance = Tools.distance(bot, target);
      if (distance <= bot.range) inRangeCount++;
      if (!nextOutOfRange && target !== primary && distance > safeRange) {
        nextOutOfRange = target;
      }
    }

    if (!shouldPreMoveWhileAttacking(bot, primary, inRangeCount)) return;

    const closestSpawn = this.getSpawnsForBot(bot)[0];
    let nextGoal: IPosition | undefined;
    if (nextOutOfRange) {
      nextGoal = predictTargetPosition(nextOutOfRange);
    } else if (closestSpawn && closestSpawn.map === bot.map) {
      nextGoal = offsetPositionForParty(closestSpawn, bot);
    }

    if (!nextGoal || nextGoal.map !== bot.map) return;
    // Only pre-move along direct walkable sight so bots do not drag aggro toward walls
    if (!Pathfinder.canWalkPath(bot, nextGoal)) return;

    const clippedStep = clipSegmentToAttackRange(bot, primary, nextGoal, safeRange);
    if (!clippedStep) return;
    if (!Pathfinder.canStand(clippedStep) || !Pathfinder.canWalkPath(bot, clippedStep)) return;
    if (!shouldSendDirectMove(bot, clippedStep, PREMOVE_DEADBAND)) return;

    if (bot.smartMoving) await ignoreErrors(bot.stopSmartMove());
    void ignoreErrors(bot.move(clippedStep.x, clippedStep.y, { resolveOnStart: true }));
  }
}
