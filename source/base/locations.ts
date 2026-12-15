import { Character, IPosition, MapName, Pathfinder } from "alclient"

type IPositionWithMap = { map: MapName } & IPosition

// Main
export const mainArmadillos: IPositionWithMap = { map: "main", x: 526, y: 1846 }
export const mainBeesNearTunnel: IPositionWithMap = { map: "main", x: 152, y: 1487 }
export const mainBeesNearGoos: IPositionWithMap = { map: "main", x: 546, y: 1059 }
export const mainBeesNearRats: IPositionWithMap = { map: "main", x: 625, y: 725 }
export const mainBigBirds: IPositionWithMap = { map: "main", x: 1343, y: 248 }
export const mainCrabs: IPositionWithMap = { map: "main", x: -1202.5, y: -66 }
export const mainCrabXs: IPositionWithMap = { map: "main", x: -984, y: 1762 }
export const mainCrocs: IPositionWithMap = { map: "main", x: 801, y: 1710 }
export const mainFishingSpot: IPositionWithMap = { map: "main", x: -1125, y: -285 }
export const mainFrogs: IPositionWithMap = { map: "main", x: -1124.5, y: 1118 }
export const mainGoos: IPositionWithMap = { map: "main", x: -64, y: 787 }
export const mainPoisios: IPositionWithMap = { map: "main", x: -121, y: 1360 }
export const mainScorpions: IPositionWithMap = { map: "main", x: 1577.5, y: -168 }
export const mainSnakes: IPositionWithMap = { map: "main", x: -82, y: 1901 }
export const mainSpiders: IPositionWithMap = { map: "main", x: 948, y: -144 }
export const mainSquigs: IPositionWithMap = { map: "main", x: -1175.5, y: 422 }
export const mainSquigtoads = mainSquigs
export const mainTortoises = mainFrogs

// Bank
export const bankingPosition: IPositionWithMap = { map: "bank", x: 0, y: -200 }

// (Bat) Cave
export const caveCryptEntrance: IPositionWithMap = { map: "cave", x: -193.41, y: -1295.83 }
export const caveBatsNearDoor: IPositionWithMap = { map: "cave", x: -194, y: -461 }
export const caveBatsNearCrypt: IPositionWithMap = { map: "cave", x: 323.5, y: -1107 }
export const caveBatsSouthEast: IPositionWithMap = { map: "cave", x: 1243, y: -27 }
export const caveBatsNorthEast: IPositionWithMap = { map: "cave", x: 1201.5, y: -782 }

// Crypt
export const cryptWaitingSpot: IPositionWithMap = { map: "crypt", x: 100, y: 50 }
export const cryptEnd: IPositionWithMap = { map: "crypt", x: 2689.64, y: 505.06 }

// Desertland
export const desertlandPorcupines: IPositionWithMap = { map: "desertland", x: -829, y: 135 }
export const desertlandScorpions: IPositionWithMap = { map: "desertland", x: 390.675, y: -1422.46 }

// Halloween
export const halloweenGreenJr: IPositionWithMap = { map: "halloween", x: -569, y: -511.5 }
export const halloweenSafeSnakes: IPositionWithMap = { map: "halloween", x: 346.5, y: -747 }
export const halloweenMiniMushes: IPositionWithMap = { map: "halloween", x: 16, y: 630.5 }
export const halloweenXScorpions: IPositionWithMap = { map: "halloween", x: -485.5, y: 685.5 }

// Level1
export const level1PratsNearDoor: IPositionWithMap = { map: "level1", x: -11, y: 114.5 }
export const level1PratsNearLedge: IPositionWithMap = { map: "level1", x: -154, y: 695.5 }

// Level2E
export const pinkGoblinIdlePosition: IPositionWithMap = { map: "level2e", x: 476, y: 116 }

// Level2W
export const frankyIdlePosition: IPositionWithMap = { map: "level2w", x: 0, y: 0 }

// Mystical Forest (mforest)
export const mforestOdinos: IPositionWithMap = { map: "mforest", x: 17, y: 695 }

// Tunnel
export const miningSpot: IPositionWithMap = { map: "tunnel", x: -275, y: -15 }

// Underground Cliffs (ucliffs)
export const ucliffsKoboldsEast: IPositionWithMap = { map: "ucliffs", x: 750.5, y: -716.5 }
export const ucliffsKoboldsWest: IPositionWithMap = { map: "ucliffs", x: -322, y: -1012 }

// Winterland
export const winterlandArcticBees: IPositionWithMap = { map: "winterland", x: 1082, y: -873 }
export const winterlandBoars: IPositionWithMap = { map: "winterland", x: 19.5, y: -1109 }
export const winterlandRudolph: IPositionWithMap = { map: "winterland", x: 1175, y: -1562 }
export const winterlandXmageEntrance: IPositionWithMap = { map: "winterland", x: 1060, y: -2000 }

// Winter Cave
export const winterCaveBBPomPomsNearDoor: IPositionWithMap = { map: "winter_cave", x: 51, y: -164 }
export const winterCaveBBPomPomsAbove: IPositionWithMap = { map: "winter_cave", x: -82.5, y: -949 }

// Winter Cove
export const winterCoveRimeDjinns: IPositionWithMap = { map: "winter_cove", x: 16, y: -1684 }

export function getClosestBotToPosition(position: IPositionWithMap, bots: Character[]): Character {
    let closest: Character
    let closestScore = Number.MAX_VALUE
    for (const bot of bots) {
        const path = Pathfinder.getPath(bot, position)
        const score = Pathfinder.computePathCost(path)
        if (score < closestScore) {
            closest = bot
            closestScore = score
        }
    }
    return closest
}

export function offsetPosition(position: IPosition, x: number, y: number): IPosition {
    return { in: position.in, map: position.map, x: position.x + x, y: position.y + y }
}

export function offsetPositionParty(position: IPosition, bot: Character, offsetAmount = 20): IPosition {
    let offsetIndex: number
    if (bot.party && bot.partyData?.list) {
        // Use the party list for the offset
        offsetIndex = bot.partyData.list.indexOf(bot.id)
    } else {
        // Use player names for the offset
        offsetIndex = [...bot.players.keys(), bot.id].sort().indexOf(bot.id)
    }

    if (offsetIndex === 0) return position // We're the leader, we stand in the middle
    offsetIndex -= 1

    // Spiral from the position to get the offset.
    // Based on https://stackoverflow.com/a/19287714
    let i = 0
    const pos: IPosition = { in: position.in, map: position.map, x: position.x, y: position.y }
    while (i <= offsetIndex) {
        const r = Math.floor((Math.sqrt(i + 1) - 1) / 2) + 1
        const p = (8 * r * (r - 1)) / 2
        const en = r * 2
        const a = (1 + i - p) % (r * 8)

        pos.x = position.x
        pos.y = position.y

        switch (Math.floor(a / (r * 2))) {
            case 0:
                {
                    pos.x += offsetAmount * (a - r)
                    pos.y += offsetAmount * -r
                }
                break
            case 1:
                {
                    pos.x += offsetAmount * r
                    pos.y += offsetAmount * ((a % en) - r)
                }
                break
            case 2:
                {
                    pos.x += offsetAmount * (r - (a % en))
                    pos.y += offsetAmount * r
                }
                break
            case 3:
                {
                    pos.x += offsetAmount * -r
                    pos.y += offsetAmount * (r - (a % en))
                }
                break
        }
        if (!Pathfinder.canStand(pos)) offsetIndex++ // This position is not standable, we need another position
        i++
    }

    return pos
}
