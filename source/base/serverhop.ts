import AL, {
    GData,
    IEntity,
    MonsterName,
    PingCompensatedCharacter,
    ServerIdentifier,
    ServerRegion,
} from "alclient"
import type { MapName, ServerInfoData } from "alclient"
import { Strategist } from "../strategy_pattern/context.js"

export const SERVER_HOP_SERVERS: [ServerRegion, ServerIdentifier][] = [
    ["ASIA", "I"],
    ["US", "I"],
    ["US", "II"],
    ["US", "III"],
    ["EU", "I"],
    ["EU", "II"],
    ["US", "PVP"],
    ["EU", "PVP"],
]
const NUM_PVP = 2

export function getTargetServerFromCurrentServer(
    currentRegion: ServerRegion,
    currentIdentifier: ServerIdentifier,
    avoidPVP = false,
): [ServerRegion, ServerIdentifier] {
    for (let i = 0; i < SERVER_HOP_SERVERS.length; i++) {
        const server = SERVER_HOP_SERVERS[i]
        if (server[0] == currentRegion && server[1] == currentIdentifier) {
            // The next one is our target
            let next: number
            if (avoidPVP) {
                next = (i + 1) % (SERVER_HOP_SERVERS.length - NUM_PVP)
            } else {
                next = (i + 1) % SERVER_HOP_SERVERS.length
            }
            return SERVER_HOP_SERVERS[next]
        }
    }
}

/**
 * Chooses a server based on the date & time. Use this for characters that hop between servers to check easily killable monsters
 * @param offset If we're checking with many characters, offset so they won't interfere with each other logging in
 * @param avoidPVP Should we check, or avoid PvP servers?
 * @returns
 */
export function getTargetServerFromDate(offset = 0, avoidPVP = false): [ServerRegion, ServerIdentifier] {
    let next: number
    if (avoidPVP) {
        next = (Math.floor(Date.now() / 1000 / 60) + offset) % (SERVER_HOP_SERVERS.length - NUM_PVP)
    } else {
        next = (Math.floor(Date.now() / 1000 / 60) + offset) % SERVER_HOP_SERVERS.length
    }
    return SERVER_HOP_SERVERS[next]
}

/**
 * Looks for special monsters on the various servers, and returns the "best choice" for a server based on the
 * monsters that are alive on that server. Use this for characters that spend a long time on a server and only hop
 * if there's something juicy.
 *
 * @param defaultRegion The default server to hang out on if no special monsters are found
 * @param defaultIdentifier The default identifier to hang out on if no special monsters are found
 * @returns
 */
export async function getTargetServerFromMonsters(
    G: GData,
    defaultRegion: ServerRegion,
    defaultIdentifier: ServerIdentifier,
    coop: MonsterName[] = ["dragold", "grinch", "icegolem", "mrpumpkin", "mrgreen", "franky"],
    solo: MonsterName[] = [
        // Very Rare Monsters
        "goldenbat",
        "cutebee",
        // Event Monsters
        "pinkgoo",
        "wabbit",
        "tiger",
        // Rare Monsters
        "snowman",
        "greenjr",
        "jr",
        "skeletor",
        "mvampire",
        "fvampire",
        "stompy",
    ],
): Promise<[ServerRegion, ServerIdentifier, MonsterName]> {
    // Look for entities in the database
    if (coop.length || solo.length) {
        const coopEntities: IEntity[] = await AL.EntityModel.aggregate([
            {
                $match: {
                    $or: [
                        {
                            // Grinch hops around a lot, stay on the server where he's the lowest HP until he's dead
                            type: { $in: ["grinch"] },
                        },
                        {
                            // We only want to attack most coop monsters if others are attacking too, since they're high HP
                            target: { $ne: undefined },
                            type: { $in: coop },
                        },
                        {
                            // These monsters don't need us to target them specifically, since they're co-op.
                            $or: [{ target: undefined }, { type: { $in: ["pinkgoo", "snowman", "tiger", "wabbit"] } }],
                            type: { $in: solo },
                        },
                    ],
                    serverIdentifier: { $nin: ["PVP"] },
                    lastSeen: { $gt: Date.now() - 120_000 },
                },
            },
            { $addFields: { __order: { $indexOfArray: [[...coop, ...solo], "$type"] } } },
            // eslint-disable-next-line sort-keys
            { $sort: { __order: 1, level: -1, hp: 1 } },
            { $project: { _id: 0, serverIdentifier: 1, serverRegion: 1, type: 1 } },
            { $limit: 1 },
        ]).exec()
        for (const entity of coopEntities) return [entity.serverRegion, entity.serverIdentifier, entity.type]
    }

    // If there are none, use the default server
    return [defaultRegion, defaultIdentifier, undefined]
}

