import type { MonsterName, PingCompensatedCharacter } from "alclient"
import type { Strategist } from "../context.js"
import type { SwitchEquipmentOptions } from "../strategies/attack.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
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
        type: "manyeye",
    },
]

export function constructManyEyeSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const typeList: MonsterName[] = ["manyeye", "oneeye"]
    const moveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["manyeye"] })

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
            enableGreedyAggro: ["manyeye"],
            enableTauntToTank: true,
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
                id: "manyeye_mage,priest,warrior",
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
                id: "manyeye_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
        ],
    }
}
