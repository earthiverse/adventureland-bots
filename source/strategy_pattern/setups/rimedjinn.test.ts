import { type GData, type StatusInfo, Entity, Warrior } from "alclient"
import { compareRimeDjinnTarget, shouldStompRimeDjinn } from "./rimedjinn.js"

const testG = {
    dimensions: {},
    maps: {
        winter_cove: { safe: false },
    },
    monsters: {
        harpy: { hp: 160_000, mp: 3_200 },
        rimedjinn: { hp: 640_000, mp: 12_800 },
    },
    skills: {
        stomp: {
            class: ["warrior"],
            cooldown: 24000,
            hostile: true,
            level: 52,
            mp: 120,
            range: 400,
            wtype: "basher",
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

type DjinnSpec = {
    hp?: number
    id: string
    s?: StatusInfo
    target?: string
    type?: "rimedjinn" | "harpy"
    x?: number
}

function makeWarrior(entities: DjinnSpec[]): Warrior {
    const bot = new Warrior("", "", "", testG, serverData)
    bot.map = "winter_cove"
    bot.in = "winter_cove"
    bot.x = 0
    bot.y = 0

    for (const spec of entities) {
        bot.entities.set(
            spec.id,
            new Entity(
                {
                    cid: 1,
                    going_x: spec.x ?? 0,
                    going_y: 0,
                    hp: spec.hp ?? testG.monsters[spec.type ?? "rimedjinn"].hp,
                    id: spec.id,
                    s: spec.s ?? {},
                    target: spec.target,
                    type: spec.type ?? "rimedjinn",
                    x: spec.x ?? 0,
                    y: 0,
                },
                "winter_cove",
                "winter_cove",
                testG,
            ),
        )
    }

    return bot
}

test("stomps only when rimedjinn has rimeshell", () => {
    expect(shouldStompRimeDjinn(makeWarrior([{ id: "d1", x: 100 }]))).toBe(false)
    expect(shouldStompRimeDjinn(makeWarrior([{ id: "d1", s: { rimeshell: { ms: 2000 } }, x: 500 }]))).toBe(false)
    expect(
        shouldStompRimeDjinn(
            makeWarrior([
                { id: "h1", s: { rimeshell: { ms: 2000 } }, type: "harpy", x: 100 },
                { id: "d1", x: 100 },
            ]),
        ),
    ).toBe(false)
    expect(shouldStompRimeDjinn(makeWarrior([{ id: "d1", s: { rimeshell: { ms: 2000 } }, x: 350 }]))).toBe(true)
})

test("prioritizes rimeshell, rimeexposed, targeted, lower HP", () => {
    const shelled = { hp: 300_000, s: { rimeshell: { ms: 2000 } }, target: "earthPri" }
    const exposed = { hp: 250_000, s: { rimeexposed: { ms: 4000 } }, target: "earthPri" }
    const targetedHigh = { hp: 500_000, s: {}, target: "earthPri" }
    const targetedLow = { hp: 400_000, s: {}, target: "earthPri" }
    const untargetedLow = { hp: 200_000, s: {} }

    expect(compareRimeDjinnTarget(shelled, exposed)).toBe(true)
    expect(compareRimeDjinnTarget(exposed, shelled)).toBe(false)

    expect(compareRimeDjinnTarget(exposed, targetedLow)).toBe(true)
    expect(compareRimeDjinnTarget(targetedLow, exposed)).toBe(false)

    expect(compareRimeDjinnTarget(targetedHigh, untargetedLow)).toBe(true)
    expect(compareRimeDjinnTarget(untargetedLow, targetedHigh)).toBe(false)

    expect(compareRimeDjinnTarget(targetedLow, targetedHigh)).toBe(true)
    expect(compareRimeDjinnTarget(targetedHigh, targetedLow)).toBe(false)
})
