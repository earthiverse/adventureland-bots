import {
  type Entity,
  type GetEntitiesFilters,
  type IPosition,
  type MapName,
  type MonsterName,
  type NodeData,
  Pathfinder,
  type PingCompensatedCharacter,
  type ServerData,
  type ServerInfoDataLive,
  type SmartMoveOptions,
  Tools,
  type Warrior,
} from 'alclient';

import { state } from '@/state/state';
import { ignoreErrors } from '@/utils/errors';

// Stay slightly inside attack range so monster movement does not drop attacks
export const APPROACH_RANGE_BUFFER = 15;
// Skip resending approach moves when the destination shifts only slightly
export const APPROACH_MOVE_DEADBAND = 15;
// Skip tiny creep adjustments while already attacking
export const PREMOVE_DEADBAND = 25;
// Only creep away from a chasing melee target once it is close to dying
export const PREMOVE_DYING_SECONDS = 2.5;
// Monsters at or above this range stand and shoot instead of getting dragged
export const PREMOVE_RANGED_THRESHOLD = 100;
// Auto-spread activates only when the bot kills the monster in a few hits
export const SPREAD_MAX_HITS = 4;
// Server rejects dashes shorter than 10 units and longer than 50 units
export const WARRIOR_DASH_MIN_DISTANCE = 10;
export const WARRIOR_DASH_MAX_DISTANCE = 49.9;
// Avoid spending the 40s charge cooldown on short steps
export const WARRIOR_CHARGE_MIN_DISTANCE = 60;
// Cap spiral search so tight corridors cannot loop forever
const MAX_PARTY_OFFSET_STEPS = 24;
const DEFAULT_DASH_MP_COST = 120;
const SMART_MOVE_SAME_DESTINATION_THRESHOLD = 25;
const DEFAULT_LEAD_SECONDS = 0.35;

export type SpreadMode = boolean | 'auto';

export interface PositionOffset {
  x?: number | undefined;
  y?: number | undefined;
}

export interface HitboxEntity {
  x: number;
  y: number;
  width?: number | undefined;
  height?: number | undefined;
  map?: MapName | undefined;
  in?: string | undefined;
}

export interface MovingTarget extends HitboxEntity {
  moving?: boolean | undefined;
  going_x?: number | undefined;
  going_y?: number | undefined;
  speed?: number | undefined;
  charge?: number | undefined;
  target?: string | undefined;
}

export interface DirectMoveBot {
  x: number;
  y: number;
  going_x: number;
  going_y: number;
  moving: boolean;
  smartMoving?: IPosition | undefined;
}

export interface PartyOffsetBot {
  id: string;
  party?: string | undefined;
  partyData?: { list?: string[] | undefined } | undefined;
  players?: ReadonlyMap<string, unknown> | undefined;
}

export interface OffscreenLookupBot {
  S?: Partial<Record<MonsterName, unknown>> | undefined;
  id: string;
  in?: string | undefined;
  map: MapName;
  serverData?: Pick<ServerData, 'name' | 'region'> | undefined;
  x: number;
  y: number;
}

export interface SortTargetsOptions {
  spread?: boolean | undefined;
  friends?: readonly IPosition[] | undefined;
  canWalkPath?: ((from: IPosition, to: IPosition) => boolean) | undefined;
}

export interface MoveToOffscreenOrSpawnOptions {
  types: readonly MonsterName[];
  getSpawns: () => readonly IPosition[];
  entityFilters?: GetEntitiesFilters | undefined;
  bots?: readonly PingCompensatedCharacter[] | undefined;
  disableMobilitySkills?: boolean | undefined;
}

export function normalizeMonsterTypes(type?: MonsterName, typeList?: readonly MonsterName[]): MonsterName[] {
  const result: MonsterName[] = [];
  if (type) result.push(type);
  if (typeList) {
    for (const monsterType of typeList) {
      if (!result.includes(monsterType)) result.push(monsterType);
    }
  }
  return result;
}

export function getSafeAttackRange(botRange: number, buffer = APPROACH_RANGE_BUFFER): number {
  return Math.max(10, botRange - Math.min(buffer, botRange * 0.25));
}

