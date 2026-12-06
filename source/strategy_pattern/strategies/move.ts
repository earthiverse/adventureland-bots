import AL, {
    Character,
    Entity,
    GData,
    GMap,
    IPosition,
    ItemName,
    MapName,
    MonsterName,
    Pathfinder,
    PingCompensatedCharacter,
    Player,
    ServerInfoDataLive,
    SmartMoveOptions,
    Tools,
    Warrior,
} from "alclient"
import { sleep } from "../../base/general.js"
import { invalidateMonsterCache } from "../../base/monsters.js"
import { offsetPositionParty } from "../../base/locations.js"
import { getMsSinceLastHpDrop, getMsToDeath } from "../../base/timetokill.js"
import {
    sortClosestDistancePathfinder,
    sortSpreadOut,
    sortTypeThenClosest,
    sortTypeThenHp,
} from "../../base/sort.js"
import { Loop, LoopName, Strategist, Strategy, filterContexts } from "../context.js"
import { suppress_errors } from "../logging.js"
import { isEquipmentLocked } from "../lock.js"

export const AVOID_DOORS_COSTS = { blink: 999_999_999, enter: 999_999_999, town: 999_999_999, transport: 999_999_999 }

export class BasicMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    public types: MonsterName[]

    public constructor(type: MonsterName | MonsterName[]) {
        if (Array.isArray(type)) {
            this.types = type
        } else {
            this.types = [type]
        }

        this.loops.set("move", {
            fn: async (bot: Character) => {
                await this.move(bot)
            },
            interval: 250,
        })
    }

    private async move(bot: Character) {
        const nearest = bot.getEntity({
            couldGiveCredit: true,
            returnNearest: true,
            typeList: this.types,
            willBurnToDeath: false,
            willDieToProjectiles: false,
        })
        if (!nearest) {
            if (!bot.smartMoving) {
                bot.smartMove(this.types[0]).catch(() => {
                    /** Suppress Error */
                })
            }
        } else if (AL.Tools.distance({ x: bot.x, y: bot.y }, { x: nearest.x, y: nearest.y }) > bot.range) {
            bot.smartMove(nearest, {
                getWithin: Math.max(0, bot.range - nearest.speed),
                resolveOnFinalMoveStart: true,
            }).catch(() => {
                /** Suppress Error */
            })
        }
    }
}

export class FollowFriendMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    public friendContext: Strategist<PingCompensatedCharacter>

    /**
     * Follows another bot
     * @param friendContext The friend to follow
     */
    public constructor(friendContext: Strategist<PingCompensatedCharacter>) {
        this.friendContext = friendContext
        if (!friendContext) throw new Error("No friend specified")

        this.loops.set("move", {
            fn: async (bot: Character) => {
                await this.move(bot)
            },
            interval: 1000,
        })
    }

    private async move(bot: Character) {
        const friend = this.friendContext.bot
        if (!friend || !friend.ready) return // No friend!?

        return bot.smartMove(friend, { getWithin: 10 })
    }
}

export type GetReplenishablesStrategyOptions = {
    /** If set, we will check other contexts for extra replenishables */
    contexts?: Strategist<PingCompensatedCharacter>[]

    /** The replenishables we want to keep on ourself */
    replenishables: Map<ItemName, number>
}

/**
 * NOTE: This strategy depends on BuyStrategy also running with a superset of the same replenishables!
 */
export class GetReplenishablesStrategy<Type extends Character> implements Strategy<Type> {
    public loops = new Map<LoopName, Loop<Type>>()

    protected options: GetReplenishablesStrategyOptions

    public constructor(options: GetReplenishablesStrategyOptions) {
        this.options = options

        this.loops.set("move", {
            fn: async (bot: Type) => {
                await this.moveToReplenishable(bot)
            },
            interval: 50,
        })

        // Scare if we need
        this.loops.set("attack", {
            fn: async (bot: Type) => {
                await this.scare(bot)
            },
            interval: 50,
        })
    }

    private async moveToReplenishable(bot: Type) {
        for (const [item, numHold] of this.options.replenishables) {
            const numHas = bot.countItem(item, bot.items)
            if (numHas > numHold / 4) continue // We have more than half of the amount we want
            const numWant = numHold - numHas
            if (!bot.canBuy(item, { ignoreLocation: true, quantity: numWant })) continue // We can't buy enough, don't go to buy them

            await bot.smartMove(item)
        }
    }

    protected async scare(bot: Type) {
        if (bot.targets == 0) return // No targets
        if (!(bot.hasItem("jacko") || bot.isEquipped("jacko"))) return // No jacko to scare
        if (!bot.isEquipped("jacko")) {
            if (isEquipmentLocked(bot, "orb")) return
            await bot.equip(bot.locateItem("jacko"), "orb")
            if (bot.s.penalty_cd) await sleep(bot.s.penalty_cd.ms)
        }
        if (!bot.canUse("scare")) return // Can't use scare
        await bot.scare().catch(console.error)
    }
}

export type HoldPositionMoveStrategyOptions = {
    /** If set, we will offset the given location by this amount */
    offset?: {
        x?: number
        y?: number
    }
}

export class HoldPositionMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    public location: IPosition

    public constructor(location: IPosition, options?: HoldPositionMoveStrategyOptions) {
        this.location = { ...location }

        if (options?.offset) {
            if (options.offset.x) this.location.x += options.offset.x
            if (options.offset.y) this.location.y += options.offset.y
        }

        this.loops.set("move", {
            fn: async (bot: Character) => {
                await this.move(bot)
            },
            interval: 1000,
        })
    }

    private async move(bot: Character) {
        await bot.smartMove(this.location, { useBlink: true })
    }
}

export type ImprovedMoveStrategyOptions = {
    /** If set, we will check other contexts */
    contexts?: Strategist<PingCompensatedCharacter>[]

    /** Where to wait if there are no monsters to move to */
    idlePosition?: IPosition

    /** If set, we will offset the given location by this amount */
    offset?: {
        x?: number
        y?: number
    }
}

