import { type GData, type MonsterName, Entity, Warrior } from "alclient"
import { shouldAgitateGrinch } from "./grinch.js"

const testG = {
    dimensions: {},
    maps: {
        main: { safe: false },
    },
    monsters: {
        arcticbee: { hp: 1200, mp: 10 },
        bee: { hp: 150, mp: 10 },
        bscorpion: { hp: 100_000, mp: 100 },
        grinch: { hp: 24_000_000, mp: 480_000 },
    },
    skills: {
        agitate: {
            class: ["warrior"],
            cooldown: 2200,
            hostile: true,
            level: 68,
            mp: 420,
            range: 320,
        },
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

type EntitySpec = {
    id: string
    target?: string
    type: MonsterName
    x?: number
    y?: number
}

function makeWarrior(entities: EntitySpec[], overrides: Partial<Warrior> = {}): Warrior {
    const bot = new Warrior("", "", "", testG, serverData)
    bot.map = "main"
    bot.in = "main"
    bot.x = 0
    bot.y = 0
    bot.level = 80
    bot.mp = 1000
    bot.courage = 1
    bot.targets = 0
    bot.rip = false
    bot.ready = true
    Object.assign(bot, overrides)

    for (const spec of entities) {
        bot.entities.set(
            spec.id,
            new Entity(
                {
                    cid: 1,
                    going_x: spec.x ?? 0,
                    going_y: spec.y ?? 0,
                    hp: testG.monsters[spec.type].hp,
                    id: spec.id,
                    s: {},
                    target: spec.target,
                    type: spec.type,
                    x: spec.x ?? 0,
                    y: spec.y ?? 0,
                },
                "main",
                "main",
                testG,
            ),
        )
    }

    return bot
}

test("agitates untargeted grinch alone or with idle monsters even over courage", () => {
    expect(shouldAgitateGrinch(makeWarrior([{ id: "g1", type: "grinch", x: 100 }]))).toBe(true)

    const overCourageBot = makeWarrior(
        [
            { id: "g1", type: "grinch", x: 320 },
            { id: "b1", type: "bee", x: 50 },
            { id: "a1", type: "arcticbee", x: -100 },
        ],
        { courage: 1, targets: 5 },
    )
    expect(shouldAgitateGrinch(overCourageBot)).toBe(true)
})

test("does not agitate when grinch is targeted, out of range, or skill unusable", () => {
    expect(shouldAgitateGrinch(makeWarrior([{ id: "g1", target: "Someone", type: "grinch", x: 100 }]))).toBe(false)
    expect(shouldAgitateGrinch(makeWarrior([{ id: "g1", type: "grinch", x: 400 }]))).toBe(false)
    expect(shouldAgitateGrinch(makeWarrior([{ id: "g1", type: "grinch", x: 100 }], { mp: 419 }))).toBe(false)

    const onCooldown = makeWarrior([{ id: "g1", type: "grinch", x: 100 }])
    onCooldown.nextSkill.set("agitate", new Date(Date.now() + 2000))
    expect(shouldAgitateGrinch(onCooldown)).toBe(false)
})

test("does not agitate when an untargeted non-idle monster is in range", () => {
    const bot = makeWarrior([
        { id: "g1", type: "grinch", x: 100 },
        { id: "s1", type: "bscorpion", x: 200 },
    ])
    expect(shouldAgitateGrinch(bot)).toBe(false)
})

test("still agitates when a non-idle monster in range already has a target", () => {
    const bot = makeWarrior([
        { id: "g1", type: "grinch", x: 100 },
        { id: "s1", target: "Stranger", type: "bscorpion", x: 200 },
    ])
    expect(shouldAgitateGrinch(bot)).toBe(true)
})
