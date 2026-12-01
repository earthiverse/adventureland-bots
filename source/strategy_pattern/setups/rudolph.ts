import type { Entity, PingCompensatedCharacter, Priest, Warrior } from "alclient"
import { winterlandRudolph } from "../../base/locations.js"
import type { Strategist } from "../context.js"
import { suppress_errors } from "../logging.js"
import type { SwitchEquipmentOptions } from "../strategies/attack.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PaladinAttackStrategy } from "../strategies/attack_paladin.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { RangerAttackStrategy } from "../strategies/attack_ranger.js"
import { RogueAttackStrategy } from "../strategies/attack_rogue.js"
import { WarriorAttackStrategy } from "../strategies/attack_warrior.js"
import { SpecialMonsterMoveStrategy } from "../strategies/move.js"
import type { CharacterConfig, Setup } from "./base.js"
import { RETURN_HIGHEST } from "./equipment.js"

const RUDOLPH_LUCK_SWITCH: SwitchEquipmentOptions[] = [
    {
        checkServerInfo: true,
        generate: { attributes: ["luck"] },
        hpGreaterThan: 3_500_000,
        type: "rudolph",
    },
]

class PriestRudolphAttackStrategy extends PriestAttackStrategy {
    protected basicAttack(bot: Priest, priority: (a: Entity, b: Entity) => boolean): Promise<unknown> {
        if (bot.heal >= bot.attack && bot.canUse("heal")) {
            const rudolph = bot.getEntity({ type: "rudolph", withinRange: "heal" })
            if (rudolph) {
                // Priest heal uses 100% pre-output attack vs 40-65% for basicAttack
                this.getEnergizeFromOther(bot).catch(suppress_errors)
                return bot.healSkill(rudolph.id)
            }
        }
        return super.basicAttack(bot, priority)
    }
}

class WarriorRudolphAttackStrategy extends WarriorAttackStrategy {
    public onApply(bot: Warrior): void {
        this.options.generateEnsureEquipped = this.options.generateEnsureEquipped ?? {}
        this.options.generateEnsureEquipped.prefer = this.options.generateEnsureEquipped.prefer ?? {}
        if (bot.isPVP()) {
            // Avoid splash damage on PVP servers
            this.options.disableCleave = true
            delete this.options.enableEquipForCleave
            this.options.generateEnsureEquipped.prefer.mainhand = { name: "bataxe", filters: RETURN_HIGHEST }
            delete this.options.generateEnsureEquipped.prefer.offhand
        } else {
            delete this.options.disableCleave
            this.options.enableEquipForCleave = true
            delete this.options.generateEnsureEquipped.prefer.mainhand
            delete this.options.generateEnsureEquipped.prefer.offhand
        }
        super.onApply(bot)
    }
}

export function constructRudolphSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const moveStrategy = new SpecialMonsterMoveStrategy({
        contexts: contexts,
        idlePosition: winterlandRudolph,
        typeList: ["rudolph"],
    })

    const mageConfig: CharacterConfig = {
        ctype: "mage",
        attack: new MageAttackStrategy({
            contexts: contexts,
            disableEnergize: true,
            disableZapper: true,
            generateEnsureEquipped: {
                attributes: ["int", "attack", "rpiercing"],
            },
            switchConfig: RUDOLPH_LUCK_SWITCH,
            type: "rudolph",
        }),
        move: moveStrategy,
    }
    const priestConfig: CharacterConfig = {
        ctype: "priest",
        attack: new PriestRudolphAttackStrategy({
            contexts: contexts,
            disableAbsorb: true,
            disableCurse: true,
            disableEnergize: true,
            enableHealStrangers: true,
            generateEnsureEquipped: {
                attributes: ["int", "attack", "rpiercing"],
            },
            switchConfig: RUDOLPH_LUCK_SWITCH,
            type: "rudolph",
        }),
        move: moveStrategy,
    }
    const warriorConfig: CharacterConfig = {
        ctype: "warrior",
        attack: new WarriorRudolphAttackStrategy({
            contexts: contexts,
            disableAgitate: true,
            disableStomp: true,
            enableEquipForCleave: true,
            generateEnsureEquipped: {
                attributes: ["str", "attack", "apiercing"],
            },
            switchConfig: RUDOLPH_LUCK_SWITCH,
            type: "rudolph",
        }),
        move: moveStrategy,
    }

    return {
        configs: [
            {
                id: "rudolph_mage,priest,warrior",
                characters: [mageConfig, priestConfig, warriorConfig],
            },
            {
                id: "rudolph_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
            {
                id: "rudolph_mage,priest",
                characters: [mageConfig, priestConfig],
            },
            {
                id: "rudolph_mage,warrior",
                characters: [mageConfig, warriorConfig],
            },
            {
                id: "rudolph_mage",
                characters: [mageConfig],
            },
            {
                id: "rudolph_priest",
                characters: [priestConfig],
            },
            {
                id: "rudolph_warrior",
                characters: [warriorConfig],
            },
        ],
    }
}

export function constructRudolphHelperSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const moveStrategy = new SpecialMonsterMoveStrategy({
        contexts: contexts,
        idlePosition: winterlandRudolph,
        typeList: ["rudolph"],
    })

    return {
        configs: [
            {
                id: "rudolph_helper_mage",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageAttackStrategy({
                            contexts: contexts,
                            type: "rudolph",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rudolph_helper_paladin",
                characters: [
                    {
                        ctype: "paladin",
                        attack: new PaladinAttackStrategy({
                            contexts: contexts,
                            disablePurify: true,
                            type: "rudolph",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rudolph_helper_priest",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestRudolphAttackStrategy({
                            contexts: contexts,
                            disableAbsorb: true,
                            disableCurse: true,
                            enableHealStrangers: true,
                            type: "rudolph",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rudolph_helper_ranger",
                characters: [
                    {
                        ctype: "ranger",
                        attack: new RangerAttackStrategy({
                            contexts: contexts,
                            disableHuntersMark: true,
                            type: "rudolph",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rudolph_helper_rogue",
                characters: [
                    {
                        ctype: "rogue",
                        attack: new RogueAttackStrategy({
                            contexts: contexts,
                            type: "rudolph",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rudolph_helper_warrior",
                characters: [
                    {
                        ctype: "warrior",
                        attack: new WarriorAttackStrategy({
                            contexts: contexts,
                            disableAgitate: true,
                            disableCleave: true,
                            disableStomp: true,
                            type: "rudolph",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
        ],
    }
}