export class ImprovedMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    public types: MonsterName[]
    protected spawns: IPosition[] = []
    protected options: ImprovedMoveStrategyOptions
    protected sort = new Map<string, (a: Entity, b: Entity) => number>()

    public constructor(type: MonsterName | MonsterName[], options?: ImprovedMoveStrategyOptions) {
        if (!options) options = {}
        this.options = options

        if (Array.isArray(type)) {
            this.types = type
        } else {
            this.types = [type]
        }

        this.loops.set("move", {
            fn: async (bot: Character) => {
                await this.move(bot)
            },
            interval: 250,
        })

        if (options.idlePosition) {
            this.spawns.push({ ...options.idlePosition })
        } else {
            for (const type of this.types) {
                for (const spawn of Pathfinder.locateMonster(type)) {
                    this.spawns.push({ ...spawn })
                }
            }
        }

        if (this.options.offset) {
            for (const spawn of this.spawns) {
                if (this.options.offset.x) spawn.x += this.options.offset.x
                if (this.options.offset.y) spawn.y += this.options.offset.y
            }
        }
    }

    public onApply(bot: Character) {
        this.spawns.sort(sortClosestDistancePathfinder(bot))
        this.sort.set(bot.id, sortTypeThenClosest(bot, this.types))
    }

    protected async move(bot: Character) {
        if (!AL.Pathfinder.canStand(bot) && bot.moving) return // We're cheating

        const targets = bot.getEntities({
            canDamage: true,
            couldGiveCredit: true,
            typeList: this.types,
            willBurnToDeath: false,
            willDieToProjectiles: false,
        })
        targets.sort(this.sort.get(bot.id))

        if (bot.ctype === "priest") {
            // Move to heal nearby friends
            const friend = bot.getPlayer({ isDead: false, isPartyMember: true, returnLowestHP: true })
            if (friend && friend.hp < friend.max_hp * 0.5 && Tools.distance(bot, friend) > bot.range) {
                bot.smartMove(friend, { getWithin: bot.range - 25 }).catch(console.error)
                return
            }
        } else if (bot.hp < bot.max_hp * 0.5) {
            // Move to nearby priest to get healing
            const priest = bot.getPlayer({ isDead: false, isPartyMember: true, ctype: "priest", returnNearest: true })
            if (priest && Tools.distance(bot, priest) > priest.range) {
                bot.smartMove(priest, { getWithin: priest.range - 25 }).catch(console.error)
                return
            }
        }

        // Move to next monster
        let lastD = 0
        for (const target of targets) {
            const d = AL.Tools.distance({ x: bot.x, y: bot.y }, { x: target.x, y: target.y })
            if (d < bot.range) {
                lastD = d
                continue
            }

            if (lastD) {
                bot.smartMove(target, {
                    costs: AVOID_DOORS_COSTS,
                    getWithin: d - (bot.range - lastD),
                    resolveOnFinalMoveStart: true,
                }).catch(() => {
                    /** Suppress Error */
                })
            } else {
                await this.useWarriorDash(bot, target)
                bot.smartMove(target, { costs: AVOID_DOORS_COSTS, resolveOnFinalMoveStart: true }).catch(() => {
                    /** Suppress Error */
                })
            }
            return
        }

        if (this.spawns.length === 0) return

        if (bot.map !== this.spawns[0].map) {
            // Move to spawn
            await bot.smartMove(this.spawns[0], {
                avoidTownWarps: bot.targets > 0,
                resolveOnFinalMoveStart: true,
                useBlink: true,
                stopIfTrue: async () => {
                    if (bot.map !== this.spawns[0].map) return false
                    const entities = bot.getEntities({
                        canDamage: true,
                        couldGiveCredit: true,
                        typeList: this.types,
                        willBurnToDeath: false,
                        willDieToProjectiles: false,
                        withinRange: "attack",
                    })
                    return entities.length > 0
                },
            })
        } else if (lastD) {
            // Move towards center of closest spawn
            bot.smartMove(offsetPositionParty(this.spawns[0], bot), {
                costs: AVOID_DOORS_COSTS,
                getWithin: AL.Tools.distance({ x: bot.x, y: bot.y }, this.spawns[0]) - (bot.range - lastD),
                resolveOnFinalMoveStart: true,
            }).catch(() => {
                /** Suppress Error */
            })
        } else if (!bot.smartMoving) {
            // No targets nearby, move to spawn
            bot.smartMove(offsetPositionParty(this.spawns[0], bot), {
                resolveOnFinalMoveStart: true,
                useBlink: true,
            }).catch(() => {
                /** Suppress Error */
            })
        }
    }

    protected async useWarriorDash(bot: Character, target: IPosition) {
        if (bot.ctype !== "warrior") return // Only usable by warriors
        if (target.map && target.map !== bot.map) return // Can't dash across maps
        const warrior = bot as Warrior
        if (!warrior.canUse("dash")) return // Cooldown, MP, status check
        if (bot.s.dash) return // Already dashing
        if (bot.mp < bot.max_mp / 2) return // Want to save mana

        const dist = Tools.distance(bot, target)
        if (dist <= bot.range) return // Already in range

        // Server maximum dash distance is 50, minimum is 10
        const neededDist = dist - getKiteRange(bot.range)
        const maxDashDist = Math.min(49.9, neededDist)
        if (maxDashDist < 10) return

        const angle = Math.atan2(target.y - bot.y, target.x - bot.x)

        // Find a walkable landing spot (dash can cross obstacles, only destination must be walkable)
        for (const factor of [1.0, 0.8, 0.6]) {
            const d = maxDashDist * factor
            if (d < 10) break
            const destination: IPosition = {
                map: bot.map,
                x: bot.x + Math.cos(angle) * d,
                y: bot.y + Math.sin(angle) * d,
            }
            if (Pathfinder.canStand(destination)) {
                return warrior.dash(destination).catch(suppress_errors)
            }
        }
    }
}

export type SpreadOutImprovedMoveStrategyOptions = ImprovedMoveStrategyOptions & {
    /** Used to help spread out our characters */
    contexts?: Strategist<PingCompensatedCharacter>[]
}

