import { type GData, type MonsterName, Entity, Warrior } from "alclient"
import { findTauntToTankTarget } from "./attack_warrior.js"

const testG = {
    dimensions: {},
    maps: {
        level2w: { safe: false },
    },
    monsters: {
        kobold: { hp: 640_000, mp: 12_800 },
        manyeye: { hp: 2_520_000, mp: 50_400 },
        oneeye: { hp: 420_000, mp: 8_400 },
    },
    skills: {
        taunt: {
            class: ["warrior"],
            cooldown: 3000,
            hostile: true,
            mp: 40,
            range: 200,
        },
    },
} as unknown as GData

const serverData = {
    address: "test",
    key: "EUI",
    name: "I" as const,
    path: "/test",
    players: 0,
    region: "EU" as const,
}

type EntitySpec = {
    hp?: number
    id: string
    target?: string
    type: MonsterName
    x?: number
    y?: number
}

function makeWarrior(entities: EntitySpec[], overrides: Partial<Warrior> = {}): Warrior {
    const bot = new Warrior("", "", "", testG, serverData)
    bot.id = "earthWar"
    bot.name = "earthWar"
    bot.map = "level2w"
    bot.in = "level2w"
    bot.x = 0
    bot.y = 0
    bot.level = 80
    bot.mp = 1000
    bot.rip = false
    bot.ready = true
    bot.party = "earthWar"
    bot.partyData = { list: ["earthWar", "earthPri", "earthMag"] } as Warrior["partyData"]
    Object.assign(bot, overrides)

    for (const spec of entities) {
        bot.entities.set(
            spec.id,
            new Entity(
                {
                    cid: 1,
                    going_x: spec.x ?? 0,
                    going_y: spec.y ?? 0,
                    hp: spec.hp ?? testG.monsters[spec.type].hp,
                    id: spec.id,
                    s: {},
                    target: spec.target,
                    type: spec.type,
                    x: spec.x ?? 0,
                    y: spec.y ?? 0,
                },
                "level2w",
                "level2w",
                testG,
            ),
        )
    }

    return bot
}

test("taunts party-targeted monster within range", () => {
    const bot = makeWarrior([
        { id: "self1", target: "earthWar", type: "oneeye", x: 50 },
        { id: "untargeted1", type: "oneeye", x: 50 },
        { id: "stranger1", target: "OtherPlayer", type: "oneeye", x: 50 },
        { id: "far1", target: "earthPri", type: "oneeye", x: 250 },
        { id: "party1", target: "earthPri", type: "manyeye", x: 150 },
    ])

    expect(findTauntToTankTarget(bot, { enableTauntToTank: true, typeList: ["manyeye", "oneeye"] })?.id).toBe(
        "party1",
    )
})

test("respects enableTauntToTank monster type filter", () => {
    const bot = makeWarrior([
        { id: "one1", target: "earthPri", type: "oneeye", x: 50 },
        { id: "many1", target: "earthMag", type: "manyeye", x: 100 },
    ])

    expect(
        findTauntToTankTarget(bot, { enableTauntToTank: ["manyeye"], typeList: ["manyeye", "oneeye"] })?.id,
    ).toBe("many1")
    expect(findTauntToTankTarget(bot, { enableTauntToTank: ["kobold"], typeList: ["manyeye", "oneeye"] })).toBeUndefined()
})

test("picks highest priority taunt target", () => {
    const bot = makeWarrior([
        { id: "one1", target: "earthPri", type: "oneeye", x: 50 },
        { id: "many1", target: "earthMag", type: "manyeye", x: 120 },
    ])
    const preferManyEye = (a: Entity, b: Entity) => a.type === "manyeye" && b.type !== "manyeye"

    expect(
        findTauntToTankTarget(bot, { enableTauntToTank: true, typeList: ["manyeye", "oneeye"] }, preferManyEye)?.id,
    ).toBe("many1")
})

test("skips taunt when disabled or unusable", () => {
    const bot = makeWarrior([{ id: "party1", target: "earthPri", type: "manyeye", x: 50 }])
    expect(findTauntToTankTarget(bot, { typeList: ["manyeye"] })).toBeUndefined()

    const noMpBot = makeWarrior([{ id: "party1", target: "earthPri", type: "manyeye", x: 50 }], { mp: 39 })
    expect(findTauntToTankTarget(noMpBot, { enableTauntToTank: true, typeList: ["manyeye"] })).toBeUndefined()
})
