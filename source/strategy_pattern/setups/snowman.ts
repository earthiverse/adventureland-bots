import { PingCompensatedCharacter, Priest, Warrior } from "alclient"
import { Strategist } from "../context.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PaladinAttackStrategy } from "../strategies/attack_paladin.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { RangerAttackStrategy } from "../strategies/attack_ranger.js"
import { RogueAttackStrategy } from "../strategies/attack_rogue.js"
import { WarriorAttackStrategy } from "../strategies/attack_warrior.js"
import { SpecialMonsterMoveStrategy } from "../strategies/move.js"
import { CharacterConfig, Setup } from "./base"
import { RETURN_HIGHEST } from "./equipment.js"

class PriestSnowmanAttackStrategy extends PriestAttackStrategy {
    public onApply(bot: Priest): void {
        this.options.generateEnsureEquipped = this.options.generateEnsureEquipped ?? {}
        this.options.generateEnsureEquipped.prefer = this.options.generateEnsureEquipped.prefer ?? {}
        this.options.generateEnsureEquipped.prefer.mainhand = { name: "pinkie", filters: RETURN_HIGHEST }
        this.options.generateEnsureEquipped.prefer.orb = { name: "jacko", filters: RETURN_HIGHEST }
        if (bot.isPVP()) {
            this.options.generateEnsureEquipped.prefer.ring1 = { name: "cring", filters: RETURN_HIGHEST }
            this.options.generateEnsureEquipped.prefer.ring2 = { name: "cring", filters: RETURN_HIGHEST }
        } else {
            // Additional monsters
            this.options.generateEnsureEquipped.prefer.ring1 = { name: "zapper", filters: RETURN_HIGHEST }
            this.options.generateEnsureEquipped.prefer.ring2 = { name: "cring", filters: RETURN_HIGHEST }
        }
        super.onApply(bot)
    }
}

class WarriorSnowmanAttackStrategy extends WarriorAttackStrategy {
    public onApply(bot: Warrior): void {
        this.options.generateEnsureEquipped = this.options.generateEnsureEquipped ?? {}
        this.options.generateEnsureEquipped.prefer = this.options.generateEnsureEquipped.prefer ?? {}
        this.options.generateEnsureEquipped.prefer.mainhand = {
            name: "rapier",
            filters: RETURN_HIGHEST,
        }
        delete this.options.generateEnsureEquipped.prefer.offhand
        if (bot.isPVP()) {
            // No Splash Damage
            this.options.disableCleave = true
            delete this.options.enableEquipForCleave
            this.options.generateEnsureEquipped.prefer.ring1 = {
                name: "strring",
                filters: RETURN_HIGHEST,
            }
        } else {
            // Additional monsters
            delete this.options.disableCleave
            this.options.enableEquipForCleave = true
            this.options.generateEnsureEquipped.prefer.ring1 = { name: "zapper", filters: RETURN_HIGHEST }
        }
        super.onApply(bot)
    }
}

export function constructSnowmanSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const snowmanMoveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["snowman"] })

    const mageConfig: CharacterConfig = {
        ctype: "mage",
        attack: new MageAttackStrategy({
            contexts: contexts,
            disableEnergize: true,
            generateEnsureEquipped: {
                attributes: ["frequency"],
                prefer: {
                    mainhand: { name: "pinkie", filters: RETURN_HIGHEST },
                    offhand: { name: "wbookhs", filters: RETURN_HIGHEST },
                },
            },
            typeList: ["snowman", "arcticbee"],
        }),
        move: snowmanMoveStrategy,
    }
    const priestConfig: CharacterConfig = {
        ctype: "priest",
        attack: new PriestSnowmanAttackStrategy({
            contexts: contexts,
            disableEnergize: true,
            generateEnsureEquipped: {
                attributes: ["frequency"],
            },
            typeList: ["snowman", "arcticbee"],
        }),
        move: snowmanMoveStrategy,
    }
    const warriorConfig: CharacterConfig = {
        ctype: "warrior",
        attack: new WarriorSnowmanAttackStrategy({
            contexts: contexts,
            enableEquipForCleave: true,
            generateEnsureEquipped: {
                attributes: ["frequency"],
            },
            typeList: ["snowman", "arcticbee"],
        }),
        move: snowmanMoveStrategy,
    }

    return {
        configs: [
            {
                id: "snowman_mage,priest,warrior",
                characters: [mageConfig, priestConfig, warriorConfig],
            },
            {
                id: "snowman_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
            {
                id: "snowman_mage",
                characters: [mageConfig],
            },
            {
                id: "snowman_priest",
                characters: [priestConfig],
            },
            {
                id: "snowman_warrior",
                characters: [warriorConfig],
            },
        ],
    }
}

export function constructSnowmanHelperSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const snowmanMoveStrategy = new SpecialMonsterMoveStrategy({ contexts: contexts, typeList: ["snowman"] })

    return {
        configs: [
            {
                id: "snowman_helper_mage",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["frequency"],
                                prefer: { mainhand: { name: "pinkie", filters: RETURN_HIGHEST } },
                            },
                            typeList: ["snowman", "arcticbee"],
                        }),
                        move: snowmanMoveStrategy,
                    },
                ],
            },
            {
                id: "snowman_helper_paladin",
                characters: [
                    {
                        ctype: "paladin",
                        attack: new PaladinAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["frequency"] },
                            typeList: ["snowman", "arcticbee"],
                        }),
                        move: snowmanMoveStrategy,
                    },
                ],
            },
            {
                id: "snowman_helper_priest",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["frequency"],
                                prefer: { mainhand: { name: "pinkie", filters: RETURN_HIGHEST } },
                            },
                            disableAbsorb: true,
                            typeList: ["snowman", "arcticbee"],
                        }),
                        move: snowmanMoveStrategy,
                    },
                ],
            },
            {
                id: "snowman_helper_ranger",
                characters: [
                    {
                        ctype: "ranger",
                        attack: new RangerAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["frequency"] },
                            typeList: ["snowman", "arcticbee"],
                        }),
                        move: snowmanMoveStrategy,
                    },
                ],
            },
            {
                id: "snowman_helper_rogue",
                characters: [
                    {
                        ctype: "rogue",
                        attack: new RogueAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: { attributes: ["frequency"] },
                            typeList: ["snowman", "arcticbee"],
                        }),
                        move: snowmanMoveStrategy,
                    },
                ],
            },
            {
                id: "snowman_helper_warrior",
                characters: [
                    {
                        ctype: "warrior",
                        attack: new WarriorAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["frequency"],
                                prefer: { mainhand: { name: "rapier", filters: RETURN_HIGHEST } },
                            },
                            disableAgitate: true,
                            typeList: ["snowman", "arcticbee"],
                        }),
                        move: snowmanMoveStrategy,
                    },
                ],
            },
        ],
    }
}
