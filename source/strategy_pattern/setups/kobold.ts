import type { PingCompensatedCharacter } from "alclient"
import { ucliffsKoboldsEast } from "../../base/locations.js"
import type { Strategist } from "../context.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { RangerAttackStrategy } from "../strategies/attack_ranger.js"
import { WarriorAttackStrategy } from "../strategies/attack_warrior.js"
import { ImprovedMoveStrategy } from "../strategies/move.js"
import type { CharacterConfig, Setup } from "./base.js"
import { JACKO, ZAPPER_CRING, ZAPPER_STRRING } from "./equipment.js"

export function constructKoboldSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const moveStrategy = new ImprovedMoveStrategy("kobold", { idlePosition: ucliffsKoboldsEast })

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
            type: "kobold",
        }),
        move: moveStrategy,
    }

    const warriorConfig: CharacterConfig = {
        ctype: "warrior",
        attack: new WarriorAttackStrategy({
            contexts: contexts,
            disableAgitate: true,
            enableEquipForCleave: true,
            enableEquipForStomp: true,
            enableTauntToTank: true,
            generateEnsureEquipped: {
                attributes: ["armor", "str", "attack", "apiercing"],
                avoidAttributes: ["blast", "explosion"],
                prefer: { ...ZAPPER_STRRING },
            },
            maximumTargets: 2,
            type: "kobold",
        }),
        move: moveStrategy,
    }

    return {
        configs: [
            {
                id: "kobold_mage,priest,warrior",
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
                            type: "kobold",
                        }),
                        move: moveStrategy,
                    },
                    priestConfig,
                    warriorConfig,
                ],
            },
            {
                id: "kobold_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
            {
                id: "kobold_priest,ranger",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            enableAbsorbToTank: true,
                            generateEnsureEquipped: {
                                attributes: ["armor", "int", "attack", "rpiercing"],
                                prefer: { ...ZAPPER_CRING },
                            },
                            maximumTargets: 1,
                            type: "kobold",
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
                            type: "kobold",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
        ],
    }
}