export function getHitboxDistanceAt(
  bot: Pick<HitboxEntity, 'height' | 'in' | 'map' | 'width'>,
  point: Pick<IPosition, 'x' | 'y'>,
  target: HitboxEntity,
): number {
  return Tools.distance(
    { height: bot.height, in: bot.in, map: bot.map, width: bot.width, x: point.x, y: point.y },
    target,
  );
}

/**
 * Project a moving monster slightly forward along its current travel segment so
 * approaching bots intercept it instead of trailing behind.
 */
export function predictTargetPosition(
  target: MovingTarget,
  leadSeconds = DEFAULT_LEAD_SECONDS,
  canStand: (position: IPosition) => boolean = (position) => Pathfinder.canStand(position),
): IPosition {
  const basePosition: IPosition = { map: target.map, x: target.x, y: target.y };
  if (!target.moving || target.going_x === undefined || target.going_y === undefined) {
    return basePosition;
  }

  const dx = target.going_x - target.x;
  const dy = target.going_y - target.y;
  const remainingDistance = Math.hypot(dx, dy);
  if (remainingDistance < 1) return basePosition;

  const moveSpeed = target.target ? (target.charge ?? target.speed ?? 0) : (target.speed ?? 0);
  if (moveSpeed <= 0) return basePosition;

  const step = Math.min(remainingDistance, moveSpeed * leadSeconds);
  const predicted: IPosition = {
    map: target.map,
    x: target.x + (dx / remainingDistance) * step,
    y: target.y + (dy / remainingDistance) * step,
  };
  return canStand(predicted) ? predicted : basePosition;
}

/**
 * Find the earliest point along [bot -> aimPosition] where hitbox distance to
 * target stays inside safeRange, so ranged bots stop at range instead of walking onto the mob.
 */
export function findApproachPoint(
  bot: HitboxEntity,
  target: HitboxEntity,
  aimPosition: IPosition,
  safeRange: number,
): IPosition {
  const distance = Math.hypot(aimPosition.x - bot.x, aimPosition.y - bot.y);
  if (distance < 1) return { map: bot.map, x: bot.x, y: bot.y };

  const distanceAt = (t: number): number =>
    getHitboxDistanceAt(
      bot,
      { x: bot.x + (aimPosition.x - bot.x) * t, y: bot.y + (aimPosition.y - bot.y) * t },
      target,
    );

  if (distanceAt(0) <= safeRange) return { map: bot.map, x: bot.x, y: bot.y }; // Already inside range
  if (distanceAt(1) > safeRange) return { map: bot.map, x: aimPosition.x, y: aimPosition.y };

  let low = 0;
  let high = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    if (distanceAt(mid) <= safeRange) high = mid;
    else low = mid;
  }

  return {
    map: bot.map,
    x: bot.x + (aimPosition.x - bot.x) * high,
    y: bot.y + (aimPosition.y - bot.y) * high,
  };
}

/**
 * Find the furthest point along [bot -> goal] that keeps hitbox distance to
 * anchor within safeRange so bots can creep toward the next target while attacking.
 */
export function clipSegmentToAttackRange(
  bot: HitboxEntity,
  anchor: HitboxEntity,
  goal: IPosition,
  safeRange: number,
): IPosition | undefined {
  const distance = Math.hypot(goal.x - bot.x, goal.y - bot.y);
  if (distance < 1) return undefined;

  const distanceAt = (t: number): number =>
    getHitboxDistanceAt(bot, { x: bot.x + (goal.x - bot.x) * t, y: bot.y + (goal.y - bot.y) * t }, anchor);

  if (distanceAt(1) <= safeRange) {
    return { map: bot.map, x: goal.x, y: goal.y };
  }

  // Box-to-box distance is convex along a line segment, so ternary search finds the closest point
  let low = 0;
  let high = 1;
  for (let i = 0; i < 16; i++) {
    const m1 = low + (high - low) / 3;
    const m2 = high - (high - low) / 3;
    if (distanceAt(m1) <= distanceAt(m2)) high = m2;
    else low = m1;
  }

  const closestT = (low + high) / 2;
  if (distanceAt(closestT) > safeRange) return undefined;

  // Binary search the furthest point past closestT that still stays inside safeRange
  low = closestT;
  high = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    if (distanceAt(mid) <= safeRange) low = mid;
    else high = mid;
  }

  if (low <= 0.01) return undefined;
  return {
    map: bot.map,
    x: bot.x + (goal.x - bot.x) * low,
    y: bot.y + (goal.y - bot.y) * low,
  };
}

