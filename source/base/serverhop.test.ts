import type { ServerInfoData } from "alclient"
import {
    type HolidaySeasonEntity,
    type HolidaySeasonGData,
    type HolidaySeasonServer,
    type ServerHopEntity,
    SERVER_HOP_MONSTER_PRIORITY,
    SERVER_HOP_NON_COOP_MONSTERS,
    buildHolidaySeasonMonsterPriority,
    buildServerHopMonsterFilters,
    buildServerHopMonsterPriority,
    pickHolidaySeasonBoss,
} from "./serverhop.js"

const testG: HolidaySeasonGData = {
    monsters: {
        grinch: { hp: 24_000_000 },
        rudolph: { hp: 4_000_000 },
        snowman: { hp: 1200 },
    },
}

test("interleaves rudolph and grinch by remaining HP percentage ahead of snowman", () => {
    const grinchAheadEntities: HolidaySeasonEntity[] = [
        { hp: 2_000_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" }, // 50% remaining
        { hp: 1, serverIdentifier: "I", serverRegion: "US", type: "snowman" }, // 0.08% remaining, lower tier
        { hp: 4_800_000, serverIdentifier: "I", serverRegion: "US", type: "grinch" }, // 20% remaining
    ]

    expect(buildHolidaySeasonMonsterPriority(grinchAheadEntities, [], testG).map((monster) => monster.type)).toEqual([
        "grinch",
        "rudolph",
        "snowman",
    ])

    const rudolphAheadEntities: HolidaySeasonEntity[] = [
        { hp: 4_800_000, serverIdentifier: "I", serverRegion: "US", type: "grinch" }, // 20% remaining
        { hp: 1, serverIdentifier: "I", serverRegion: "US", type: "snowman" },
        { hp: 3_600_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" }, // 10% remaining
    ]

    expect(buildHolidaySeasonMonsterPriority(rudolphAheadEntities, [], testG).map((monster) => monster.type)).toEqual([
        "rudolph",
        "grinch",
        "snowman",
    ])
})

test("sorts rudolph highest HP first", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 120_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" },
        { hp: 3_600_000, serverIdentifier: "II", serverRegion: "EU", type: "rudolph" },
        { hp: 2_000_000, serverIdentifier: "I", serverRegion: "EU", type: "rudolph" },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities, [], testG)

    expect(result.map((monster) => monster.hp)).toEqual([3_600_000, 2_000_000, 120_000])
})

test("sorts grinch and snowman lowest HP first", () => {
    const entities: HolidaySeasonEntity[] = [
        { hp: 12_000_000, serverIdentifier: "I", serverRegion: "US", type: "grinch" },
        { hp: 3_000_000, serverIdentifier: "I", serverRegion: "EU", type: "grinch" },
        { hp: 800, serverIdentifier: "I", serverRegion: "US", type: "snowman" },
        { hp: 200, serverIdentifier: "I", serverRegion: "EU", type: "snowman" },
    ]

    const result = buildHolidaySeasonMonsterPriority(entities, [], testG)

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

    const result = buildHolidaySeasonMonsterPriority(entities, [], testG)

    expect(result.map((monster) => `${monster.serverRegion}${monster.serverIdentifier}`)).toEqual([
        "EUI",
        "USI",
        "USPVP",
    ])
})

