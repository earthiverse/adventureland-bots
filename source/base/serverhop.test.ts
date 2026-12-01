import {
    type HolidaySeasonEntity,
    type HolidaySeasonServer,
    buildHolidaySeasonMonsterPriority,
} from "./serverhop.js"

test("orders grinch, snowman, then rudolph", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 3_000_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" },
        { hp: 100, serverIdentifier: "I", serverRegion: "US", type: "snowman" },
        { hp: 10_000_000, serverIdentifier: "I", serverRegion: "US", type: "grinch" },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities)

    expect(result.map((monster) => monster.type)).toEqual(["grinch", "snowman", "rudolph"])
})

test("sorts rudolph highest HP first", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 120_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" },
        { hp: 3_600_000, serverIdentifier: "II", serverRegion: "EU", type: "rudolph" },
        { hp: 2_000_000, serverIdentifier: "I", serverRegion: "EU", type: "rudolph" },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities)

    expect(result.map((monster) => monster.hp)).toEqual([3_600_000, 2_000_000, 120_000])
})

test("sorts grinch and snowman lowest HP first", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 12_000_000, serverIdentifier: "I", serverRegion: "US", type: "grinch" },
        { hp: 3_000_000, serverIdentifier: "I", serverRegion: "EU", type: "grinch" },
        { hp: 800, serverIdentifier: "I", serverRegion: "US", type: "snowman" },
        { hp: 200, serverIdentifier: "I", serverRegion: "EU", type: "snowman" },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities)

    expect(result.map((monster) => [monster.type, monster.hp])).toEqual([
        ["grinch", 3_000_000],
        ["grinch", 12_000_000],
        ["snowman", 200],
        ["snowman", 800],
    ])
})

test("prefers non-PVP and server priority on ties", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 1_000_000, serverIdentifier: "PVP", serverRegion: "US", type: "rudolph" },
        { hp: 1_000_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" },
        { hp: 1_000_000, serverIdentifier: "I", serverRegion: "EU", type: "rudolph" },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities)

    expect(result.map((monster) => `${monster.serverRegion}${monster.serverIdentifier}`)).toEqual([
        "EUI",
        "USI",
        "USPVP",
    ])
})

test("falls back to live server info", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 1_500_000, name: "g1", serverIdentifier: "I", serverRegion: "US", type: "grinch" },
    ]
    const servers: HolidaySeasonServer[] = [
        {
            S: {
                grinch: { hp: 2_000_000, live: true, map: "main", max_hp: 24_000_000 },
                rudolph: { hp: 2_800_000, live: true, map: "winterland", max_hp: 4_000_000 },
                snowman: { hp: 500, live: true, map: "winterland", max_hp: 500 },
            },
            serverIdentifier: "I",
            serverRegion: "US",
        },
        {
            S: {
                grinch: { hp: 5_000_000, live: true, map: "main", max_hp: 24_000_000 },
                rudolph: { live: false, spawn: "2026-12-01T12:00:00Z" },
            },
            serverIdentifier: "I",
            serverRegion: "EU",
        },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities, servers)

    expect(result).toEqual([
        {
            hp: 1_500_000,
            id: "g1",
            lastSeen: undefined,
            level: undefined,
            map: undefined,
            serverIdentifier: "I",
            serverRegion: "US",
            target: undefined,
            type: "grinch",
            x: undefined,
            y: undefined,
        },
        {
            hp: 5_000_000,
            serverIdentifier: "I",
            serverRegion: "EU",
            type: "grinch",
        },
        {
            hp: 2_800_000,
            serverIdentifier: "I",
            serverRegion: "US",
            type: "rudolph",
        },
    ])
})

test("skips instanced entities", () => {
    const fixedTimestamp = Date.UTC(2026, 11, 1, 12, 0, 0)
    const entities: HolidaySeasonEntity[] = [
        {
            hp: 500_000,
            in: "crypt_1",
            lastSeen: fixedTimestamp,
            map: "crypt",
            serverIdentifier: "I",
            serverRegion: "US",
            type: "grinch",
        },
        {
            hp: 2_000_000,
            in: "winterland",
            lastSeen: fixedTimestamp,
            map: "winterland",
            name: "r1",
            serverIdentifier: "I",
            serverRegion: "EU",
            type: "rudolph",
            x: 1175,
            y: -1562,
        },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities)

    expect(result).toEqual([
        {
            hp: 2_000_000,
            id: "r1",
            lastSeen: "2026-12-01T12:00:00.000Z",
            level: undefined,
            map: "winterland",
            serverIdentifier: "I",
            serverRegion: "EU",
            target: undefined,
            type: "rudolph",
            x: 1175,
            y: -1562,
        },
    ])
})