export class SpreadOutImprovedMoveStrategy extends ImprovedMoveStrategy {
    declare protected options: SpreadOutImprovedMoveStrategyOptions

    public constructor(type: MonsterName | MonsterName[], options?: SpreadOutImprovedMoveStrategyOptions) {
        super(type, options)
    }

    public onApply(bot: Character) {
        this.spawns.sort(sortClosestDistancePathfinder(bot))
        this.sort.set(bot.id, sortSpreadOut(bot, this.types, this?.options?.contexts ?? []))
    }
}

export type KiteInCircleMoveStrategyOptions = {
    /** The center of the circle to walk */
    center: IPosition
    /** The radius of the circle to walk */
    radius: number
    /** Monster that we're kiting */
    type: MonsterName
}

export class KiteInCircleMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    protected options: KiteInCircleMoveStrategyOptions

    public constructor(options: KiteInCircleMoveStrategyOptions) {
        this.options = options

        this.loops.set("move", {
            fn: async (bot: Character) => {
                if (bot.rip) return // Can't move if we're dead
                await this.move(bot)
            },
            interval: 250,
        })
    }

    private async move(bot: Character) {
        const { center, radius, type } = this.options

        if (AL.Tools.distance(bot, center) > radius * 1.2) {
            // Get closer to the circle
            await bot.smartMove(center, { getWithin: radius })
        }

        const monster = bot.getEntity({ type: type, returnNearest: true })
        if (!monster) return // No monster

        const angleFromCenterToBot = Math.atan2(bot.y - center.y, bot.x - center.x)

        const cw = angleFromCenterToBot + Math.PI / 6
        const cwPoint = { x: center.x + radius * Math.cos(cw), y: center.y + radius * Math.sin(cw) }
        const distanceFromCwToMonster = AL.Tools.distance({ x: monster.x, y: monster.y }, cwPoint)
        const ccw = angleFromCenterToBot - Math.PI / 6
        const ccwPoint = { x: center.x + radius * Math.cos(ccw), y: center.y + radius * Math.sin(ccw) }
        const distanceFromCcwToMonster = AL.Tools.distance({ x: monster.x, y: monster.y }, ccwPoint)

        if (distanceFromCwToMonster > bot.range && distanceFromCcwToMonster > bot.range) {
            // We need to get closer, choose the closer point
            if (distanceFromCwToMonster > distanceFromCcwToMonster) {
                return bot.smartMove(ccwPoint, { resolveOnFinalMoveStart: true })
            } else {
                return bot.smartMove(cwPoint, { resolveOnFinalMoveStart: true })
            }
        } else {
            // We want to stay as far back as possible, choose the furthest point
            if (distanceFromCwToMonster <= distanceFromCcwToMonster) {
                return bot.smartMove(ccwPoint, { resolveOnFinalMoveStart: true })
            } else {
                return bot.smartMove(cwPoint, { resolveOnFinalMoveStart: true })
            }
        }
    }
}

export type MoveInCircleMoveStrategyOptions = {
    /** The center of the circle to walk */
    center: IPosition
    /** The radius of the circle to walk */
    radius: number
    /** The number of sides to make the circle */
    sides?: number
    /** If true, we will move counter-clockwise instead */
    ccw?: true
}

export class MoveInCircleMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    protected options: MoveInCircleMoveStrategyOptions

    public constructor(options: MoveInCircleMoveStrategyOptions) {
        if (options.sides === undefined) {
            options.sides = 3
        } else if (options.sides !== undefined && options.sides < 3) {
            console.warn("[MoveInCircleMoveStrategy] # Sides must be a minimum of 3, setting to 3.")
            options.sides = 3
        }
        this.options = options

        this.loops.set("move", {
            fn: async (bot: Character) => {
                await this.move(bot)
            },
            interval: 250,
        })
    }

    protected async move(bot: Character) {
        const angle = (2 * Math.PI) / this.options.sides
        const center = this.options.center
        const radius = this.options.radius
        if (AL.Pathfinder.canWalkPath(bot, center)) {
            const angleFromCenterToCurrent = Math.atan2(bot.y - center.y, bot.x - center.x)
            const endGoalAngle = angleFromCenterToCurrent + (this.options.ccw ? -angle : angle)
            const endGoal = {
                x: center.x + radius * Math.cos(endGoalAngle),
                y: center.y + radius * Math.sin(endGoalAngle),
            }
            bot.move(endGoal.x, endGoal.y, { resolveOnStart: true }).catch(() => {
                /** Suppress errors */
            })
        } else {
            // Move to where we can walk
            return bot.smartMove(center, { getWithin: radius, useBlink: true })
        }
    }
}

export type SpecialMonsterMoveStrategyOptions = {
    /** If set, we will check other contexts for the monster we're looking for, too */
    contexts?: Strategist<PingCompensatedCharacter>[]
    /** If true, we won't use the database locations */
    disableCheckDB?: true
    /** Where to wait if there are no monsters to move to */
    idlePosition?: IPosition
    /** If true, we will ignore moving if the monster is on one of these maps */
    ignoreMaps?: MapName[]
    /** If set, we will offset the given location by this amount */
    offset?: {
        x?: number
        y?: number
    }
    /** The monsters we want to look for */
    typeList: MonsterName[]
}

export const KITE_RANGE_BUFFER = 10
export const KITE_MIN_MOVE_DISTANCE = 2
export const KITE_NPC_SWITCH_HYSTERESIS = 100

export type KiteDestination = IPosition & { id: string }

/** Returns the target hitbox distance to keep while kiting inside `botRange`. */
export function getKiteRange(botRange: number): number {
    return Math.max(0, botRange - Math.min(KITE_RANGE_BUFFER, botRange * 0.2))
}

/** Evaluates hitbox distance if `bot` were standing at `point`. */
export function getHitboxDistanceAt(
    bot: Pick<Character, "height" | "in" | "map" | "width">,
    point: Pick<IPosition, "x" | "y">,
    target: Pick<Entity, "height" | "in" | "map" | "width" | "x" | "y">,
): number {
    return AL.Tools.distance(
        { height: bot.height, in: bot.in, map: bot.map, width: bot.width, x: point.x, y: point.y },
        target,
    )
}

