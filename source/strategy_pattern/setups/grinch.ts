import { MonsterName, PingCompensatedCharacter, Warrior } from "alclient"
import { Strategist } from "../context.js"
import type { SwitchEquipmentOptions } from "../strategies/attack.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PaladinAttackStrategy } from "../strategies/attack_paladin.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { RangerAttackStrategy } from "../strategies/attack_ranger.js"
import { RogueAttackStrategy } from "../strategies/attack_rogue.js"
import { WarriorAttackStrategy } from "../strategies/attack_warrior.js"
import { SpecialMonsterMoveStrategy } from "../strategies/move.js"
import { Setup } from "./base"
import { RETURN_HIGHEST } from "./equipment.js"

const typeList: MonsterName[] = ["grinch"]

const GRINCH_LUCK_SWITCH: SwitchEquipmentOptions[] = [
    {
        checkServerInfo: true,
        generate: { attributes: ["luck"] },
        hpLessThan: 2_000_000,
        type: "grinch",
    },
]

class WarriorGrinchAttackStrategy extends WarriorAttackStrategy {
    public onApply(bot: Warrior): void {
        this.options.generateEnsureEquipped = this.options.generateEnsureEquipped ?? {}
        this.options.generateEnsureEquipped.prefer = this.options.generateEnsureEquipped.prefer ?? {}
        if (bot.isPVP()) {
            // No Splash Damage
            this.options.disableCleave = true
            this.options.generateEnsureEquipped.prefer.mainhand = { name: "swordofthedead", filters: RETURN_HIGHEST }
            this.options.generateEnsureEquipped.prefer.offhand = { name: "fireblade", filters: RETURN_HIGHEST }
            delete this.options.enableEquipForCleave
        } else {
            // Splash Damage
            delete this.options.disableCleave
            this.options.generateEnsureEquipped.prefer.mainhand = { name: "vhammer", filters: RETURN_HIGHEST }
            this.options.generateEnsureEquipped.prefer.offhand = { name: "fireblade", filters: RETURN_HIGHEST }
            this.options.enableEquipForCleave = true
        }
        super.onApply(bot)
    }
}

export function constructGrinchSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const grinchMoveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, ignoreMaps: ["bank", "bank_b", "bank_u", "hut", "woffice"], typeList: typeList })

    return {
        configs: [
            {
                id: "grinch_mage,priest,warrior",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: {
                                attributes: ["int", "attack", "rpiercing"],
                                prefer: {
                                    mainhand: { name: "firestaff", filters: RETURN_HIGHEST },
                                    offhand: { name: "wbook1", filters: RETURN_HIGHEST },
                                },
                            },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList
                        }),
                        move: grinchMoveStrategy
                    },
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: { attributes: ["int", "attack", "rpiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                        }),
                        move: grinchMoveStrategy
                    },
                    {
                        ctype: "warrior",
                        attack: new WarriorGrinchAttackStrategy({
                            contexts: contexts,
                            disableStomp: true,
                            enableEquipForCleave: true,
                            enableGreedyAggro: true,
                            generateEnsureEquipped: { attributes: ["str", "attack", "apiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
            {
                id: "grinch_priest,warrior",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: { attributes: ["int", "attack", "rpiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                        }),
                        move: grinchMoveStrategy
                    },
                    {
                        ctype: "warrior",
                        attack: new WarriorGrinchAttackStrategy({
                            contexts: contexts,
                            disableStomp: true,
                            enableEquipForCleave: true,
                            enableGreedyAggro: true,
                            generateEnsureEquipped: { attributes: ["str", "attack", "apiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
        ]
    }
}

export function constructGrinchHelperSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const grinchMoveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, ignoreMaps: ["bank", "bank_b", "bank_u", "hut", "woffice"], typeList: typeList })

    return {
        configs: [
            {
                id: "grinch_mage",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["int", "attack", "rpiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                            hasTarget: true
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
            {
                id: "grinch_paladin",
                characters: [
                    {
                        ctype: "paladin",
                        attack: new PaladinAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["str", "attack", "apiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                            hasTarget: true
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
            {
                id: "grinch_priest",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            disableAbsorb: true,
                            generateEnsureEquipped: { attributes: ["int", "attack", "rpiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                            hasTarget: true
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
            {
                id: "grinch_ranger",
                characters: [
                    {
                        ctype: "ranger",
                        attack: new RangerAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["dex", "attack", "apiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                            hasTarget: true
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
            {
                id: "grinch_rogue",
                characters: [
                    {
                        ctype: "rogue",
                        attack: new RogueAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["dex", "attack", "apiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                            hasTarget: true
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            },
            {
                id: "grinch_warrior",
                characters: [
                    {
                        ctype: "warrior",
                        attack: new WarriorAttackStrategy({
                            contexts: contexts,
                            disableAgitate: true,
                            disableStomp: true,
                            enableEquipForCleave: true,
                            generateEnsureEquipped: { attributes: ["str", "attack", "apiercing"] },
                            switchConfig: GRINCH_LUCK_SWITCH,
                            typeList: typeList,
                            hasTarget: true
                        }),
                        move: grinchMoveStrategy
                    }
                ]
            }
        ]
    }
}