/**
 *
 * @param defaultRegion The default region to fall back to if the player can't be found
 * @param defaultIdentifier The default identifier to fall back to if the player can't be found
 * @param playerID The player ID to look for
 * @param lastSeen How recently the player has to have been seen (in ms) to be considered active
 * @returns The server/region the player is currently active on
 */
export async function getTargetServerFromPlayer(
    defaultRegion: ServerRegion,
    defaultIdentifier: ServerIdentifier,
    playerID: string,
    lastSeen = 120_000,
): Promise<[ServerRegion, ServerIdentifier]> {
    const player = await AL.PlayerModel.findOne({ lastSeen: { $gt: Date.now() - lastSeen }, name: playerID })
        .lean()
        .exec()
    if (player && player.serverRegion && player.serverIdentifier) return [player.serverRegion, player.serverIdentifier]
    return [defaultRegion, defaultIdentifier]
}

export async function getServerHopMonsterPriority(avoidPVP = false, contexts?: Strategist<PingCompensatedCharacter>[]) {
    if (!AL.Database.connection) return []

    const monsterPriority: MonsterName[] = ["franky", "crabxx", "icegolem", "goldenbat", "cutebee"]
    const serverPriority = ["EUI", "EUII", "USI", "USII", "USIII", "ASIAI", "EUPVP", "USPVP"]

    const partyAllow = new Set<string>()
    for (const context of contexts ?? []) {
        if (!context.isReady()) continue
        partyAllow.add(context.bot.id)
        for (const member of context.bot.partyData?.list ?? []) {
            partyAllow.add(member)
        }
    }

    const entitiesFilters: any = {
        lastSeen: { $gt: Date.now() - 30000 },
        type: { $in: monsterPriority },
        $or: [
            { type: { $nin: ["goldenbat", "cutebee"] } },
            { target: undefined },
            { target: null },
            { target: { $in: [...partyAllow] } },
        ],
    }
    if (avoidPVP) entitiesFilters["serverIdentifier"] = { $ne: "PVP" }

    const entitiesP = await AL.EntityModel.find(entitiesFilters).lean().exec()

    const entities = await entitiesP
    entities.sort((a, b) => {
        // Monster Priority
        if (a.type !== b.type) return monsterPriority.indexOf(a.type) - monsterPriority.indexOf(b.type)

        // PVP Priority
        if (a.serverIdentifier !== "PVP" && b.serverIdentifier == "PVP") return -1
        if (b.serverIdentifier !== "PVP" && a.serverIdentifier == "PVP") return 1

        // Lower HP first
        if (a.hp !== b.hp) return a.hp - b.hp

        // Server Priority
        if (a.serverRegion !== b.serverRegion || a.serverIdentifier !== b.serverIdentifier) {
            const aKey = `${a.serverRegion}${a.serverIdentifier}`
            const bKey = `${b.serverRegion}${b.serverIdentifier}`
            return serverPriority.indexOf(aKey) - serverPriority.indexOf(bKey)
        }
    })

    const toReturn = []
    for (const entity of entities) {
        if (entity.in && entity.in !== entity.map) continue // Don't include instanced monsters

        toReturn.push({
            hp: entity.hp,
            id: entity.name,
            lastSeen: new Date(entity.lastSeen).toISOString(),
            level: entity.level,
            map: entity.map,
            serverIdentifier: entity.serverIdentifier,
            serverRegion: entity.serverRegion,
            target: entity.target,
            type: entity.type,
            x: entity.x,
            y: entity.y,
        })
    }

    return toReturn
}