export function shouldSendDirectMove(
  bot: DirectMoveBot,
  destination: Pick<IPosition, 'x' | 'y'>,
  deadband: number,
): boolean {
  if (Math.hypot(bot.x - destination.x, bot.y - destination.y) < deadband * 0.6) {
    return false; // Already standing close enough
  }
  const isGlidingNearTarget =
    bot.moving && !bot.smartMoving && Math.hypot(bot.going_x - destination.x, bot.going_y - destination.y) < deadband;
  return !isGlidingNearTarget;
}

export function isAlreadySmartMovingNear(
  bot: Pick<PingCompensatedCharacter, 'map'> & { smartMoving?: IPosition | undefined },
  destination: IPosition,
  threshold = SMART_MOVE_SAME_DESTINATION_THRESHOLD,
): boolean {
  if (!bot.smartMoving) return false;
  const targetMap = destination.map ?? bot.map;
  return (
    bot.smartMoving.map === targetMap &&
    Math.hypot(bot.smartMoving.x - destination.x, bot.smartMoving.y - destination.y) < threshold
  );
}

function getPartyOffsetIndex(bot: PartyOffsetBot): number {
  const partyList = bot.party ? bot.partyData?.list : undefined;
  if (partyList) {
    const partyIndex = partyList.indexOf(bot.id);
    if (partyIndex !== -1) return partyIndex;
  }

  const ids = [...(bot.players?.keys() ?? []), bot.id].toSorted((a, b) => a.localeCompare(b));
  return Math.max(0, ids.indexOf(bot.id));
}

function getSpiralPoint(origin: IPosition, stepIndex: number, offsetAmount: number): IPosition {
  const ring = Math.floor((Math.sqrt(stepIndex + 1) - 1) / 2) + 1;
  const ringStart = 4 * ring * (ring - 1);
  const edgeLength = ring * 2;
  const positionInRing = (1 + stepIndex - ringStart) % (ring * 8);
  const side = Math.floor(positionInRing / edgeLength);

  switch (side) {
    case 0: {
      return {
        in: origin.in,
        map: origin.map,
        x: origin.x + offsetAmount * (positionInRing - ring),
        y: origin.y + offsetAmount * -ring,
      };
    }
    case 1: {
      return {
        in: origin.in,
        map: origin.map,
        x: origin.x + offsetAmount * ring,
        y: origin.y + offsetAmount * ((positionInRing % edgeLength) - ring),
      };
    }
    case 2: {
      return {
        in: origin.in,
        map: origin.map,
        x: origin.x + offsetAmount * (ring - (positionInRing % edgeLength)),
        y: origin.y + offsetAmount * ring,
      };
    }
    default: {
      return {
        in: origin.in,
        map: origin.map,
        x: origin.x + offsetAmount * -ring,
        y: origin.y + offsetAmount * (ring - (positionInRing % edgeLength)),
      };
    }
  }
}

/**
 * Offset a waiting spot in a spiral around the center so party members do not
 * stack on top of the same pixel when idle at a spawn.
 */
export function offsetPositionForParty(
  position: IPosition,
  bot: PartyOffsetBot,
  offsetAmount = 20,
  canStand: (candidate: IPosition) => boolean = (candidate) => Pathfinder.canStand(candidate),
): IPosition {
  const offsetIndex = getPartyOffsetIndex(bot);
  if (offsetIndex === 0) return { ...position }; // Leader holds the center

  const neededWalkableSpots = offsetIndex;
  let walkableCount = 0;
  for (let step = 0; step < MAX_PARTY_OFFSET_STEPS; step++) {
    const candidate = getSpiralPoint(position, step, offsetAmount);
    if (!canStand(candidate)) continue;

    walkableCount++;
    if (walkableCount === neededWalkableSpots) return candidate;
  }

  return { ...position };
}

export function shouldSpreadForTargets(
  spreadMode: SpreadMode,
  bot: Pick<PingCompensatedCharacter, 'attack'>,
  primaryTarget: Pick<Entity, 'max_hp'>,
): boolean {
  return typeof spreadMode === 'boolean' ? spreadMode : primaryTarget.max_hp <= bot.attack * SPREAD_MAX_HITS;
}

