import type { Entity, Mage, Paladin, PingCompensatedCharacter, Priest, Ranger, Rogue, Warrior } from "alclient"
import { winterCoveRimeDjinns } from "../../base/locations.js"
import type { Strategist } from "../context.js"
import { MageAttackStrategy } from "../strategies/attack_mage.js"
import { PaladinAttackStrategy } from "../strategies/attack_paladin.js"
import { PriestAttackStrategy } from "../strategies/attack_priest.js"
import { RangerAttackStrategy } from "../strategies/attack_ranger.js"
import { RogueAttackStrategy } from "../strategies/attack_rogue.js"
import { WarriorAttackStrategy } from "../strategies/attack_warrior.js"
import { ImprovedMoveStrategy } from "../strategies/move.js"
import type { CharacterConfig, Setup } from "./base.js"
import { JACKO, ZAPPER_CRING, ZAPPER_STRRING } from "./equipment.js"

export type RimeDjinnComparable = {
    hp: number
    s?: {
        rimeexposed?: { ms: number }
        rimeshell?: { ms: number }
    }
    target?: string
}

/**
 * Prioritizes active Rime Shell, then Cracked Shell, then targeted, then lowest HP
 * so DPS focuses one djinn instead of triggering multiple shells simultaneously.
 */
export function compareRimeDjinnTarget(
    a: RimeDjinnComparable,
    b: RimeDjinnComparable,
    fallback?: (a: Entity, b: Entity) => boolean,
): boolean {
    const aShell = Boolean(a.s?.rimeshell)
    const bShell = Boolean(b.s?.rimeshell)
    if (aShell !== bShell) return aShell

    const aExposed = Boolean(a.s?.rimeexposed)
    const bExposed = Boolean(b.s?.rimeexposed)
    if (aExposed !== bExposed) return aExposed

    const aTargeted = Boolean(a.target)
    const bTargeted = Boolean(b.target)
    if (aTargeted !== bTargeted) return aTargeted

    if (a.hp !== b.hp) return a.hp < b.hp
    return fallback ? fallback(a as Entity, b as Entity) : false
}

export function shouldStompRimeDjinn(bot: Pick<Warrior, "getEntities">): boolean {
    return bot.getEntities({ typeList: ["rimedjinn"], withinRange: "stomp" }).some((entity) => Boolean(entity.s?.rimeshell))
}

function applyRimeDjinnSort(botSort: Map<string, (a: Entity, b: Entity) => boolean>, botId: string): void {
    const baseSort = botSort.get(botId)
    botSort.set(botId, (a, b) => compareRimeDjinnTarget(a, b, baseSort))
}

class MageRimeDjinnAttackStrategy extends MageAttackStrategy {
    public onApply(bot: Mage): void {
        super.onApply(bot)
        applyRimeDjinnSort(this.botSort, bot.id)
    }
}

class PaladinRimeDjinnAttackStrategy extends PaladinAttackStrategy {
    public onApply(bot: Paladin): void {
        super.onApply(bot)
        applyRimeDjinnSort(this.botSort, bot.id)
    }
}

class PriestRimeDjinnAttackStrategy extends PriestAttackStrategy {
    public onApply(bot: Priest): void {
        super.onApply(bot)
        applyRimeDjinnSort(this.botSort, bot.id)
    }
}

class RangerRimeDjinnAttackStrategy extends RangerAttackStrategy {
    public onApply(bot: Ranger): void {
        super.onApply(bot)
        applyRimeDjinnSort(this.botSort, bot.id)
    }
}

class RogueRimeDjinnAttackStrategy extends RogueAttackStrategy {
    public onApply(bot: Rogue): void {
        super.onApply(bot)
        applyRimeDjinnSort(this.botSort, bot.id)
    }
}

class WarriorRimeDjinnAttackStrategy extends WarriorAttackStrategy {
    public onApply(bot: Warrior): void {
        super.onApply(bot)
        applyRimeDjinnSort(this.botSort, bot.id)
    }

    protected async stomp(bot: Warrior): Promise<void> {
        if (!shouldStompRimeDjinn(bot)) return
        return super.stomp(bot)
    }
}