export async function getLunarNewYearMonsterPriority(avoidPVP = false) {
    if (!AL.Database.connection) return []

    const monsterPriority: MonsterName[] = ["dragold"]
    const serverPriority = ["EUI", "EUII", "USI", "USII", "USIII", "ASIAI", "EUPVP", "USPVP"]

    const entitiesFilters = {
        $and: [
            {
                $or: [{ "s.fullguardx": undefined }, { "s.fullguardx.ms": { $lt: 30000 } }],
            },
            {
                $or: [{ "s.fullguard": undefined }, { "s.fullguard.ms": { $lt: 30000 } }],
            },
        ],
        lastSeen: { $gt: Date.now() - 30000 },
        type: { $in: monsterPriority },
    }
    if (avoidPVP) entitiesFilters["serverIdentifier"] = { $ne: "PVP" }

    const entitiesP = await AL.EntityModel.find(entitiesFilters).lean().exec()

    const entities = await entitiesP
    entities.sort((a, b) => {
        // Monster Priority
        if (a.type !== b.type) return monsterPriority.indexOf(a.type) - monsterPriority.indexOf(b.type)

        // Lower HP first
        if (a.hp !== b.hp) return a.hp - b.hp

        // PVP Priority
        if (a.serverIdentifier !== "PVP" && b.serverIdentifier == "PVP") return -1
        if (b.serverIdentifier !== "PVP" && a.serverIdentifier == "PVP") return 1

        // Server Priority
        if (a.serverRegion !== b.serverRegion || a.serverIdentifier !== b.serverIdentifier) {
            const aKey = `${a.serverRegion}${a.serverIdentifier}`
            const bKey = `${b.serverRegion}${b.serverIdentifier}`
            return serverPriority.indexOf(aKey) - serverPriority.indexOf(bKey)
        }
    })

    const toReturn = []
    for (const entity of entities) {
        if (entity.in && entity.in !== entity.map) continue // Don't include instanced monsters
        toReturn.push({
            hp: entity.hp,
            id: entity.name,
            lastSeen: new Date(entity.lastSeen).toISOString(),
            level: entity.level,
            map: entity.map,
            serverIdentifier: entity.serverIdentifier,
            serverRegion: entity.serverRegion,
            target: entity.target,
            type: entity.type,
            x: entity.x,
            y: entity.y,
        })
    }

    return toReturn
}

export async function getValentinesMonsterPriority(avoidPVP = false) {
    if (!AL.Database.connection) return []

    const monsterPriority: MonsterName[] = ["pinkgoo"]
    const serverPriority = ["EUI", "EUII", "USI", "USII", "USIII", "ASIAI", "EUPVP", "USPVP"]

    const entitiesFilters = {
        $and: [
            {
                $or: [{ "s.fullguardx": undefined }, { "s.fullguardx.ms": { $lt: 30000 } }],
            },
            {
                $or: [{ "s.fullguard": undefined }, { "s.fullguard.ms": { $lt: 30000 } }],
            },
        ],
        lastSeen: { $gt: Date.now() - 30000 },
        type: { $in: monsterPriority },
    }
    if (avoidPVP) entitiesFilters["serverIdentifier"] = { $ne: "PVP" }

    const entitiesP = await AL.EntityModel.find(entitiesFilters).lean().exec()

    const entities = await entitiesP
    entities.sort((a, b) => {
        // Monster Priority
        if (a.type !== b.type) return monsterPriority.indexOf(a.type) - monsterPriority.indexOf(b.type)

        // Lower HP first
        if (a.hp !== b.hp) return a.hp - b.hp

        // PVP Priority
        if (a.serverIdentifier !== "PVP" && b.serverIdentifier == "PVP") return -1
        if (b.serverIdentifier !== "PVP" && a.serverIdentifier == "PVP") return 1

        // Server Priority
        if (a.serverRegion !== b.serverRegion || a.serverIdentifier !== b.serverIdentifier) {
            const aKey = `${a.serverRegion}${a.serverIdentifier}`
            const bKey = `${b.serverRegion}${b.serverIdentifier}`
            return serverPriority.indexOf(aKey) - serverPriority.indexOf(bKey)
        }
    })

    const toReturn = []
    for (const entity of entities) {
        if (entity.in && entity.in !== entity.map) continue // Don't include instanced monsters
        toReturn.push({
            hp: entity.hp,
            id: entity.name,
            lastSeen: new Date(entity.lastSeen).toISOString(),
            level: entity.level,
            map: entity.map,
            serverIdentifier: entity.serverIdentifier,
            serverRegion: entity.serverRegion,
            target: entity.target,
            type: entity.type,
            x: entity.x,
            y: entity.y,
        })
    }

    return toReturn
}