function getMinSquaredDistanceToFriends(target: IPosition, friends: readonly IPosition[]): number {
  let minDistanceSq = Infinity;
  for (const friend of friends) {
    const distanceSq = Tools.squaredDistance(friend, target);
    if (distanceSq < minDistanceSq) minDistanceSq = distanceSq;
  }
  return minDistanceSq;
}

function compareVoronoiSpread(
  bot: IPosition,
  friends: readonly IPosition[],
  a: IPosition,
  b: IPosition,
  canWalkPath: (from: IPosition, to: IPosition) => boolean,
): number {
  // Keep spreading inside the bot's open area instead of sending bots through cave hallways
  const isWalkableA = canWalkPath(bot, a);
  const isWalkableB = canWalkPath(bot, b);
  if (isWalkableA !== isWalkableB) return isWalkableA ? -1 : 1;

  const distA = Tools.squaredDistance(bot, a);
  const distB = Tools.squaredDistance(bot, b);
  const minFriendA = getMinSquaredDistanceToFriends(a, friends);
  const minFriendB = getMinSquaredDistanceToFriends(b, friends);

  const isClosestToA = distA <= minFriendA;
  const isClosestToB = distB <= minFriendB;
  if (isClosestToA && !isClosestToB) return -1;
  if (!isClosestToA && isClosestToB) return 1;
  return isClosestToA && isClosestToB ? distA - distB : minFriendB - minFriendA;
}

export function sortTargetsByPriority<TargetType extends IPosition & { type: MonsterName }>(
  bot: IPosition,
  targets: readonly TargetType[],
  types: readonly MonsterName[],
  options: SortTargetsOptions = {},
): TargetType[] {
  const isSpreading = Boolean(options.spread && options.friends && options.friends.length > 0);
  const friends = options.friends ?? [];
  const canWalkPath = options.canWalkPath ?? ((from: IPosition, to: IPosition) => Pathfinder.canWalkPath(from, to));

  return targets.toSorted((a, b) => {
    const indexA = types.indexOf(a.type);
    const indexB = types.indexOf(b.type);
    if (indexA !== indexB) {
      if (indexA === -1) return 1;
      return indexB === -1 ? -1 : indexA - indexB;
    }

    return isSpreading
      ? compareVoronoiSpread(bot, friends, a, b, canWalkPath)
      : Tools.squaredDistance(bot, a) - Tools.squaredDistance(bot, b);
  });
}

function canUseRangerMultiShot(bot: Pick<PingCompensatedCharacter, 'G' | 'ctype' | 'level'>): boolean {
  if (bot.ctype !== 'ranger') return false;
  const threeShotLevel = bot.G?.skills?.['3shot']?.level ?? 60;
  return bot.level >= threeShotLevel;
}

/**
 * Decide whether the bot should creep toward the next target while attacking:
 * - Hold position if a Ranger already covers 3+ targets for multi-shot.
 * - Pre-move if the current target won't get dragged (ranged or targeting someone else)
 *   or is close enough to dying that we want a head start toward the next target.
 */
export function shouldPreMoveWhileAttacking(
  bot: Pick<PingCompensatedCharacter, 'G' | 'attack' | 'ctype' | 'frequency' | 'id' | 'level'>,
  primary: Pick<Entity, 'hp' | 'range' | 'target'>,
  targetsInRangeCount: number,
): boolean {
  if (canUseRangerMultiShot(bot) && targetsInRangeCount >= 3) {
    return false; // Hold position to keep 3shot/5shot cluster in range
  }

  const willNotDrag = primary.range >= PREMOVE_RANGED_THRESHOLD || primary.target !== bot.id;
  if (willNotDrag) return true;

  const estimatedDps = bot.attack * Math.max(0.1, bot.frequency);
  return primary.hp <= estimatedDps * PREMOVE_DYING_SECONDS;
}

