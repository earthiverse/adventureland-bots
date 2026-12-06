import { jest } from "@jest/globals"
import { type GData, type IPosition, Entity, Mage, Pathfinder, Player, Tools, Warrior } from "alclient"
import {
    KITE_NPC_SWITCH_HYSTERESIS,
    SpecialMonsterMoveStrategy,
    findKitePathPoints,
    getHitboxDistanceAt,
    getKiteRange,
    selectKiteDestination,
} from "./move.js"

const testG = {
    dimensions: {
        grinch: [28, 38],
    },
    maps: {
        main: { monsters: [], safe: false, spawns: [[0, 0]] },
        mtunnel: { monsters: [], safe: false, spawns: [[0, 0]] },
    },
    monsters: {
        grinch: { hp: 24_000_000, mp: 480_000, range: 120, speed: 40 },
    },
    skills: {
        dash: { class: ["warrior"], cooldown: 500, mp: 120 },
    },
} as unknown as GData

const serverData = {
    address: "test",
    key: "ASIAI",
    name: "I" as const,
    path: "/test",
    players: 0,
    region: "ASIA" as const,
}

class TestSpecialMonsterMoveStrategy extends SpecialMonsterMoveStrategy {
    public runMove(bot: Mage | Warrior): Promise<IPosition> {
        return this.move(bot)
    }

    public runKiteToNPC(bot: Mage | Warrior): Promise<void> {
        return this.kiteToNPC(bot)
    }

    public runUseWarriorDash(bot: Warrior, target: IPosition): Promise<unknown> {
        return this.useWarriorDash(bot, target)
    }
}

function makeMonster(overrides: Partial<Entity> = {}): Entity {
    const monster = new Entity(
        {
            cid: 1,
            going_x: 0,
            going_y: 0,
            hp: 24_000_000,
            id: "g1",
            s: {},
            type: "grinch",
            x: 0,
            y: 0,
        },
        "main",
        "main",
        testG,
    )
    monster.width = 28
    monster.height = 38
    Object.assign(monster, overrides)
    return monster
}

function makeMage(overrides: Partial<Mage> = {}): Mage {
    const bot = new Mage("", "", "", testG, serverData)
    bot.id = "bot1"
    bot.map = "main"
    bot.in = "main"
    bot.x = 0
    bot.y = 0
    bot.width = 26
    bot.height = 34
    bot.range = 170
    bot.speed = 60
    bot.level = 80
    bot.mp = 1000
    bot.rip = false
    bot.ready = true
    Object.assign(bot, overrides)
    return bot
}

function makeWarrior(overrides: Partial<Warrior> = {}): Warrior {
    const bot = new Warrior("", "", "", testG, serverData)
    bot.id = "war1"
    bot.map = "main"
    bot.in = "main"
    bot.x = 0
    bot.y = 0
    bot.width = 26
    bot.height = 34
    bot.range = 60
    bot.speed = 60
    bot.level = 80
    bot.mp = 1000
    bot.max_mp = 1000
    bot.rip = false
    bot.ready = true
    Object.assign(bot, overrides)
    return bot
}

function makeNPCPlayer(id: "$Kane" | "$Angel", x: number, y: number): Player {
    return new Player(
        {
            armor: 0,
            c: {},
            cid: 1,
            ctype: "merchant",
            cx: {},
            hp: 1000,
            id,
            level: 1,
            max_hp: 1000,
            name: id === "$Kane" ? "Kane" : "Angel",
            npc: "citizen0",
            owner: "",
            q: {},
            s: {},
            skin: "",
            speed: 50,
            x,
            y,
        },
        "main",
        "main",
        testG,
    )
}

let originalPathfinderG: GData

beforeAll(() => {
    const pathfinder = Pathfinder as unknown as { G: GData }
    originalPathfinderG = pathfinder.G
    pathfinder.G = testG
})

afterAll(() => {
    const pathfinder = Pathfinder as unknown as { G: GData }
    pathfinder.G = originalPathfinderG
})