export async function getEasterMonsterPriority(avoidPVP = false) {
    if (!AL.Database.connection) return []

    const monsterPriority: MonsterName[] = ["wabbit"]
    const serverPriority = ["EUI", "EUII", "USI", "USII", "USIII", "ASIAI", "EUPVP", "USPVP"]

    const entitiesFilters = {
        $and: [
            {
                $or: [{ "s.fullguardx": undefined }, { "s.fullguardx.ms": { $lt: 30000 } }],
            },
            {
                $or: [{ "s.fullguard": undefined }, { "s.fullguard.ms": { $lt: 30000 } }],
            },
        ],
        lastSeen: { $gt: Date.now() - 30000 },
        type: { $in: monsterPriority },
    }
    if (avoidPVP) entitiesFilters["serverIdentifier"] = { $ne: "PVP" }

    const entitiesP = await AL.EntityModel.find(entitiesFilters).lean().exec()

    const entities = await entitiesP
    entities.sort((a, b) => {
        // Monster Priority
        if (a.type !== b.type) return monsterPriority.indexOf(a.type) - monsterPriority.indexOf(b.type)

        // Lower HP first
        if (a.hp !== b.hp) return a.hp - b.hp

        // PVP Priority
        if (a.serverIdentifier !== "PVP" && b.serverIdentifier == "PVP") return -1
        if (b.serverIdentifier !== "PVP" && a.serverIdentifier == "PVP") return 1

        // Server Priority
        if (a.serverRegion !== b.serverRegion || a.serverIdentifier !== b.serverIdentifier) {
            const aKey = `${a.serverRegion}${a.serverIdentifier}`
            const bKey = `${b.serverRegion}${b.serverIdentifier}`
            return serverPriority.indexOf(aKey) - serverPriority.indexOf(bKey)
        }
    })

    const toReturn = []
    for (const entity of entities) {
        if (entity.in && entity.in !== entity.map) continue // Don't include instanced monsters
        toReturn.push({
            hp: entity.hp,
            id: entity.name,
            lastSeen: new Date(entity.lastSeen).toISOString(),
            level: entity.level,
            map: entity.map,
            serverIdentifier: entity.serverIdentifier,
            serverRegion: entity.serverRegion,
            target: entity.target,
            type: entity.type,
            x: entity.x,
            y: entity.y,
        })
    }

    return toReturn
}

export async function getHalloweenMonsterPriority(avoidPVP = false) {
    if (!AL.Database.connection) return []

    const monsterPriority: MonsterName[] = ["mrpumpkin", "mrgreen"]
    const serverPriority = [
        "USI",
        "USII",
        "USIII",
        "USIV",
        "USV",
        "EUI",
        "EUII",
        "EUIII",
        "EUIV",
        // "ASIAI",
        // "ASIAII",
        "EUPVP",
        "USPVP",
    ]

    const entitiesFilters = {
        lastSeen: { $gt: Date.now() - 60_000 },
        type: { $in: monsterPriority },
        hp: { $gte: 7_200_000 }, // 20% HP
        serverRegion: { $nin: ["ASIA"] },
    }
    if (avoidPVP) entitiesFilters["serverIdentifier"] = { $ne: "PVP" }

    const entitiesP = await AL.EntityModel.find(entitiesFilters).lean().exec()

    const entities = await entitiesP
    entities.sort((a, b) => {
        // Lower HP first
        if (a.hp !== b.hp) return a.hp - b.hp

        // PVP Priority
        if (a.serverIdentifier !== "PVP" && b.serverIdentifier == "PVP") return -1
        if (b.serverIdentifier !== "PVP" && a.serverIdentifier == "PVP") return 1

        // Monster Priority
        if (a.type !== b.type) return monsterPriority.indexOf(a.type) - monsterPriority.indexOf(b.type)

        // Server Priority
        if (a.serverRegion !== b.serverRegion || a.serverIdentifier !== b.serverIdentifier) {
            const aKey = `${a.serverRegion}${a.serverIdentifier}`
            const bKey = `${b.serverRegion}${b.serverIdentifier}`
            return serverPriority.indexOf(aKey) - serverPriority.indexOf(bKey)
        }
    })

    const toReturn = []
    for (const entity of entities) {
        if (entity.in && entity.in !== entity.map) continue // Don't include instanced monsters
        toReturn.push({
            hp: entity.hp,
            id: entity.name,
            lastSeen: new Date(entity.lastSeen).toISOString(),
            level: entity.level,
            map: entity.map,
            serverIdentifier: entity.serverIdentifier,
            serverRegion: entity.serverRegion,
            target: entity.target,
            type: entity.type,
            x: entity.x,
            y: entity.y,
        })
    }

    return toReturn
}

const HOLIDAY_SEASON_MONSTER_PRIORITY: MonsterName[] = ["rudolph", "snowman", "grinch"]
const HOLIDAY_SEASON_SERVER_INFO_MONSTERS: MonsterName[] = ["grinch", "rudolph"]
const HOLIDAY_SEASON_SERVER_PRIORITY = ["EUI", "EUII", "USI", "USII", "USIII", "ASIAI", "EUPVP", "USPVP"]