/** Picks the NPC closest to `monster`, keeping `previousId` unless another is significantly closer. */
export function selectKiteDestination(
    destinations: KiteDestination[],
    monster: Pick<IPosition, "x" | "y">,
    previousId?: string,
): KiteDestination | undefined {
    if (destinations.length === 0) return undefined

    let best = destinations[0]
    let bestDist = Math.hypot(best.x - monster.x, best.y - monster.y)
    let previous: KiteDestination | undefined
    let previousDist = Infinity

    for (const dest of destinations) {
        const dist = Math.hypot(dest.x - monster.x, dest.y - monster.y)
        if (dist < bestDist) {
            best = dest
            bestDist = dist
        }
        if (previousId !== undefined && dest.id === previousId) {
            previous = dest
            previousDist = dist
        }
    }

    if (previous && previousDist <= bestDist + KITE_NPC_SWITCH_HYSTERESIS) {
        return previous
    }
    return best
}

/** Clips `path` to waypoints reachable while keeping hitbox distance within `kiteRange`. */
export function findKitePathPoints(
    bot: Pick<Character, "height" | "in" | "map" | "width" | "x" | "y">,
    monster: Pick<Entity, "height" | "in" | "map" | "width" | "x" | "y">,
    path: IPosition[],
    kiteRange: number,
): IPosition[] {
    if (path.length < 2) return []

    const distanceAt = (x: number, y: number): number => getHitboxDistanceAt(bot, { x, y }, monster)
    const points: IPosition[] = []
    const pending: IPosition[] = []
    let inKiteRange = distanceAt(path[0].x, path[0].y) <= kiteRange

    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i]
        const b = path[i + 1]
        let segmentStartT = 0

        if (!inKiteRange) {
            // Find closest approach to monster on [a, b] since box-to-box distance is convex
            let lo = 0
            let hi = 1
            for (let iter = 0; iter < 20; iter++) {
                const m1 = lo + (hi - lo) / 3
                const m2 = hi - (hi - lo) / 3
                const d1 = distanceAt(a.x + (b.x - a.x) * m1, a.y + (b.y - a.y) * m1)
                const d2 = distanceAt(a.x + (b.x - a.x) * m2, a.y + (b.y - a.y) * m2)
                if (d1 <= d2) hi = m2
                else lo = m1
            }
            const tMin = (lo + hi) / 2
            const minDist = distanceAt(a.x + (b.x - a.x) * tMin, a.y + (b.y - a.y) * tMin)

            if (minDist > kiteRange) {
                const dA = distanceAt(a.x, a.y)
                const dB = distanceAt(b.x, b.y)
                if (dB < dA) {
                    pending.push({ map: bot.map, x: b.x, y: b.y })
                    continue
                }
                break
            }

            inKiteRange = true
            if (pending.length > 0) {
                points.push(...pending)
                pending.length = 0
            }
            segmentStartT = tMin
        }

        if (distanceAt(b.x, b.y) <= kiteRange) {
            points.push({ map: bot.map, x: b.x, y: b.y })
            continue
        }

        // Binary search for the furthest point along [segmentStartT, 1] still within kiteRange
        let lo = segmentStartT
        let hi = 1
        for (let iter = 0; iter < 18; iter++) {
            const mid = (lo + hi) / 2
            const dist = distanceAt(a.x + (b.x - a.x) * mid, a.y + (b.y - a.y) * mid)
            if (dist <= kiteRange) lo = mid
            else hi = mid
        }
        if (lo > 0) {
            points.push({
                map: bot.map,
                x: a.x + (b.x - a.x) * lo,
                y: a.y + (b.y - a.y) * lo,
            })
        }
        break
    }

    return points
}

export class SpecialMonsterMoveStrategy implements Strategy<Character> {
    public loops = new Map<LoopName, Loop<Character>>()

    protected options: SpecialMonsterMoveStrategyOptions

    protected spawns: IPosition[]

    protected lastKiteDestination = new Map<string, string>()

    protected npcCache = new Map<string, { destinations: KiteDestination[]; fetchedAt: number }>()

    public constructor(options: SpecialMonsterMoveStrategyOptions) {
        this.options = options
        if (!this.options.ignoreMaps) this.options.ignoreMaps = ["test"]

        this.spawns = Pathfinder.locateMonster(this.options.typeList)

        if (this.options.ignoreMaps.length) {
            // Remove all ignored maps
            this.spawns = this.spawns.filter((p) => !this.options.ignoreMaps.includes(p.map))
        }

        if (this.options.offset) {
            for (const spawn of this.spawns) {
                if (this.options.offset.x) spawn.x += this.options.offset.x
                if (this.options.offset.y) spawn.y += this.options.offset.y
            }
        }

        this.loops.set("move", {
            fn: async (bot: Character) => {
                if (bot.rip) return // Can't move if we're dead
                await this.move(bot)
                await this.kiteToNPC(bot)
            },
            interval: 250,
        })
    }

    protected returnUndefinedIfMapIgnored(position: { map: MapName; x: number; y: number }) {
        if (!this.options.ignoreMaps) return position
        if (this.options.ignoreMaps.includes(position.map)) return undefined
        return position
    }