test("breaks exact percentage ties between rudolph and grinch by non-PVP then rudolph", () => {
    const pvpTieEntities: HolidaySeasonEntity[] = [
        { hp: 3_600_000, serverIdentifier: "PVP", serverRegion: "US", type: "rudolph" }, // 10% remaining
        { hp: 2_400_000, serverIdentifier: "I", serverRegion: "EU", type: "grinch" }, // 10% remaining
    ]

    expect(
        buildHolidaySeasonMonsterPriority(pvpTieEntities, [], testG).map(
            (monster) => `${monster.type}:${monster.serverRegion}${monster.serverIdentifier}`,
        ),
    ).toEqual(["grinch:EUI", "rudolph:USPVP"])

    const nonPvpTieEntities: HolidaySeasonEntity[] = [
        { hp: 2_400_000, serverIdentifier: "I", serverRegion: "EU", type: "grinch" }, // 10% remaining
        { hp: 3_600_000, serverIdentifier: "I", serverRegion: "US", type: "rudolph" }, // 10% remaining
    ]

    expect(
        buildHolidaySeasonMonsterPriority(nonPvpTieEntities, [], testG).map(
            (monster) => `${monster.type}:${monster.serverRegion}${monster.serverIdentifier}`,
        ),
    ).toEqual(["rudolph:USI", "grinch:EUI"])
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

    const result = buildHolidaySeasonMonsterPriority(entities, servers, undefined)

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

    const rudolphCloserServers: HolidaySeasonServer[] = [
        {
            S: {
                grinch: { hp: 1_500_000, live: true, map: "main", max_hp: 24_000_000 }, // 6.25% remaining
                rudolph: { hp: 3_800_000, live: true, map: "winterland", max_hp: 4_000_000 }, // 5% remaining
            },
            serverIdentifier: "I",
            serverRegion: "EU",
        },
        {
            S: {
                grinch: { hp: 2_400_000, live: true, map: "main", max_hp: 24_000_000 }, // 10% remaining
            },
            serverIdentifier: "I",
            serverRegion: "US",
        },
    ]

    const rudolphAheadResult = buildHolidaySeasonMonsterPriority(
        [{ hp: 2_400_000, name: "g_us", serverIdentifier: "I", serverRegion: "US", type: "grinch" }],
        rudolphCloserServers,
        undefined,
    )

    expect(
        rudolphAheadResult.map((monster) => `${monster.type}:${monster.serverRegion}${monster.serverIdentifier}`),
    ).toEqual(["rudolph:EUI", "grinch:EUI", "grinch:USI"])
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

    const result = buildHolidaySeasonMonsterPriority(entities, [], testG)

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

test("picks active holiday boss by lowest remaining HP percentage", () => {
    expect(pickHolidaySeasonBoss(undefined, testG)).toBeUndefined()

    const neitherLive: ServerInfoData = {
        grinch: { live: false, spawn: "2026-12-01T12:00:00Z" },
        rudolph: { live: false, spawn: "2026-12-01T12:00:00Z" },
    }
    expect(pickHolidaySeasonBoss(neitherLive, testG)).toBeUndefined()

    const onlyRudolph: ServerInfoData = {
        grinch: { live: false, spawn: "2026-12-01T12:00:00Z" },
        rudolph: { hp: 100_000, live: true, map: "winterland", max_hp: 4_000_000 },
    }
    expect(pickHolidaySeasonBoss(onlyRudolph, testG)).toBe("rudolph")

    const onlyGrinch: ServerInfoData = {
        grinch: { hp: 20_000_000, live: true, map: "main", max_hp: 24_000_000 },
        rudolph: { live: false, spawn: "2026-12-01T12:00:00Z" },
    }
    expect(pickHolidaySeasonBoss(onlyGrinch, testG)).toBe("grinch")

    const grinchCloser: ServerInfoData = {
        grinch: { hp: 4_800_000, live: true, map: "main", max_hp: 24_000_000 }, // 20% remaining
        rudolph: { hp: 2_000_000, live: true, map: "winterland", max_hp: 4_000_000 }, // 50% remaining
    }
    expect(pickHolidaySeasonBoss(grinchCloser, testG)).toBe("grinch")

    const rudolphCloser: ServerInfoData = {
        grinch: { hp: 4_800_000, live: true, map: "main", max_hp: 24_000_000 }, // 20% remaining
        rudolph: { hp: 3_600_000, live: true, map: "winterland", max_hp: 4_000_000 }, // 10% remaining
    }
    expect(pickHolidaySeasonBoss(rudolphCloser, testG)).toBe("rudolph")

    const exactTie: ServerInfoData = {
        grinch: { hp: 2_400_000, live: true, map: "main", max_hp: 24_000_000 }, // 10% remaining
        rudolph: { hp: 3_600_000, live: true, map: "winterland", max_hp: 4_000_000 }, // 10% remaining
    }
    expect(pickHolidaySeasonBoss(exactTie, testG)).toBe("rudolph")

    const zeroMaxHpFallback: ServerInfoData = {
        grinch: { hp: 4_800_000, live: true, map: "main", max_hp: 0 }, // falls back to 24M => 20% remaining
        rudolph: { hp: 2_000_000, live: true, map: "winterland", max_hp: 0 }, // falls back to 4M => 50% remaining
    }
    expect(pickHolidaySeasonBoss(zeroMaxHpFallback, testG)).toBe("grinch")
})

test("builds server hop filters for rare monsters", () => {
    const fixedNow = Date.UTC(2026, 11, 1, 12, 0, 0)
    const allow = ["earthWar", "earthPri"]

    expect(SERVER_HOP_MONSTER_PRIORITY).toEqual([
        "franky",
        "crabxx",
        "icegolem",
        "paledino",
        "mimic",
        "manyeye",
        "goldenbot",
        "goldenbat",
        "cutebee",
    ])
    expect(SERVER_HOP_NON_COOP_MONSTERS).toEqual([
        "paledino",
        "mimic",
        "manyeye",
        "goldenbot",
        "goldenbat",
        "cutebee",
    ])

    // Non-PVP filter omits serverIdentifier restriction
    const allServersFilters = buildServerHopMonsterFilters(false, allow, fixedNow)
    expect(allServersFilters).toEqual({
        $or: [
            { type: { $nin: SERVER_HOP_NON_COOP_MONSTERS } },
            { target: undefined },
            { target: null },
            { target: { $in: allow } },
        ],
        lastSeen: { $gt: fixedNow - 30000 },
        type: { $in: SERVER_HOP_MONSTER_PRIORITY },
    })
    expect(allServersFilters.serverIdentifier).toBeUndefined()

    // Avoid-PVP filter excludes PVP servers
    const noPvpFilters = buildServerHopMonsterFilters(true, allow, fixedNow)
    expect(noPvpFilters.serverIdentifier).toEqual({ $ne: "PVP" })
})

test("ranks rare monsters and filters instanced spawns", () => {
    const fixedTimestamp = Date.UTC(2026, 11, 1, 12, 0, 0)
    const entities: ServerHopEntity[] = [
        { hp: 300, lastSeen: fixedTimestamp, map: "main", name: "cb1", serverIdentifier: "I", serverRegion: "EU", type: "cutebee" },
        { hp: 24_000, lastSeen: fixedTimestamp, map: "cave", name: "gb1", serverIdentifier: "I", serverRegion: "EU", type: "goldenbat" },
        { hp: 500_000, lastSeen: fixedTimestamp, map: "uhills", name: "gbot1", serverIdentifier: "I", serverRegion: "EU", type: "goldenbot" },
        { hp: 2_520_000, lastSeen: fixedTimestamp, map: "level2w", name: "me1", serverIdentifier: "I", serverRegion: "EU", type: "manyeye" },
        { hp: 2_240_000, lastSeen: fixedTimestamp, map: "ucliffs", name: "mm1", serverIdentifier: "I", serverRegion: "EU", type: "mimic" },
        { hp: 1_320_000, lastSeen: fixedTimestamp, map: "mforest", name: "pd1", serverIdentifier: "I", serverRegion: "EU", type: "paledino" },
        { hp: 16_000_000, lastSeen: fixedTimestamp, map: "winterland", name: "ig1", serverIdentifier: "I", serverRegion: "EU", type: "icegolem" },
        // Instanced entity should be excluded
        { hp: 1_000_000, in: "crypt_1", lastSeen: fixedTimestamp, map: "crypt", name: "inst1", serverIdentifier: "I", serverRegion: "US", type: "franky" },
    ]

    const ranked = buildServerHopMonsterPriority(entities)
    expect(ranked.map((m) => m.type)).toEqual([
        "icegolem",
        "paledino",
        "mimic",
        "manyeye",
        "goldenbot",
        "goldenbat",
        "cutebee",
    ])
})

test("prefers non-PVP, lower HP, then server priority", () => {
    const fixedTimestamp = Date.UTC(2026, 11, 1, 12, 0, 0)
    const entities: ServerHopEntity[] = [
        { hp: 100_000, lastSeen: fixedTimestamp, map: "mforest", name: "pvp", serverIdentifier: "PVP", serverRegion: "EU", type: "paledino" },
        { hp: 900_000, lastSeen: fixedTimestamp, map: "mforest", name: "high_eu1", serverIdentifier: "I", serverRegion: "EU", type: "paledino" },
        { hp: 500_000, lastSeen: fixedTimestamp, map: "mforest", name: "tie_us1", serverIdentifier: "I", serverRegion: "US", type: "paledino" },
        { hp: 500_000, lastSeen: fixedTimestamp, map: "mforest", name: "tie_eu2", serverIdentifier: "II", serverRegion: "EU", type: "paledino" },
    ]

    const ranked = buildServerHopMonsterPriority(entities)
    expect(ranked.map((m) => m.id)).toEqual(["tie_eu2", "tie_us1", "high_eu1", "pvp"])
})