export function collectMonsterSpawns(
  types: readonly MonsterName[],
  options: { idlePosition?: IPosition | undefined; offset?: PositionOffset | undefined } = {},
): IPosition[] {
  const rawSpawns: IPosition[] = options.idlePosition
    ? [{ ...options.idlePosition }]
    : types.flatMap((monsterType) => Pathfinder.locateMonster(monsterType).map((spawn) => ({ ...spawn })));

  const offsetX = options.offset?.x ?? 0;
  const offsetY = options.offset?.y ?? 0;
  if (offsetX === 0 && offsetY === 0) return rawSpawns;

  return rawSpawns.map((spawn) => ({
    ...spawn,
    x: spawn.x + offsetX,
    y: spawn.y + offsetY,
  }));
}

function getSpawnPathCost(bot: Pick<PingCompensatedCharacter, 'map' | 'speed' | 'x' | 'y'>, spawn: IPosition): number {
  const targetNode: NodeData = { map: spawn.map ?? bot.map, x: spawn.x, y: spawn.y };
  try {
    const path = Pathfinder.getPath(bot, targetNode, { avoidTownWarps: true, speed: bot.speed });
    return Pathfinder.computePathCost(path);
  } catch {
    return Tools.distance(bot, targetNode);
  }
}

export function sortSpawnsForBot(
  bot: Pick<PingCompensatedCharacter, 'map' | 'speed' | 'x' | 'y'>,
  spawns: readonly IPosition[],
): IPosition[] {
  const scored = spawns.map((spawn) => ({
    cost: getSpawnPathCost(bot, spawn),
    spawn,
  }));

  return scored.toSorted((a, b) => a.cost - b.cost).map((entry) => entry.spawn);
}

export function getSameMapAvoidMaps(bot: Pick<PingCompensatedCharacter, 'G' | 'map'>): MapName[] {
  const mapNames = Object.keys(bot.G?.maps ?? {}) as MapName[];
  return mapNames.filter((mapName) => mapName !== bot.map);
}

function isLiveBossWithCoordinates(info: unknown): info is ServerInfoDataLive & { x: number; y: number } {
  if (!info || typeof info !== 'object') return false;
  const candidate = info as Partial<ServerInfoDataLive>;
  return candidate.live === true && Boolean(candidate.map) && candidate.x !== undefined && candidate.y !== undefined;
}

/**
 * Look for a matching target seen by teammates on the same server or reported
 * with live coordinates in bot.S before falling back to static spawn centers.
 */
export function findOffscreenTargetPosition(
  bot: OffscreenLookupBot,
  types: readonly MonsterName[],
  options: {
    bots?: readonly PingCompensatedCharacter[] | undefined;
    entityFilters?: GetEntitiesFilters | undefined;
  } = {},
): IPosition | undefined {
  const teammates = options.bots ?? state.bots;
  const isInInstance = Boolean(bot.in && bot.in !== bot.map);
  const candidates: (Entity & { map: MapName })[] = [];

  for (const teammate of teammates) {
    if (teammate.id === bot.id || !teammate.ready) continue;
    const isSameServer =
      teammate.serverData?.region === bot.serverData?.region && teammate.serverData?.name === bot.serverData?.name;
    if (!isSameServer) continue;

    const entities = teammate.getEntities({
      ...options.entityFilters,
      typeList: [...types],
    });
    for (const entity of entities) {
      if (isInInstance && entity.in !== bot.in) continue; // Stay inside our current instance
      candidates.push(entity);
    }
  }

  if (candidates.length > 0) {
    const sorted = sortTargetsByPriority(bot, candidates, types);
    const best = sorted[0];
    if (best) return { in: best.in, map: best.map, x: best.x, y: best.y };
  }

  for (const monsterType of types) {
    const serverInfo = bot.S?.[monsterType];
    if (isLiveBossWithCoordinates(serverInfo)) {
      return { map: serverInfo.map, x: serverInfo.x, y: serverInfo.y };
    }
  }

  return undefined;
}

function isWarrior(bot: PingCompensatedCharacter): bot is Warrior {
  return bot.ctype === 'warrior';
}

