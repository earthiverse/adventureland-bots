import { type IPosition, Pathfinder, Tools } from 'alclient';

export interface KiteDirection {
  dx: number;
  dy: number;
}

export interface KiteThreat {
  x: number;
  y: number;
  range: number;
  speed?: number | undefined;
  charge?: number | undefined;
}

export interface ContextSteeringOptions {
  botPosition: IPosition;
  botRange: number;
  target: KiteThreat;
  threats: readonly KiteThreat[];
  configuredDistance?: number | undefined;
  /** Previous unit heading so the bot sweeps smoothly instead of oscillating. */
  heading?: KiteDirection | undefined;
  /** Optional spawn center used to pull the bot back if it drifts too far. */
  spawnCenter?: IPosition | undefined;
  maxSpawnDrift?: number | undefined;
  stepDistance?: number | undefined;
  wallCheckDistance?: number | undefined;
  canStand?: (position: IPosition) => boolean;
  canWalkPath?: (from: IPosition, to: IPosition) => boolean;
}

export interface ContextSteeringStep {
  position: IPosition;
  heading: KiteDirection;
}

const NUM_DIRECTIONS = 16;
const DEFAULT_STEP_DISTANCE = 50;
const DEFAULT_WALL_CHECK_DISTANCE = 90;
const DEFAULT_MAX_SPAWN_DRIFT = 260;

// Allow choosing a slightly riskier direction if it has much higher interest (such as staying in range)
const DANGER_SLACK = 0.22;

const DIRECTIONS: readonly KiteDirection[] = Array.from({ length: NUM_DIRECTIONS }, (_, index) => {
  const angle = (index * 2 * Math.PI) / NUM_DIRECTIONS;
  return { dx: Math.cos(angle), dy: Math.sin(angle) };
});

/**
 * Calculate the desired safe distance from a monster, capped inside the bot's attack range.
 */
export function calculateKiteDistance(
  botRange: number,
  target: Pick<KiteThreat, 'charge' | 'range' | 'speed'>,
  configuredDistance?: number,
): number {
  const maxAttackDistance = Math.max(25, botRange - 25);
  if (configuredDistance !== undefined) {
    return Math.min(maxAttackDistance, configuredDistance);
  }

  // Threat distance = monster chase speed + attack range + safety buffer
  const threatDistance = Math.max(target.charge ?? 0, target.speed ?? 0) + target.range + 45;
  return Math.min(maxAttackDistance, Math.max(50, threatDistance));
}

interface WallProbeResult {
  stepPositions: IPosition[];
  walkable: boolean[];
  wallDanger: Float64Array;
}

function probeWalls(
  botPosition: IPosition,
  stepDistance: number,
  wallCheckDistance: number,
  canStand: (position: IPosition) => boolean,
  canWalkPath: (from: IPosition, to: IPosition) => boolean,
): WallProbeResult {
  const stepPositions: IPosition[] = [];
  const walkable: boolean[] = [];
  const rawWallDanger = new Float64Array(NUM_DIRECTIONS);

  for (let i = 0; i < NUM_DIRECTIONS; i++) {
    const dir = DIRECTIONS[i]!;
    const stepPos: IPosition = {
      map: botPosition.map,
      x: botPosition.x + dir.dx * stepDistance,
      y: botPosition.y + dir.dy * stepDistance,
    };
    stepPositions.push(stepPos);

    const canWalkStep = canStand(stepPos) && canWalkPath(botPosition, stepPos);
    walkable.push(canWalkStep);

    if (!canWalkStep) {
      rawWallDanger[i] = 1;
      continue;
    }

    const farPos: IPosition = {
      map: botPosition.map,
      x: botPosition.x + dir.dx * wallCheckDistance,
      y: botPosition.y + dir.dy * wallCheckDistance,
    };
    if (!canStand(farPos) || !canWalkPath(botPosition, farPos)) {
      rawWallDanger[i] = 0.45;
    }
  }

  // Smear wall danger onto neighboring angles so the bot curves away from walls before reaching corners
  const wallDanger = new Float64Array(NUM_DIRECTIONS);
  for (let i = 0; i < NUM_DIRECTIONS; i++) {
    const prev = rawWallDanger[(i + NUM_DIRECTIONS - 1) % NUM_DIRECTIONS]!;
    const next = rawWallDanger[(i + 1) % NUM_DIRECTIONS]!;
    wallDanger[i] = Math.max(rawWallDanger[i]!, prev * 0.35, next * 0.35);
  }

  return { stepPositions, walkable, wallDanger };
}