    /**
     * This function checks "good" sources of data where the entity we're trying to find could be
     * @param bot
     */
    protected async checkGoodData(
        bot: Character,
        disableCheckDB = this.options.disableCheckDB,
        disableFallback = false,
    ): Promise<{ map: MapName; x: number; y: number; type?: MonsterName }> {
        // Look for something nearby
        const target = bot.getEntity({ returnNearest: true, typeList: this.options.typeList })
        if (target) return this.returnUndefinedIfMapIgnored(target)

        const inInstance = bot.in !== bot.map
        let otherInstanceContextTarget: Entity

        if (this.options.contexts) {
            // Look for it around the other contexts
            for (const context of filterContexts(this.options.contexts, { serverData: bot.serverData })) {
                if (bot == context.bot) continue // We've already looked for it around ourself
                const target = context.bot.getEntity({ returnNearest: true, typeList: this.options.typeList })
                if (!target) continue
                if (inInstance && target.in !== bot.in) {
                    // Defer targets outside our current instance until we check if this instance still has targets
                    if (!otherInstanceContextTarget && this.returnUndefinedIfMapIgnored(target)) {
                        otherInstanceContextTarget = target
                    }
                    continue
                }
                return this.returnUndefinedIfMapIgnored(target)
            }
        }

        // Look for it in server data
        for (const type of this.options.typeList) {
            const sInfo = bot.S?.[type] as ServerInfoDataLive
            if (sInfo?.live && sInfo.map && sInfo.x !== undefined && sInfo.y !== undefined)
                return this.returnUndefinedIfMapIgnored(sInfo as { map: MapName; x: number; y: number })
        }

        if (!disableCheckDB && AL.Database.connection && this.options.contexts) {
            // Look for it in our database
            const targets = await AL.EntityModel.find(
                {
                    lastSeen: { $gt: Date.now() - 60_000 },
                    map: { $nin: this.options.ignoreMaps, $exists: true },
                    serverIdentifier: bot.serverData.name,
                    serverRegion: bot.serverData.region,
                    type: { $in: this.options.typeList },
                    x: { $exists: true },
                    y: { $exists: true },
                },
                { _id: 1, hp: 1, map: 1, in: 1, name: 1, type: 1, x: 1, y: 1 },
            )
                .sort({ lastSeen: -1 })
                .lean()
                .exec()
            const sortByTypeThenHp = sortTypeThenHp(this.options.typeList)
            targets.sort((a, b) => {
                if (inInstance) {
                    // Prefer targets in our current instance before switching to another
                    const aInCurrent = a.in === bot.in
                    const bInCurrent = b.in === bot.in
                    if (aInCurrent !== bInCurrent) return aInCurrent ? -1 : 1
                }
                return sortByTypeThenHp(a, b)
            })
            targets: for (const target of targets) {
                // Check if one of our contexts should be able to see it
                for (const context of this.options.contexts) {
                    if (!context.isReady()) continue
                    if (AL.Tools.distance(context.bot, target) < AL.Constants.MAX_VISIBLE_RANGE / 2) {
                        // We should be able to see it, the data is not valid
                        if (target._id) {
                            AL.EntityModel.deleteOne({ _id: target._id }).lean().exec().catch(console.error)
                            invalidateMonsterCache(bot.serverData.name, bot.serverData.region)
                        }
                        continue targets
                    }
                }
                if (inInstance && target.in !== bot.in && otherInstanceContextTarget) {
                    // Nothing left in our instance; prefer live sight from another context over DB data
                    return otherInstanceContextTarget
                }
                return target
            }

            if (otherInstanceContextTarget) return otherInstanceContextTarget

            const respawningTargets = await AL.RespawnModel.find(
                {
                    estimatedRespawn: { $gt: Date.now() }, // Not respawning yet
                    serverIdentifier: bot.serverData.name,
                    serverRegion: bot.serverData.region,
                    type: { $in: this.options.typeList },
                },
                { _id: 0, map: 1, x: 1, y: 1 },
            )
                .lean()
                .exec()
            if (respawningTargets.length === this.options.typeList.length) return bot // Everything is respawning, don't move anywhere
        }

        if (otherInstanceContextTarget) return otherInstanceContextTarget

        if (!disableFallback) {
            for (const type of this.options.typeList) {
                const sInfo = bot.S?.[type] as ServerInfoDataLive
                if (sInfo?.live && sInfo.map && bot.map !== sInfo.map) {
                    // We're not on the right map but the default spawn is better than nothing
                    const gInfo: GMap = AL.Game.G.maps[sInfo.map as keyof GData["maps"]]
                    return { map: sInfo.map, x: gInfo.spawns[0][0], y: gInfo.spawns[0][1] }
                }
            }

            const maps = new Set<MapName>(this.spawns.map((s) => s.map))
            if (maps.size > 0 && !maps.has(bot.map)) {
                // Go to a map that has this monster
                const gInfo: GMap = AL.Game.G.maps[this.spawns[0].map as keyof GData["maps"]]
                return { map: this.spawns[0].map, x: gInfo.spawns[0][0], y: gInfo.spawns[0][1] }
            }
        }

        // Couldn't find a good data source for the monster
        return undefined
    }

