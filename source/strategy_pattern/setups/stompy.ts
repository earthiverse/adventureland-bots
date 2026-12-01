import { MonsterName, PingCompensatedCharacter } from "alclient"
import { Strategist } from "../context.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { WarriorAttackWithAttributesStrategy } from "../strategies/attack_warrior.js"
import { SpecialMonsterMoveStrategy } from "../strategies/move.js"
import { Setup } from "./base"
import {
    MAGE_SPLASH,
    MP_RECOVERY,
    PRIEST_ARMOR,
    RETURN_HIGHEST,
    WARRIOR_SPLASH_WEAPONS,
    ZAPPER_CRING,
    ZAPPER_STRRING,
} from "./equipment.js"

export function constructStompySetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const typeList: MonsterName[] = ["stompy", "wolf", "mechagnome"]
    const moveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["stompy"] })
    const warriorMoveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["stompy", "wolf"] })
    return {
        configs: [
            {
                id: "stompy_mage,priest,warrior",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: {
                                prefer: {
                                    ...MAGE_SPLASH,
                                    ...MP_RECOVERY,
                                    orb: { name: "orboftemporal", filters: RETURN_HIGHEST },
                                },
                            },
                            typeList,
                        }),
                        move: moveStrategy,
                    },
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: {
                                prefer: {
                                    ...PRIEST_ARMOR,
                                    ...ZAPPER_CRING,
                                    orb: { name: "orboftemporal", filters: RETURN_HIGHEST },
                                },
                            },
                            enableGreedyAggro: ["mechagnome", "wolf"],
                            typeList,
                        }),
                        move: moveStrategy,
                    },
                    {
                        ctype: "warrior",
                        attack: new WarriorAttackWithAttributesStrategy({
                            contexts: contexts,
                            enableEquipForCleave: true,
                            enableGreedyAggro: true,
                            generateEnsureEquipped: {
                                prefer: {
                                    ...WARRIOR_SPLASH_WEAPONS,
                                    ...ZAPPER_STRRING,
                                    amulet: { name: "stramulet", filters: RETURN_HIGHEST },
                                    chest: { name: "tshirt9", filters: RETURN_HIGHEST },
                                    ring2: { name: "strring", filters: RETURN_HIGHEST },
                                    earring2: { name: "cearring", filters: RETURN_HIGHEST },
                                    orb: { name: "orboftemporal", filters: RETURN_HIGHEST },
                                },
                            },
                            typeList,
                            switchConfig: [
                                {
                                    generate: {
                                        attributes: ["luck"],
                                        prefer: {
                                            mainhand: { name: "vhammer", filters: RETURN_HIGHEST },
                                            offhand: { name: "mshield", filters: RETURN_HIGHEST },
                                        },
                                    },
                                    hpLessThan: 200_000,
                                    type: "stompy",
                                },
                            ],
                        }),
                        move: warriorMoveStrategy,
                    },
                ],
            },
        ],
    }
}
