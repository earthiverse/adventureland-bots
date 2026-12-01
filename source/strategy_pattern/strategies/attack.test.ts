import { type GData, type MonsterName, Entity, Mage } from "alclient"
import { type SwitchEquipmentOptions, findMatchingSwitchConfig } from "./attack.js"

const testG = {
    dimensions: {},
    monsters: {
        dragold: { hp: 36_000_000, mp: 1000 },
        grinch: { hp: 24_000_000, mp: 480_000 },
        pinkgoo: { hp: 1000, mp: 100 },
        rudolph: { hp: 4_000_000, mp: 80_000 },
    },
} as unknown as GData

const serverData = {
    region: "ASIA" as const,
    name: "I" as const,
    address: "test",
    path: "/test",
    players: 0,
    key: "ASIAI",
}

function makeBot(entities: Array<{ id: string; type: MonsterName; hp: number }> = []): Mage {
    const bot = new Mage("", "", "", testG, serverData)
    bot.map = "winterland"
    bot.in = "winterland"
    for (const data of entities) {
        bot.entities.set(
            data.id,
            new Entity(
                { ...data, cid: 1, going_x: 0, going_y: 0, s: {}, x: 0, y: 0 },
                "winterland",
                "winterland",
                testG,
            ),
        )
    }
    return bot
}

test("matches visible monster below threshold", () => {
    const luck = { attributes: ["luck" as const] }
    const config: SwitchEquipmentOptions[] = [{ generate: luck, hpLessThan: 500_000, type: "dragold" }]

    expect(findMatchingSwitchConfig(makeBot([{ id: "d1", type: "dragold", hp: 500_000 }]), config)).toBeUndefined()
    expect(findMatchingSwitchConfig(makeBot([{ id: "d1", type: "dragold", hp: 499_999 }]), config)).toEqual({
        generate: luck,
        index: 0,
    })
})

test("matches any qualifying visible entity", () => {
    const luck = { attributes: ["luck" as const] }
    const config: SwitchEquipmentOptions[] = [{ generate: luck, hpLessThan: 500_000, type: "dragold" }]
    const bot = makeBot([
        { id: "d1", type: "dragold", hp: 1_000_000 },
        { id: "d2", type: "dragold", hp: 250_000 },
    ])

    expect(findMatchingSwitchConfig(bot, config)).toEqual({ generate: luck, index: 0 })
})

test("matches visible monster above threshold", () => {
    const luck = { attributes: ["luck" as const] }
    const config: SwitchEquipmentOptions[] = [
        { checkServerInfo: true, generate: luck, hpGreaterThan: 3_500_000, type: "rudolph" },
    ]

    expect(findMatchingSwitchConfig(makeBot([{ id: "r1", type: "rudolph", hp: 3_500_000 }]), config)).toBeUndefined()
    expect(findMatchingSwitchConfig(makeBot([{ id: "r1", type: "rudolph", hp: 3_500_001 }]), config)).toEqual({
        generate: luck,
        index: 0,
    })
})

test("matches monster within HP range", () => {
    const mid = { attributes: ["attack" as const] }
    const config: SwitchEquipmentOptions[] = [
        { checkServerInfo: true, generate: mid, hpGreaterThan: 1_000_000, hpLessThan: 3_500_000, type: "rudolph" },
    ]

    expect(findMatchingSwitchConfig(makeBot([{ id: "r1", type: "rudolph", hp: 1_000_000 }]), config)).toBeUndefined()
    expect(findMatchingSwitchConfig(makeBot([{ id: "r1", type: "rudolph", hp: 3_500_000 }]), config)).toBeUndefined()
    expect(findMatchingSwitchConfig(makeBot([{ id: "r1", type: "rudolph", hp: 1_000_001 }]), config)).toEqual({
        generate: mid,
        index: 0,
    })
    expect(findMatchingSwitchConfig(makeBot([{ id: "r1", type: "rudolph", hp: 3_499_999 }]), config)).toEqual({
        generate: mid,
        index: 0,
    })

    const botS = makeBot()
    botS.S = { rudolph: { hp: 2_000_000, live: true, map: "winterland", max_hp: 4_000_000 } }
    expect(findMatchingSwitchConfig(botS, config)).toEqual({ generate: mid, index: 0 })
})

test("falls back to live server info", () => {
    const luck = { attributes: ["luck" as const] }

    const belowConfig: SwitchEquipmentOptions[] = [
        { checkServerInfo: true, generate: luck, hpLessThan: 2_000_000, type: "grinch" },
    ]
    const botBelow = makeBot()
    botBelow.S = {
        grinch: { hp: 1_999_999, live: true, map: "main", max_hp: 24_000_000 },
    }
    expect(findMatchingSwitchConfig(botBelow, belowConfig)).toEqual({ generate: luck, index: 0 })

    const botNotLive = makeBot()
    botNotLive.S = { grinch: { live: false, spawn: "2026-12-01T12:00:00Z" } }
    expect(findMatchingSwitchConfig(botNotLive, belowConfig)).toBeUndefined()

    const noFallbackConfig: SwitchEquipmentOptions[] = [{ generate: luck, hpLessThan: 2_000_000, type: "grinch" }]
    expect(findMatchingSwitchConfig(botBelow, noFallbackConfig)).toBeUndefined()

    const aboveConfig: SwitchEquipmentOptions[] = [
        { checkServerInfo: true, generate: luck, hpGreaterThan: 3_500_000, type: "rudolph" },
    ]
    const botAbove = makeBot()
    botAbove.S = {
        rudolph: { hp: 3_500_001, live: true, map: "winterland", max_hp: 4_000_000 },
    }
    expect(findMatchingSwitchConfig(botAbove, aboveConfig)).toEqual({ generate: luck, index: 0 })
})

test("prefers visible entity over server info", () => {
    const luck = { attributes: ["luck" as const] }
    const config: SwitchEquipmentOptions[] = [
        { checkServerInfo: true, generate: luck, hpGreaterThan: 3_500_000, type: "rudolph" },
    ]
    const bot = makeBot([{ id: "r1", type: "rudolph", hp: 3_400_000 }])
    bot.S = {
        rudolph: { hp: 3_900_000, live: true, map: "winterland", max_hp: 4_000_000 },
    }

    expect(findMatchingSwitchConfig(bot, config)).toBeUndefined()
})

test("returns first qualifying switch entry", () => {
    const first = { attributes: ["luck" as const] }
    const second = { attributes: ["gold" as const] }
    const config: SwitchEquipmentOptions[] = [
        { generate: first, hpLessThan: 5, type: "pinkgoo" },
        { generate: second, hpLessThan: 2_000_000, type: "grinch" },
    ]
    const bot = makeBot([
        { id: "p1", type: "pinkgoo", hp: 3 },
        { id: "g1", type: "grinch", hp: 1_000_000 },
    ])

    expect(findMatchingSwitchConfig(bot, config)).toEqual({ generate: first, index: 0 })
})