afterEach(() => {
    jest.restoreAllMocks()
})

test("getKiteRange leaves a 10px buffer capped at 20% of range", () => {
    expect(getKiteRange(0)).toBe(0)
    expect(getKiteRange(30)).toBe(24)
    expect(getKiteRange(50)).toBe(40)
    expect(getKiteRange(55)).toBe(45)
    expect(getKiteRange(250)).toBe(240)
})

describe("findKitePathPoints", () => {
    const bot = { height: 34, in: "main", map: "main" as const, width: 26, x: 0, y: 0 }

    test("clips horizontal and vertical paths to exact hitbox kiteRange", () => {
        const monster = makeMonster({ x: 0, y: 0 })
        const kiteRange = getKiteRange(170)

        const horizontal = findKitePathPoints(
            { ...bot, x: 100, y: 0 },
            monster,
            [
                { map: "main", x: 100, y: 0 },
                { map: "main", x: 500, y: 0 },
            ],
            kiteRange,
        )
        expect(horizontal).toHaveLength(1)
        const hDist = getHitboxDistanceAt(bot, horizontal[0], monster)
        expect(hDist).toBeGreaterThanOrEqual(kiteRange - 0.1)
        expect(hDist).toBeLessThanOrEqual(kiteRange)
        expect(horizontal[0].x).toBeCloseTo(160 + (26 + 28) / 2, 1)

        const vertical = findKitePathPoints(
            { ...bot, x: 0, y: 100 },
            monster,
            [
                { map: "main", x: 0, y: 100 },
                { map: "main", x: 0, y: 500 },
            ],
            kiteRange,
        )
        expect(vertical).toHaveLength(1)
        const vDist = getHitboxDistanceAt(bot, vertical[0], monster)
        expect(vDist).toBeGreaterThanOrEqual(kiteRange - 0.1)
        expect(vDist).toBeLessThanOrEqual(kiteRange)
        expect(vertical[0].y).toBeCloseTo(160 + 34, 1)
    })

    test("advances past monster to kiteRange on destination side when monster is in between", () => {
        const monster = makeMonster({ x: 0, y: 0 })
        const kiteRange = getKiteRange(170)
        const points = findKitePathPoints(
            { ...bot, x: -100, y: 0 },
            monster,
            [
                { map: "main", x: -100, y: 0 },
                { map: "main", x: 500, y: 0 },
            ],
            kiteRange,
        )
        expect(points).toHaveLength(1)
        expect(points[0].x).toBeGreaterThan(0)
        const dist = getHitboxDistanceAt(bot, points[0], monster)
        expect(dist).toBeGreaterThanOrEqual(kiteRange - 0.1)
        expect(dist).toBeLessThanOrEqual(kiteRange)
    })

    test("handles buffer band (kiteRange, bot.range] without leaving range", () => {
        const monster = makeMonster({ x: 0, y: 0 })
        const kiteRange = getKiteRange(170)
        // Bot at x=192 has hitbox distance 192 - 27 = 165, inside (160, 170]
        const start = { ...bot, x: 192, y: 0 }

        const movingAway = findKitePathPoints(
            start,
            monster,
            [
                { map: "main", x: 192, y: 0 },
                { map: "main", x: 500, y: 0 },
            ],
            kiteRange,
        )
        expect(movingAway).toEqual([])

        const crossingThrough = findKitePathPoints(
            start,
            monster,
            [
                { map: "main", x: 192, y: 0 },
                { map: "main", x: -500, y: 0 },
            ],
            kiteRange,
        )
        expect(crossingThrough).toHaveLength(1)
        expect(crossingThrough[0].x).toBeLessThan(0)
        expect(getHitboxDistanceAt(bot, crossingThrough[0], monster)).toBeLessThanOrEqual(kiteRange)

        const multiSegmentEnter = findKitePathPoints(
            start,
            monster,
            [
                { map: "main", x: 192, y: 0 },
                { map: "main", x: 190, y: 5 },
                { map: "main", x: 0, y: 5 },
                { map: "main", x: -500, y: 5 },
            ],
            kiteRange,
        )
        expect(multiSegmentEnter.length).toBeGreaterThan(1)
        expect(multiSegmentEnter[0]).toEqual({ map: "main", x: 190, y: 5 })
        expect(getHitboxDistanceAt(bot, multiSegmentEnter[multiSegmentEnter.length - 1], monster)).toBeLessThanOrEqual(
            kiteRange,
        )

        const multiSegmentNeverEnter = findKitePathPoints(
            start,
            monster,
            [
                { map: "main", x: 192, y: 0 },
                { map: "main", x: 190, y: 5 },
                { map: "main", x: 400, y: 5 },
            ],
            kiteRange,
        )
        expect(multiSegmentNeverEnter).toEqual([])
    })

    test("stops multi-segment obstacle path at the exact kiteRange boundary", () => {
        const monster = makeMonster({ x: 0, y: 0 })
        const kiteRange = getKiteRange(170)
        const points = findKitePathPoints(
            { ...bot, x: 50, y: 0 },
            monster,
            [
                { map: "main", x: 50, y: 0 },
                { map: "main", x: 120, y: 0 },
                { map: "main", x: 120, y: 300 },
            ],
            kiteRange,
        )
        expect(points).toHaveLength(2)
        expect(points[0]).toEqual({ map: "main", x: 120, y: 0 })
        const dist = getHitboxDistanceAt(bot, points[1], monster)
        expect(dist).toBeGreaterThanOrEqual(kiteRange - 0.1)
        expect(dist).toBeLessThanOrEqual(kiteRange)
    })

    test("returns full path when destination is already inside kiteRange", () => {
        const monster = makeMonster({ x: 0, y: 0 })
        const kiteRange = getKiteRange(170)
        const points = findKitePathPoints(
            { ...bot, x: 20, y: 0 },
            monster,
            [
                { map: "main", x: 20, y: 0 },
                { map: "main", x: 60, y: 0 },
                { map: "main", x: 100, y: 0 },
            ],
            kiteRange,
        )
        expect(points).toEqual([
            { map: "main", x: 60, y: 0 },
            { map: "main", x: 100, y: 0 },
        ])
    })
})

