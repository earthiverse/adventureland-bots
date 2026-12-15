import type { MonsterName, PingCompensatedCharacter } from "alclient"
import type { Strategist } from "../context.js"
import type { SwitchEquipmentOptions } from "../strategies/attack.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { RangerAttackStrategy } from "../strategies/attack_ranger.js"
import { WarriorAttackStrategy } from "../strategies/attack_warrior.js"
import { SpecialMonsterMoveStrategy } from "../strategies/move.js"
import type { CharacterConfig, Setup } from "./base.js"
import { JACKO, RETURN_HIGHEST, ZAPPER_CRING, ZAPPER_STRRING } from "./equipment.js"

const WARRIOR_LUCK_SWITCH: SwitchEquipmentOptions[] = [
    {
        generate: {
            attributes: ["luck"],
            avoidAttributes: ["blast", "explosion"],
            prefer: {
                offhand: { name: "mshield", filters: RETURN_HIGHEST },
            },
        },
        hpLessThan: 200_000,
        type: "goldenbot",
    },
]

const PRIEST_LUCK_SWITCH: SwitchEquipmentOptions[] = [
    {
        generate: {
            attributes: ["luck"],
            avoidAttributes: ["blast", "explosion"],
        },
        hpLessThan: 200_000,
        type: "goldenbot",
    },
]

export function constructGoldenBotSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const typeList: MonsterName[] = ["goldenbot", "sparkbot", "targetron"]
    const moveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["goldenbot"] })

    const priestConfig: CharacterConfig = {
        ctype: "priest",
        attack: new PriestAttackStrategy({
            contexts: contexts,
            disableEnergize: true,
            generateEnsureEquipped: {
                attributes: ["armor", "int", "attack"],
                prefer: { ...ZAPPER_CRING },
            },
            targetingPartyMember: true,
            typeList,
        }),
        move: moveStrategy,
    }

    const warriorConfig: CharacterConfig = {
        ctype: "warrior",
        attack: new WarriorAttackStrategy({
            contexts: contexts,
            disableAgitate: true,
            disableCleave: true,
            enableEquipForStomp: true,
            enableGreedyAggro: ["goldenbot"],
            enableTauntToTank: ["goldenbot"],
            generateEnsureEquipped: {
                attributes: ["armor", "str", "attack"],
                avoidAttributes: ["blast", "explosion"],
                prefer: { ...ZAPPER_STRRING },
            },
            switchConfig: WARRIOR_LUCK_SWITCH,
            typeList,
        }),
        move: moveStrategy,
    }

    return {
        configs: [
            {
                id: "goldenbot_mage,priest,warrior",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: {
                                attributes: ["armor", "int", "attack"],
                                avoidAttributes: ["blast", "explosion"],
                                prefer: { ...ZAPPER_CRING, ...JACKO },
                            },
                            targetingPartyMember: true,
                            typeList,
                        }),
                        move: moveStrategy,
                    },
                    priestConfig,
                    warriorConfig,
                ],
            },
            {
                id: "goldenbot_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
            {
                id: "goldenbot_priest,ranger",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            enableAbsorbToTank: true,
                            enableGreedyAggro: ["goldenbot"],
                            generateEnsureEquipped: {
                                attributes: ["armor", "int", "attack"],
                                prefer: { ...ZAPPER_CRING },
                            },
                            switchConfig: PRIEST_LUCK_SWITCH,
                            typeList,
                        }),
                        move: moveStrategy,
                    },
                    {
                        ctype: "ranger",
                        attack: new RangerAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["armor", "dex", "attack"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            targetingPartyMember: true,
                            typeList,
                        }),
                        move: moveStrategy,
                    },
                ],
            },
        ],
    }
}