    protected async move(bot: Character): Promise<IPosition> {
        const kiteRange = getKiteRange(bot.range)
        const smartMoveOptions: SmartMoveOptions = {
            getWithin: kiteRange,
            stopIfTrue: async (): Promise<boolean> => {
                const target = await this.checkGoodData(bot, true, true)
                if (!target || target === bot) return false // No target, keep looking
                return AL.Tools.distance(target, bot.smartMoving) > bot.range // It's moved far from where we're smart moving to
            },
            useBlink: true,
            avoidTownWarps: bot.targets > 0,
        }

        const target = await this.checkGoodData(bot)
        // Go to the target if we have good data where it is
        if (target && target !== bot) {
            if (AL.Tools.distance(bot, target) > bot.range) {
                await this.useWarriorDash(bot, target)
                if (AL.Tools.distance(bot, target) <= bot.range) return undefined
                let approachGetWithin = kiteRange
                if (target.map === bot.map && AL.Pathfinder.canWalkPath(bot, target)) {
                    // smartMove evaluates getWithin center-to-center; add hitbox gap so we stop at hitbox kiteRange
                    const centerDist = Math.hypot(bot.x - target.x, bot.y - target.y)
                    const hitboxDist = AL.Tools.distance(bot, target)
                    approachGetWithin = kiteRange + Math.max(0, centerDist - hitboxDist)
                }
                return bot.smartMove(target, { ...smartMoveOptions, getWithin: approachGetWithin })
            }
            return undefined
        }

        if (target === bot) {
            if (this.options.idlePosition) return this.idle(bot)
            return undefined
        }

        // Look for if there's a spawn for it
        spawns: for (const spawn of this.spawns) {
            if (this.options.ignoreMaps && this.options.ignoreMaps.includes(spawn.map)) continue // Map is ignored
            if (this.options.contexts) {
                for (const context of this.options.contexts) {
                    if (context.bot == bot) continue // We've already checked ourselves
                    if (AL.Tools.distance(context.bot, spawn) < 400) continue spawns // Another bot is already there
                    if (!context.bot.smartMoving) continue
                    if (AL.Tools.distance(context.bot.smartMoving, spawn) < 100) continue spawns // Another bot is already checking there
                }
            }

            // Move to the next spawn
            try {
                await bot.smartMove(spawn, smartMoveOptions)
            } catch (e) {
                if (e.message.includes("new smartMove started")) return
                else console.error(e)
            }

            // If there's good data where it is, stop & smart move there
            const target = await this.checkGoodData(bot)
            if (target && target !== bot) return bot.smartMove(target, smartMoveOptions)
        }

        if (this.options.idlePosition) {
            return this.idle(bot)
        }

        // Look through all spawns on the current map for it
        const gMap: GMap = bot.G.maps[bot.map as keyof GData["maps"]]

        let canRoam = false
        const spawns: IPosition[] = []
        for (const spawn of gMap.monsters) {
            // Add monster spawns
            const gMonster = bot.G.monsters[spawn.type]

            canRoam = spawn.roam ? true : spawn.roam

            if (gMonster.aggro >= 100 || gMonster.rage >= 100) continue // Skip aggro spawns
            if (spawn.boundary) {
                spawns.push({
                    map: bot.map,
                    x: (spawn.boundary[0] + spawn.boundary[2]) / 2,
                    y: (spawn.boundary[1] + spawn.boundary[3]) / 2,
                })
            } else if (spawn.boundaries) {
                for (const boundary of spawn.boundaries) {
                    if (this.options.ignoreMaps && this.options.ignoreMaps.includes(boundary[0])) continue // Map is ignored
                    spawns.push({
                        map: boundary[0],
                        x: (boundary[1] + boundary[3]) / 2,
                        y: (boundary[2] + boundary[4]) / 2,
                    })
                }
            }
        }

        if (!canRoam) return // No need to look for extra spawns if nothing is roaming

        for (const spawn of gMap.spawns) {
            // Add map spawns
            spawns.push({ map: bot.map, x: spawn[0], y: spawn[1] })
        }

        // Sort spawns
        spawns.sort((a, b) => a.x - b.x)

        spawns: for (const spawn of spawns) {
            if (this.options.contexts) {
                for (const context of this.options.contexts) {
                    if (context.bot == bot) continue // We've already checked ourselves
                    if (AL.Tools.distance(context.bot, spawn) < 400) continue spawns // Another bot is already there
                    if (!context.bot.smartMoving) continue
                    if (AL.Tools.distance(context.bot.smartMoving, spawn) < 100) continue spawns // Another bot is already checking there
                }
            }

            // Move to the next spawn
            try {
                await bot.smartMove(spawn, smartMoveOptions)
            } catch (e) {
                if (e.message.includes("new smartMove started")) return
                else console.error(e)
            }

            // If there's good data where it is, stop & smart move there
            const target = await this.checkGoodData(bot)
            if (target) return bot.smartMove(target, smartMoveOptions)
        }
    }

    protected async idle(bot: Character): Promise<IPosition> {
        if (!this.options.idlePosition) return bot
        const idle = offsetPositionParty(this.options.idlePosition, bot)
        if (bot.map !== idle.map || AL.Tools.distance(bot, idle) > 0) {
            if (
                !bot.smartMoving ||
                bot.smartMoving.map !== idle.map ||
                bot.smartMoving.x !== idle.x ||
                bot.smartMoving.y !== idle.y
            ) {
                await bot
                    .smartMove(idle, {
                        avoidTownWarps: bot.targets > 0,
                        resolveOnFinalMoveStart: true,
                        useBlink: true,
                        stopIfTrue: async () => {
                            const target = await this.checkGoodData(bot, true, true)
                            return Boolean(target && target !== bot)
                        },
                    })
                    .catch(() => undefined)
            }
        }
        return bot
    }

    protected async useWarriorDash(bot: Character, target: IPosition) {
        if (bot.ctype !== "warrior") return // Only usable by warriors
        if (target.map && target.map !== bot.map) return // Can't dash across maps
        const warrior = bot as Warrior
        if (!warrior.canUse("dash")) return // Cooldown, MP, status check
        if (bot.s.dash) return // Already dashing
        if (bot.mp < bot.max_mp / 2) return // Want to save mana

        const dist = Tools.distance(bot, target)
        if (dist <= bot.range) return // Already in range

        // Server maximum dash distance is 50, minimum is 10
        const neededDist = dist - getKiteRange(bot.range)
        const maxDashDist = Math.min(49.9, neededDist)
        if (maxDashDist < 10) return

        const angle = Math.atan2(target.y - bot.y, target.x - bot.x)

        // Find a walkable landing spot (dash can cross obstacles, only destination must be walkable)
        for (const factor of [1.0, 0.8, 0.6]) {
            const d = maxDashDist * factor
            if (d < 10) break
            const destination: IPosition = {
                map: bot.map,
                x: bot.x + Math.cos(angle) * d,
                y: bot.y + Math.sin(angle) * d,
            }
            if (Pathfinder.canStand(destination)) {
                return warrior.dash(destination).catch(suppress_errors)
            }
        }
    }