export async function tryWarriorDash(
  bot: PingCompensatedCharacter,
  destination: IPosition,
  safeRange: number,
  reserveMp: number,
  canStand: (position: IPosition) => boolean = (position) => Pathfinder.canStand(position),
): Promise<boolean> {
  if (!isWarrior(bot)) return false;
  if (destination.map && destination.map !== bot.map) return false; // Dash cannot cross maps
  if (bot.s.dash) return false; // Already dashing
  if (!bot.canUse('dash')) return false;

  const dashMpCost = bot.G?.skills?.dash?.mp ?? DEFAULT_DASH_MP_COST;
  const minRequiredMp = Math.max(bot.max_mp * 0.5, reserveMp + dashMpCost);
  if (bot.mp < minRequiredMp) return false;

  const distance = Tools.distance(bot, destination);
  if (distance <= safeRange + WARRIOR_DASH_MIN_DISTANCE) return false;

  const maxDashDistance = Math.min(WARRIOR_DASH_MAX_DISTANCE, distance - safeRange);
  if (maxDashDistance < WARRIOR_DASH_MIN_DISTANCE) return false;

  const angle = Math.atan2(destination.y - bot.y, destination.x - bot.x);
  for (const factor of [1, 0.8, 0.6]) {
    const stepDistance = maxDashDistance * factor;
    if (stepDistance < WARRIOR_DASH_MIN_DISTANCE) break;

    const candidate: IPosition = {
      map: bot.map,
      x: bot.x + Math.cos(angle) * stepDistance,
      y: bot.y + Math.sin(angle) * stepDistance,
    };
    if (canStand(candidate)) {
      await ignoreErrors(bot.dash(candidate));
      return true;
    }
  }

  return false;
}

export function tryWarriorCharge(bot: PingCompensatedCharacter, destination: IPosition): boolean {
  if (!isWarrior(bot)) return false;
  if (bot.s.charging) return false;
  if (!bot.canUse('charge')) return false;

  const isDifferentMap = Boolean(destination.map && destination.map !== bot.map);
  if (!isDifferentMap && Tools.distance(bot, destination) <= bot.range + WARRIOR_CHARGE_MIN_DISTANCE) {
    return false;
  }

  void ignoreErrors(bot.charge());
  return true;
}

/**
 * Shared no-target travel routine used by both ImprovedMoveStrategy and KiteMoveStrategy.
 */
export async function moveToOffscreenOrSpawn(
  bot: PingCompensatedCharacter,
  options: MoveToOffscreenOrSpawnOptions,
): Promise<void> {
  const stopIfVisibleTargetInRange = (): Promise<boolean> => {
    const found = bot.getEntity({
      ...options.entityFilters,
      typeList: [...options.types],
      withinRange: 'attack',
    });
    return Promise.resolve(Boolean(found));
  };

  // Prefer live positions from teammates or bot.S before walking to static spawns
  const offscreenTarget = findOffscreenTargetPosition(bot, options.types, {
    bots: options.bots,
    entityFilters: options.entityFilters,
  });
  if (offscreenTarget) {
    if (!options.disableMobilitySkills) tryWarriorCharge(bot, offscreenTarget);
    if (isAlreadySmartMovingNear(bot, offscreenTarget)) return;

    const smartMoveOptions: SmartMoveOptions = {
      avoidTownWarps: bot.targets > 0,
      getWithin: Math.max(50, getSafeAttackRange(bot.range)),
      resolveOnFinalMoveStart: true,
      stopIfTrue: stopIfVisibleTargetInRange,
      useBlink: true,
    };
    void ignoreErrors(bot.smartMove(offscreenTarget, smartMoveOptions));
    return;
  }

  const closestSpawn = options.getSpawns()[0];
  if (!closestSpawn) return;

  const waitSpot = offsetPositionForParty(closestSpawn, bot);
  if (!options.disableMobilitySkills) tryWarriorCharge(bot, waitSpot);

  if (bot.map === waitSpot.map && Pathfinder.canWalkPath(bot, waitSpot)) {
    if (shouldSendDirectMove(bot, waitSpot, APPROACH_MOVE_DEADBAND)) {
      if (bot.smartMoving) await ignoreErrors(bot.stopSmartMove());
      void ignoreErrors(bot.move(waitSpot.x, waitSpot.y, { resolveOnStart: true }));
    }
    return;
  }

  if (isAlreadySmartMovingNear(bot, waitSpot)) return;

  const spawnMoveOptions: SmartMoveOptions = {
    avoidTownWarps: bot.targets > 0,
    resolveOnFinalMoveStart: true,
    stopIfTrue: stopIfVisibleTargetInRange,
    useBlink: true,
  };
  void ignoreErrors(bot.smartMove(waitSpot, spawnMoveOptions));
}