describe("selectKiteDestination", () => {
    const kane = { id: "Kane", map: "main" as const, x: 200, y: 0 }
    const angel = { id: "Angel", map: "main" as const, x: -300, y: 0 }

    test("picks closest NPC and preserves previous within hysteresis", () => {
        expect(selectKiteDestination([kane, angel], { x: 0, y: 0 })?.id).toBe("Kane")

        // Angel is at distance 200, Kane is at distance 300 (diff = 100 <= hysteresis)
        expect(selectKiteDestination([kane, angel], { x: -100, y: 0 }, "Kane")?.id).toBe("Kane")

        // Angel is at distance 199, Kane is at distance 301 (diff = 102 > KITE_NPC_SWITCH_HYSTERESIS)
        const switchX = -100 - Math.ceil((KITE_NPC_SWITCH_HYSTERESIS - 99) / 2) - 1
        expect(selectKiteDestination([kane, angel], { x: switchX, y: 0 }, "Kane")?.id).toBe("Angel")

        // Falls back to available NPC if previous disappeared
        expect(selectKiteDestination([angel], { x: 0, y: 0 }, "Kane")?.id).toBe("Angel")
    })
})

describe("SpecialMonsterMoveStrategy kiting", () => {
    test("kites leader toward $Kane to exact hitbox kiteRange without smartMove overshoot", async () => {
        jest.spyOn(Pathfinder, "canWalkPath").mockReturnValue(true)

        const strategy = new TestSpecialMonsterMoveStrategy({ disableCheckDB: true, typeList: ["grinch"] })
        const monster = makeMonster({ x: 0, y: 0 })
        const kane = makeNPCPlayer("$Kane", 500, 0)
        const bot = makeMage({
            party: "p1",
            partyData: { list: ["bot1"], party: {} },
            x: 100,
            y: 0,
        })
        bot.entities.set(monster.id, monster)
        bot.players.set("$Kane", kane)

        const moveSpy = jest.spyOn(bot, "move").mockResolvedValue({ map: "main", x: bot.x, y: bot.y })
        const smartMoveSpy = jest.spyOn(bot, "smartMove").mockResolvedValue({ map: "main", x: bot.x, y: bot.y })

        await strategy.runKiteToNPC(bot)

        expect(smartMoveSpy).not.toHaveBeenCalled()
        expect(moveSpy).toHaveBeenCalledTimes(1)
        const [targetX, targetY] = moveSpy.mock.calls[0]
        const distAtTarget = getHitboxDistanceAt(bot, { x: targetX, y: targetY }, monster)
        expect(distAtTarget).toBeCloseTo(getKiteRange(bot.range), 1)
        expect(distAtTarget).toBeLessThanOrEqual(bot.range)
    })

    test("stops in-flight overshooting movement when already at kiteRange", async () => {
        jest.spyOn(Pathfinder, "canWalkPath").mockReturnValue(true)
        jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)

        const strategy = new TestSpecialMonsterMoveStrategy({ disableCheckDB: true, typeList: ["grinch"] })
        const monster = makeMonster({ x: 0, y: 0 })
        const kane = makeNPCPlayer("$Kane", 500, 0)
        const bot = makeMage({
            going_x: 350,
            going_y: 0,
            moving: true,
            party: "p1",
            partyData: { list: ["bot1"], party: {} },
            x: 187, // hitbox distance = 187 - 27 = 160 === kiteRange
            y: 0,
        })
        bot.entities.set(monster.id, monster)
        bot.players.set("$Kane", kane)

        const moveSpy = jest.spyOn(bot, "move").mockResolvedValue({ map: "main", x: bot.x, y: bot.y })

        await strategy.runKiteToNPC(bot)

        expect(moveSpy).toHaveBeenCalledTimes(1)
        expect(moveSpy).toHaveBeenCalledWith(bot.x, bot.y, {
            disableAlreadyThereCheck: true,
            disableErrorLogs: true,
            resolveOnStart: true,
        })
    })

    test("skips redundant move when already gliding within KITE_MIN_MOVE_DISTANCE of target", async () => {
        jest.spyOn(Pathfinder, "canWalkPath").mockReturnValue(true)
        jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)

        const strategy = new TestSpecialMonsterMoveStrategy({ disableCheckDB: true, typeList: ["grinch"] })
        const monster = makeMonster({ x: 0, y: 0 })
        const kane = makeNPCPlayer("$Kane", 500, 0)
        // Expected targetX for kiteRange=160 is ~187
        const bot = makeMage({
            going_x: 186.5,
            going_y: 0,
            moving: true,
            party: "p1",
            partyData: { list: ["bot1"], party: {} },
            x: 120,
            y: 0,
        })
        bot.entities.set(monster.id, monster)
        bot.players.set("$Kane", kane)

        const moveSpy = jest.spyOn(bot, "move").mockResolvedValue({ map: "main", x: bot.x, y: bot.y })

        await strategy.runKiteToNPC(bot)

        expect(moveSpy).not.toHaveBeenCalled()
    })

    test("adjusts approach getWithin for hitbox offset and caps warrior dash at kiteRange", async () => {
        jest.spyOn(Pathfinder, "canWalkPath").mockReturnValue(true)
        jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)

        const strategy = new TestSpecialMonsterMoveStrategy({ disableCheckDB: true, typeList: ["grinch"] })
        const monster = makeMonster({ x: 0, y: 0 })

        // Mage at x=300 (hitbox dist 273 > range 170) should pass center-to-center getWithin = 160 + 27 = 187
        const mage = makeMage({ x: 300, y: 0 })
        mage.entities.set(monster.id, monster)
        const smartMoveSpy = jest.spyOn(mage, "smartMove").mockResolvedValue({ map: "main", x: 187, y: 0 })

        await strategy.runMove(mage)

        expect(smartMoveSpy).toHaveBeenCalledTimes(1)
        expect(smartMoveSpy.mock.calls[0][1]?.getWithin).toBe(getKiteRange(mage.range) + (13 + 14))

        // Warrior at x=100 (hitbox dist 73 > range 60, kiteRange 50) needs only 23px to reach kiteRange
        const warrior = makeWarrior({ x: 100, y: 0 })
        jest.spyOn(warrior, "canUse").mockReturnValue(true)
        const dashSpy = jest.spyOn(warrior, "dash").mockResolvedValue(undefined)

        await strategy.runUseWarriorDash(warrior, monster)

        expect(dashSpy).toHaveBeenCalledTimes(1)
        const dashDest = dashSpy.mock.calls[0][0]
        const distMoved = Tools.distance({ x: warrior.x, y: warrior.y }, dashDest)
        expect(distMoved).toBeCloseTo(23, 5)
    })

    test("avoids other maps when pathfinding around obstacles", async () => {
        jest.spyOn(Pathfinder, "canWalkPath")
            .mockReturnValueOnce(false)
            .mockReturnValue(true)
        const getPathSpy = jest.spyOn(Pathfinder, "getPath").mockReturnValue([
            { map: "main", method: "move", x: 50, y: 0 },
            { map: "main", method: "move", x: 120, y: 0 },
            { map: "main", method: "move", x: 120, y: 300 },
        ])

        const strategy = new TestSpecialMonsterMoveStrategy({ disableCheckDB: true, typeList: ["grinch"] })
        const monster = makeMonster({ x: 0, y: 0 })
        const kane = makeNPCPlayer("$Kane", 120, 300)
        const bot = makeMage({
            party: "p1",
            partyData: { list: ["bot1"], party: {} },
            x: 50,
            y: 0,
        })
        bot.entities.set(monster.id, monster)
        bot.players.set("$Kane", kane)

        const moveSpy = jest.spyOn(bot, "move").mockResolvedValue({ map: "main", x: bot.x, y: bot.y })

        await strategy.runKiteToNPC(bot)

        expect(getPathSpy).toHaveBeenCalledWith(
            { map: "main", x: 50, y: 0 },
            { map: "main", x: 120, y: 300 },
            { avoidMaps: ["mtunnel"], avoidTownWarps: true, speed: bot.speed },
        )
        expect(moveSpy).toHaveBeenCalledTimes(1)
        const [targetX, targetY] = moveSpy.mock.calls[0]
        expect(getHitboxDistanceAt(bot, { x: targetX, y: targetY }, monster)).toBeLessThanOrEqual(getKiteRange(bot.range))
    })

    test("does not walk toward doors when getPath crosses map boundaries", async () => {
        jest.spyOn(Pathfinder, "canWalkPath").mockReturnValue(false)
        jest.spyOn(Pathfinder, "getPath").mockReturnValue([
            { map: "main", method: "move", x: 50, y: 0 },
            { map: "main", method: "move", x: 100, y: 0 },
            { map: "mtunnel", method: "door", spawn: 0, x: 0, y: 0 },
        ])

        const strategy = new TestSpecialMonsterMoveStrategy({ disableCheckDB: true, typeList: ["grinch"] })
        const monster = makeMonster({ x: 0, y: 0 })
        const kane = makeNPCPlayer("$Kane", 500, 0)
        const bot = makeMage({
            party: "p1",
            partyData: { list: ["bot1"], party: {} },
            x: 50,
            y: 0,
        })
        bot.entities.set(monster.id, monster)
        bot.players.set("$Kane", kane)

        const moveSpy = jest.spyOn(bot, "move").mockResolvedValue({ map: "main", x: bot.x, y: bot.y })

        await strategy.runKiteToNPC(bot)

        expect(moveSpy).not.toHaveBeenCalled()
    })
})