export function constructRimeDjinnSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const moveStrategy = new ImprovedMoveStrategy("rimedjinn", { idlePosition: winterCoveRimeDjinns })

    const priestConfig: CharacterConfig = {
        ctype: "priest",
        attack: new PriestRimeDjinnAttackStrategy({
            contexts: contexts,
            disableEnergize: true,
            enableAbsorbToTank: true,
            enableGreedyAggro: true,
            generateEnsureEquipped: {
                attributes: ["resistance", "int", "attack", "rpiercing"],
                prefer: { ...ZAPPER_CRING },
            },
            maximumTargets: 1,
            type: "rimedjinn",
        }),
        move: moveStrategy,
    }

    const warriorConfig: CharacterConfig = {
        ctype: "warrior",
        attack: new WarriorRimeDjinnAttackStrategy({
            contexts: contexts,
            disableAgitate: true,
            disableCleave: true,
            enableEquipForStomp: true,
            generateEnsureEquipped: {
                attributes: ["resistance", "str", "attack", "apiercing"],
                avoidAttributes: ["blast", "explosion"],
                prefer: { ...ZAPPER_STRRING },
            },
            targetingPartyMember: true,
            type: "rimedjinn",
        }),
        move: moveStrategy,
    }

    return {
        configs: [
            {
                id: "rimedjinn_mage,priest,warrior",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageRimeDjinnAttackStrategy({
                            contexts: contexts,
                            disableEnergize: true,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "int", "attack", "rpiercing"],
                                avoidAttributes: ["blast", "explosion"],
                                prefer: { ...ZAPPER_CRING, ...JACKO },
                            },
                            targetingPartyMember: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                    priestConfig,
                    warriorConfig,
                ],
            },
            {
                id: "rimedjinn_priest,warrior",
                characters: [priestConfig, warriorConfig],
            },
            {
                id: "rimedjinn_priest,ranger",
                characters: [
                    priestConfig,
                    {
                        ctype: "ranger",
                        attack: new RangerRimeDjinnAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "dex", "attack", "apiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            targetingPartyMember: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
        ],
    }
}

export function constructRimeDjinnHelperSetup(contexts: Strategist<PingCompensatedCharacter>[]): Setup {
    const moveStrategy = new ImprovedMoveStrategy("rimedjinn", { idlePosition: winterCoveRimeDjinns })

    return {
        configs: [
            {
                id: "rimedjinn_helper_mage",
                characters: [
                    {
                        ctype: "mage",
                        attack: new MageRimeDjinnAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "int", "attack", "rpiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            hasTarget: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rimedjinn_helper_paladin",
                characters: [
                    {
                        ctype: "paladin",
                        attack: new PaladinRimeDjinnAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "str", "attack", "apiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            hasTarget: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rimedjinn_helper_priest",
                characters: [
                    {
                        ctype: "priest",
                        attack: new PriestRimeDjinnAttackStrategy({
                            contexts: contexts,
                            disableAbsorb: true,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "int", "attack", "rpiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            hasTarget: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rimedjinn_helper_ranger",
                characters: [
                    {
                        ctype: "ranger",
                        attack: new RangerRimeDjinnAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "dex", "attack", "apiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            hasTarget: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rimedjinn_helper_rogue",
                characters: [
                    {
                        ctype: "rogue",
                        attack: new RogueRimeDjinnAttackStrategy({
                            contexts: contexts,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "dex", "attack", "apiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            hasTarget: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
            {
                id: "rimedjinn_helper_warrior",
                characters: [
                    {
                        ctype: "warrior",
                        attack: new WarriorRimeDjinnAttackStrategy({
                            contexts: contexts,
                            disableAgitate: true,
                            disableCleave: true,
                            enableEquipForStomp: true,
                            generateEnsureEquipped: {
                                attributes: ["resistance", "str", "attack", "apiercing"],
                                avoidAttributes: ["blast", "explosion"],
                            },
                            hasTarget: true,
                            type: "rimedjinn",
                        }),
                        move: moveStrategy,
                    },
                ],
            },
        ],
    }
}