    protected async kiteToNPC(bot: Character) {
        const monster = bot.getEntity({ returnNearest: true, typeList: this.options.typeList })
        if (!monster) return // No target to kite to NPC

        if (AL.Tools.distance(bot, monster) > bot.range) return // Out of range of monster, move() will handle approaching
        const kiteRange = getKiteRange(bot.range)

        const destinations: KiteDestination[] = []

        if (bot.map === "main") {
            for (const [playerId, npcId] of [
                ["$Kane", "Kane"],
                ["$Angel", "Angel"],
            ] as const) {
                let npc = bot.players.get(playerId)
                if (!npc && this.options.contexts) {
                    for (const context of filterContexts(this.options.contexts, { serverData: bot.serverData })) {
                        if (!context.isReady()) continue
                        if (context.bot == bot) continue // Already checked ourself
                        npc = context.bot.players.get(playerId)
                        if (npc) break
                    }
                }
                if (npc) destinations.push({ id: npcId, map: npc.map, x: npc.x, y: npc.y })
            }

            if (destinations.length === 0 && !this.options.disableCheckDB && AL.Database.connection) {
                const cacheKey = `${bot.serverData.region}${bot.serverData.name}_${bot.map}`
                const cached = this.npcCache.get(cacheKey)
                const now = Date.now()
                if (cached && now - cached.fetchedAt < 10_000) {
                    destinations.push(...cached.destinations)
                } else {
                    const npcs = await AL.NPCModel.find(
                        {
                            map: bot.map,
                            name: { $in: ["Kane", "Angel"] },
                            serverIdentifier: bot.serverData.name,
                            serverRegion: bot.serverData.region,
                        },
                        {
                            _id: 0,
                            map: 1,
                            name: 1,
                            x: 1,
                            y: 1,
                        },
                    )
                        .lean()
                        .exec()
                    const dbDestinations: KiteDestination[] = npcs.map((npc) => ({
                        id: npc.name,
                        map: npc.map,
                        x: npc.x,
                        y: npc.y,
                    }))
                    this.npcCache.set(cacheKey, { destinations: dbDestinations, fetchedAt: now })
                    destinations.push(...dbDestinations)
                }
            }
        }

        if (destinations.length === 0 && this.options.idlePosition && this.options.idlePosition.map === bot.map) {
            destinations.push({
                id: "idle",
                map: this.options.idlePosition.map,
                x: this.options.idlePosition.x,
                y: this.options.idlePosition.y,
            })
        }

        if (destinations.length === 0) return // No NPCs or idle position nearby

        const destination = selectKiteDestination(destinations, monster, this.lastKiteDestination.get(bot.id))
        if (!destination) return
        this.lastKiteDestination.set(bot.id, destination.id)

        const offsetDest = offsetPositionParty(destination, bot)
        // Strip Player hitbox fields so destination distance is point-based
        const destPoint = { map: bot.map, x: offsetDest.x, y: offsetDest.y }

        const stopIfOvershooting = async () => {
            if (!bot.moving) return
            if (getHitboxDistanceAt(bot, { x: bot.going_x, y: bot.going_y }, monster) <= kiteRange + 1) return
            if (bot.smartMoving) {
                await bot.stopSmartMove().catch(suppress_errors)
                return
            }
            await bot
                .move(bot.x, bot.y, { disableAlreadyThereCheck: true, disableErrorLogs: true, resolveOnStart: true })
                .catch(suppress_errors)
        }

        if (Math.hypot(bot.x - destPoint.x, bot.y - destPoint.y) <= 25) {
            await stopIfOvershooting()
            return
        }

        const botPos = { map: bot.map, x: bot.x, y: bot.y }
        let path: IPosition[]
        if (AL.Pathfinder.canWalkPath(botPos, destPoint)) {
            path = [botPos, destPoint]
        } else {
            try {
                const avoidMaps = (Object.keys(bot.G.maps) as MapName[]).filter((map) => map !== bot.map)
                const fullPath = AL.Pathfinder.getPath(botPos, destPoint, {
                    avoidMaps,
                    avoidTownWarps: true,
                    speed: bot.speed,
                })
                if (fullPath.some((step) => step.method !== "move" || step.map !== bot.map)) {
                    await stopIfOvershooting()
                    return
                }
                path = fullPath.map((step) => ({ map: step.map, x: step.x, y: step.y }))
            } catch {
                return
            }
        }

        const kitePoints = findKitePathPoints(bot, monster, path, kiteRange)
        if (kitePoints.length === 0) {
            await stopIfOvershooting()
            return
        }

        let targetPoint = kitePoints[0]
        for (let i = kitePoints.length - 1; i >= 0; i--) {
            if (AL.Pathfinder.canWalkPath(botPos, kitePoints[i])) {
                targetPoint = kitePoints[i]
                break
            }
        }

        if (Math.hypot(targetPoint.x - bot.x, targetPoint.y - bot.y) < KITE_MIN_MOVE_DISTANCE) {
            await stopIfOvershooting()
            return
        }

        if (
            bot.moving &&
            Math.hypot(bot.going_x - targetPoint.x, bot.going_y - targetPoint.y) < KITE_MIN_MOVE_DISTANCE &&
            getHitboxDistanceAt(bot, { x: bot.going_x, y: bot.going_y }, monster) <= kiteRange + 1
        ) {
            return
        }

        if (bot.smartMoving) await bot.stopSmartMove().catch(suppress_errors)
        bot.move(targetPoint.x, targetPoint.y, { disableErrorLogs: true, resolveOnStart: true }).catch(suppress_errors)
    }
}

export class KiteMoveStrategy extends SpecialMonsterMoveStrategy {
    public constructor(options: SpecialMonsterMoveStrategyOptions) {
        super(options)

        this.loops.set("move", {
            fn: async (bot: Character) => {
                if (bot.rip) return // Can't move if we're dead
                await this.move(bot)
            },
            interval: 250,
        })
    }

    protected async move(bot: Character): Promise<IPosition> {
        const entity = bot.getEntity({ ...this.options, returnNearest: true })
        if (!entity) return super.move(bot) // Go find an entity

        this.kite(bot, entity)
    }