function computeDirectionInterest(
  dir: KiteDirection,
  botPosition: IPosition,
  target: KiteThreat,
  idealDistance: number,
  maxAttackRange: number,
  heading: KiteDirection | undefined,
  spawnCenter: IPosition | undefined,
  maxSpawnDrift: number,
): number {
  const awayDx = botPosition.x - target.x;
  const awayDy = botPosition.y - target.y;
  const targetDistance = Math.hypot(awayDx, awayDy);
  const awayX = targetDistance > 1e-6 ? awayDx / targetDistance : 1;
  const awayY = targetDistance > 1e-6 ? awayDy / targetDistance : 0;
  const dotAway = dir.dx * awayX + dir.dy * awayY;

  let interest = 0;
  if (targetDistance < idealDistance) {
    // Too close: mostly move away, with a small sideways preference to avoid backing straight into walls
    interest += Math.max(0, dotAway) * 0.9 + (1 - Math.abs(dotAway)) * 0.35;
  } else if (targetDistance > maxAttackRange) {
    // Too far: step back into attack range
    interest += Math.max(0, -dotAway) * 1.4;
  } else {
    // Good range: strafe sideways around the target
    interest += (1 - Math.abs(dotAway)) * 0.8 + Math.max(0, dotAway) * 0.2;
  }

  if (spawnCenter) {
    const spawnDx = spawnCenter.x - botPosition.x;
    const spawnDy = spawnCenter.y - botPosition.y;
    const spawnDistance = Math.hypot(spawnDx, spawnDy);
    if (spawnDistance > maxSpawnDrift) {
      const dotSpawn = (dir.dx * spawnDx + dir.dy * spawnDy) / spawnDistance;
      interest += Math.max(0, dotSpawn) * 0.5;
    }
  }

  if (heading) {
    const dotHeading = dir.dx * heading.dx + dir.dy * heading.dy;
    interest += Math.max(0, dotHeading) * 0.45;
  }

  return interest;
}

function computeThreatDanger(
  stepPos: IPosition,
  botRange: number,
  threats: readonly KiteThreat[],
  configuredDistance: number | undefined,
): number {
  let danger = 0;
  for (const threat of threats) {
    const safeDistance = calculateKiteDistance(botRange, threat, configuredDistance);
    const nextDistance = Tools.distance(stepPos, threat);
    if (nextDistance < safeDistance) {
      const closeness = 1 - nextDistance / safeDistance;
      danger = Math.max(danger, 0.35 + closeness * 0.65);
    }
  }
  return danger;
}

/**
 * Pick the next kiting step using 16-direction Context Steering:
 * build separate interest and danger maps, mask out high-danger directions,
 * and pick the safest direction with the highest remaining interest.
 */
export function findContextSteeringStep({
  botPosition,
  botRange,
  target,
  threats,
  configuredDistance,
  heading,
  spawnCenter,
  maxSpawnDrift = DEFAULT_MAX_SPAWN_DRIFT,
  stepDistance = DEFAULT_STEP_DISTANCE,
  wallCheckDistance = DEFAULT_WALL_CHECK_DISTANCE,
  canStand = (position: IPosition) => Pathfinder.canStand(position),
  canWalkPath = (from: IPosition, to: IPosition) => Pathfinder.canWalkPath(from, to),
}: ContextSteeringOptions): ContextSteeringStep | undefined {
  const maxAttackRange = Math.max(40, botRange - 20);
  const idealDistance = Math.min(maxAttackRange - 10, calculateKiteDistance(botRange, target, configuredDistance) + 15);

  const { stepPositions, walkable, wallDanger } = probeWalls(
    botPosition,
    stepDistance,
    wallCheckDistance,
    canStand,
    canWalkPath,
  );

  const interest = new Float64Array(NUM_DIRECTIONS);
  const danger = new Float64Array(NUM_DIRECTIONS);
  let minDanger = Infinity;

  for (let i = 0; i < NUM_DIRECTIONS; i++) {
    const dir = DIRECTIONS[i]!;
    const stepPos = stepPositions[i]!;

    interest[i] = computeDirectionInterest(
      dir,
      botPosition,
      target,
      idealDistance,
      maxAttackRange,
      heading,
      spawnCenter,
      maxSpawnDrift,
    );

    const threatDanger = computeThreatDanger(stepPos, botRange, threats, configuredDistance);
    danger[i] = Math.max(wallDanger[i]!, threatDanger);

    if (walkable[i] && danger[i]! < minDanger) {
      minDanger = danger[i]!;
    }
  }

  if (!Number.isFinite(minDanger)) return undefined; // All 16 directions are blocked

  let bestIndex = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < NUM_DIRECTIONS; i++) {
    if (!walkable[i]) continue;
    if (danger[i]! > minDanger + DANGER_SLACK) continue;

    const score = interest[i]! - danger[i]! * 1.2;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  if (bestIndex === -1) return undefined;
  return {
    heading: DIRECTIONS[bestIndex]!,
    position: stepPositions[bestIndex]!,
  };
}
