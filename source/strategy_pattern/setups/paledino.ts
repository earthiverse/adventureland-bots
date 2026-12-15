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
        type: "paledino",
    },
]

const PRIEST_LUCK_SWITCH: SwitchEquipmentOptions[] = [
    {
        generate: {
            attributes: ["luck"],
            avoidAttributes: ["blast", "explosion"],
        },
        hpLessThan: 200_000,
        type: "paledino",
    },
]

export function constructPaleDinoSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const typeList: MonsterName[] = ["paledino", "odino"]
    const moveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["paledino"] })

    const priestConfig: CharacterConfig = {
        ctype: "priest",
        attack: new PriestAttackStrategy({
            contexts: contexts,
            disableEnergize: true,
            generateEnsureEquipped: {
                attributes: ["armor", "int", "attack", "rpiercing"],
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
            enableGreedyAggro: ["paledino"],
            enableTauntToTank: ["paledino"],
            generateEnsureEquipped: {
                attributes: ["armor", "str", "attack", "apiercing"],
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
                id: "paledino_mage,priest,warrior",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: {
                                attributes: ["armor", "int", "attack", "rpiercing"],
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
                id: "paledino_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
            {
                id: "paledino_priest,ranger",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            enableAbsorbToTank: true,
                            enableGreedyAggro: ["paledino"],
                            generateEnsureEquipped: {
                                attributes: ["armor", "int", "attack", "rpiercing"],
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
                                attributes: ["armor", "dex", "attack", "apiercing"],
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