export type HolidaySeasonEntity = {
    hp?: number
    in?: string
    lastSeen?: number
    level?: number
    map?: MapName
    name?: string
    serverIdentifier: ServerIdentifier
    serverRegion: ServerRegion
    target?: string
    type: MonsterName
    x?: number
    y?: number
}

export type HolidaySeasonServer = {
    S?: ServerInfoData
    serverIdentifier: ServerIdentifier
    serverRegion: ServerRegion
}

export type HolidaySeasonMonster = {
    hp?: number
    id?: string
    lastSeen?: string
    level?: number
    map?: MapName
    serverIdentifier: ServerIdentifier
    serverRegion: ServerRegion
    target?: string
    type: MonsterName
    x?: number
    y?: number
}

export function buildHolidaySeasonMonsterPriority(
    entities: HolidaySeasonEntity[],
    servers: HolidaySeasonServer[] = [],
): HolidaySeasonMonster[] {
    const toReturn: HolidaySeasonMonster[] = []
    for (const entity of entities) {
        if (entity.in && entity.in !== entity.map) continue // Don't include instanced monsters
        toReturn.push({
            hp: entity.hp,
            id: entity.name,
            lastSeen: entity.lastSeen !== undefined ? new Date(entity.lastSeen).toISOString() : undefined,
            level: entity.level,
            map: entity.map,
            serverIdentifier: entity.serverIdentifier,
            serverRegion: entity.serverRegion,
            target: entity.target,
            type: entity.type,
            x: entity.x,
            y: entity.y,
        })
    }
    for (const server of servers) {
        for (const type of HOLIDAY_SEASON_SERVER_INFO_MONSTERS) {
            const sInfo = server.S?.[type]
            if (
                sInfo &&
                "live" in sInfo &&
                sInfo.live === true &&
                !toReturn.some(
                    (e) =>
                        e.serverIdentifier === server.serverIdentifier &&
                        e.serverRegion === server.serverRegion &&
                        e.type === type,
                )
            ) {
                // It's live, but we don't have it in entities, add it
                toReturn.push({
                    hp: sInfo.hp,
                    serverIdentifier: server.serverIdentifier,
                    serverRegion: server.serverRegion,
                    type,
                })
            }
        }
    }

    toReturn.sort((a, b) => {
        // Monster Priority
        if (a.type !== b.type) {
            return (
                HOLIDAY_SEASON_MONSTER_PRIORITY.indexOf(a.type) -
                HOLIDAY_SEASON_MONSTER_PRIORITY.indexOf(b.type)
            )
        }

        // HP Priority (Rudolph finishes at full HP, so higher HP is closer to completion)
        if (a.hp !== b.hp) {
            if (a.hp === undefined) return 1
            if (b.hp === undefined) return -1
            if (a.type === "rudolph") return b.hp - a.hp
            return a.hp - b.hp
        }

        // PVP Priority
        if (a.serverIdentifier !== "PVP" && b.serverIdentifier == "PVP") return -1
        if (b.serverIdentifier !== "PVP" && a.serverIdentifier == "PVP") return 1

        // Server Priority
        if (a.serverRegion !== b.serverRegion || a.serverIdentifier !== b.serverIdentifier) {
            const aKey = `${a.serverRegion}${a.serverIdentifier}`
            const bKey = `${b.serverRegion}${b.serverIdentifier}`
            return HOLIDAY_SEASON_SERVER_PRIORITY.indexOf(aKey) - HOLIDAY_SEASON_SERVER_PRIORITY.indexOf(bKey)
        }

        return 0
    })

    return toReturn
}

export async function getHolidaySeasonMonsterPriority(avoidPVP = false): Promise<HolidaySeasonMonster[]> {
    if (!AL.Database.connection) return []

    const entityFilters = {
        $and: [
            {
                $or: [{ "s.fullguardx": undefined }, { "s.fullguardx.ms": { $lt: 30000 } }],
            },
            {
                $or: [{ "s.fullguard": undefined }, { "s.fullguard.ms": { $lt: 30000 } }],
            },
        ],
        lastSeen: { $gt: Date.now() - 30000 },
        type: { $in: HOLIDAY_SEASON_MONSTER_PRIORITY },
    }
    const serverFilters = {}
    if (avoidPVP) {
        entityFilters["serverIdentifier"] = { $ne: "PVP" }
        serverFilters["serverIdentifier"] = { $ne: "PVP" }
    }

    const entities = await AL.EntityModel.find(entityFilters).lean().exec()
    const servers = await AL.ServerModel.find(serverFilters).lean().exec()

    return buildHolidaySeasonMonsterPriority(entities, servers)
}