    protected kite(bot: Character, entity: Entity | Player) {
        if (bot.map !== entity.map || bot.in !== entity.in) {
            // We're on different maps
            if (!bot.smartMoving) bot.smartMove(entity, { getWithin: bot.range, useBlink: true }).catch(suppress_errors)
            return
        }

        // Look for the best position to kite to
        const angleFromEntityToBot = Math.atan2(bot.y - entity.y, bot.x - entity.x)
        const kiteDistance = Math.min(bot.range, ((entity as Entity).charge ?? entity.speed ?? 0) + entity.range + 50)
        const lookDistance = kiteDistance * 1.25
        const NUM_ANGLES = 40
        for (let i = 1; i < NUM_ANGLES; i++) {
            const angle = angleFromEntityToBot + (i % 2 ? 1 : -1) * (Math.PI * ((i - (i % 2)) / NUM_ANGLES))
            const angleCos = Math.cos(angle)
            const angleSin = Math.sin(angle)
            const kitePos: IPosition = {
                map: bot.map,
                x: entity.x + kiteDistance * angleCos,
                y: entity.y + kiteDistance * angleSin,
            }
            const lookPos: IPosition = {
                map: bot.map,
                x: entity.x + lookDistance * angleCos,
                y: entity.y + lookDistance * angleSin,
            }
            if (!(AL.Pathfinder.canStand(lookPos) && AL.Pathfinder.canStand(kitePos))) continue // Not a valid spot
            if (AL.Pathfinder.canWalkPath(bot, kitePos)) {
                if (bot.smartMoving) bot.stopSmartMove().catch(suppress_errors)
                bot.move(kitePos.x, kitePos.y, { resolveOnStart: true }).catch(suppress_errors)
            } else if (!bot.smartMoving) {
                bot.smartMove(kitePos, {
                    avoidTownWarps: true,
                    resolveOnFinalMoveStart: true,
                }).catch(suppress_errors)
            }
            break
        }
    }
}

export type KaneEventBossMoveStrategyOptions = Omit<SpecialMonsterMoveStrategyOptions, "typeList">

export class KaneEventBossMoveStrategy extends SpecialMonsterMoveStrategy {
    protected waitingAtKane = new Set<string>()
    protected lastBossId?: string
    protected lastOtherAttackers = 0
    protected lastAttackerCheckTime = 0
    protected monsterType: MonsterName

    public constructor(type: MonsterName, options?: KaneEventBossMoveStrategyOptions) {
        super({ ...options, typeList: [type] })
        this.monsterType = type
    }

    protected async move(bot: Character): Promise<IPosition> {
        const type = this.monsterType
        const sInfo = bot.S?.[type] as ServerInfoDataLive | undefined

        // If monster is not live, clean up Kane state and move normally
        if (!sInfo || !sInfo.live) {
            this.waitingAtKane.delete(bot.id)
            return super.move(bot)
        }

        const now = Date.now()
        let entity = bot.getEntity({ type })
        let viewingBot: Character = bot
        if (!entity && this.options.contexts) {
            for (const context of this.options.contexts) {
                if (!context.isReady()) continue
                if (context.bot === bot) continue
                const contextEntity = context.bot.getEntity({ type })
                if (contextEntity) {
                    entity = contextEntity
                    viewingBot = context.bot
                    break
                }
            }
        }

        if (entity) {
            this.lastBossId = entity.id
            getMsToDeath(entity)

            let otherAttackers = 0
            for (const [, player] of viewingBot.players) {
                if (player.id === bot.id) continue
                if (bot.party && player.party === bot.party) continue
                if (this.options.contexts?.some((c) => c.bot?.id === player.id)) continue
                if (player.target === entity.id) otherAttackers++
            }
            this.lastOtherAttackers = otherAttackers
            this.lastAttackerCheckTime = now
        } else if (this.lastBossId && sInfo.hp !== undefined) {
            getMsToDeath(type, this.lastBossId, sInfo.hp)
        }

        const bossId = this.lastBossId
        const msToDeath =
            bossId && sInfo.hp !== undefined ? getMsToDeath(type, bossId, sInfo.hp) : Number.POSITIVE_INFINITY
        const msSinceLastDrop = bossId ? getMsSinceLastHpDrop(type, bossId) : 0

        // If currently at or moving to Kane, check fallback conditions
        if (this.waitingAtKane.has(bot.id)) {
            // Fallback: boss HP hasn't dropped for 1 minute, or estimated death time is > 2 minutes
            if (msSinceLastDrop > 60_000 || msToDeath > 120_000) {
                this.waitingAtKane.delete(bot.id)
                return super.move(bot)
            }

            let kane: IPosition = bot.players.get("$Kane")
            if (!kane && AL.Database.connection) {
                kane = await AL.NPCModel.findOne(
                    {
                        name: "Kane",
                        serverRegion: bot.serverData.region,
                        serverIdentifier: bot.serverData.name,
                    },
                    { _id: 0, map: 1, x: 1, y: 1 },
                )
                    .lean()
                    .exec()
            }

            if (kane) {
                await bot
                    .smartMove(offsetPositionParty(kane, bot), { avoidTownWarps: true, useBlink: true })
                    .catch(suppress_errors)
                return
            } else {
                this.waitingAtKane.delete(bot.id)
                return super.move(bot)
            }
        }

        // Check if we should head to Kane
        const recentAttackers = now - this.lastAttackerCheckTime <= 10_000 ? this.lastOtherAttackers : 0
        const hasCoopPoints = Boolean(bot.s.coop && bot.s.coop.p >= 300_000)

        if (hasCoopPoints && msToDeath <= 60_000 && recentAttackers >= 3) {
            let kane: IPosition = bot.players.get("$Kane")
            if (!kane && AL.Database.connection) {
                kane = await AL.NPCModel.findOne(
                    {
                        name: "Kane",
                        serverRegion: bot.serverData.region,
                        serverIdentifier: bot.serverData.name,
                    },
                    { _id: 0, map: 1, x: 1, y: 1 },
                )
                    .lean()
                    .exec()
            }

            if (kane) {
                this.waitingAtKane.add(bot.id)
                await bot
                    .smartMove(offsetPositionParty(kane, bot), { avoidTownWarps: true, useBlink: true })
                    .catch(suppress_errors)
                return
            }
        }

        return super.move(bot)
    }

    protected async kiteToNPC(bot: Character): Promise<void> {
        if (this.waitingAtKane.has(bot.id)) return
        return super.kiteToNPC(bot)
    }
}
