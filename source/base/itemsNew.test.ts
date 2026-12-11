import AL, { type GData, Item } from "alclient"
import { DEFAULT_ITEM_CONFIG, type ItemCounts, wantToUpgrade } from "./itemsNew.js"

const testG = {
    classes: {
        mage: { mainhand: {}, offhand: {} },
        merchant: { mainhand: {}, offhand: {} },
        paladin: { mainhand: {}, offhand: {} },
        priest: { mainhand: {}, offhand: {} },
        ranger: { mainhand: {}, offhand: {} },
        rogue: { mainhand: {}, offhand: {} },
        warrior: { mainhand: {}, offhand: {} },
    },
    items: {
        coat: { type: "chest", upgrade: { armor: 0.5 } },
        dexring: { compound: { dex: 2 }, type: "ring" },
        snring: { compound: { str: 2 }, type: "amulet" },
    },
    titles: {
        glitched: {},
        shiny: {},
    },
} as unknown as GData

let previousG: GData

beforeAll(() => {
    previousG = AL.Game.G
    AL.Game.G = testG
})

afterAll(() => {
    AL.Game.G = previousG
})

test("skips untitled sell-configured level-0 items", () => {
    const counts: ItemCounts = new Map([["coat", new Map([[0, { q: 10, inventorySpaces: 10 }]])]])
    const plainCoat = new Item({ name: "coat", level: 0 }, testG)

    expect(wantToUpgrade(plainCoat, DEFAULT_ITEM_CONFIG.coat, counts)).toBe(false)
})

test("upgrades titled sell-configured items when pooled", () => {
    // Pool 4 high-level coats with 1 titled +0 coat to exceed numToKeep (4)
    const aboveLimitCounts: ItemCounts = new Map([
        [
            "coat",
            new Map([
                [7, { q: 4, inventorySpaces: 4 }],
                [0, { q: 1, inventorySpaces: 1 }],
            ]),
        ],
    ])
    // Keep 4 total coats at or below numToKeep (4)
    const atLimitCounts: ItemCounts = new Map([
        [
            "coat",
            new Map([
                [7, { q: 3, inventorySpaces: 3 }],
                [0, { q: 1, inventorySpaces: 1 }],
            ]),
        ],
    ])
    const shinyCoat = new Item({ name: "coat", level: 0, p: "shiny" }, testG)
    const glitchedCoat = new Item({ name: "coat", level: 0, p: "glitched" }, testG)

    expect(wantToUpgrade(shinyCoat, DEFAULT_ITEM_CONFIG.coat, aboveLimitCounts)).toBe(true)
    expect(wantToUpgrade(glitchedCoat, DEFAULT_ITEM_CONFIG.coat, aboveLimitCounts)).toBe(true)
    expect(wantToUpgrade(shinyCoat, DEFAULT_ITEM_CONFIG.coat, atLimitCounts)).toBe(false)
})

test("respects upgradeUntilLevel and locks on titled items", () => {
    const snringCounts: ItemCounts = new Map([["snring", new Map([[0, { q: 20, inventorySpaces: 20 }]])]])
    const shinySnring = new Item({ name: "snring", level: 0, p: "shiny" }, testG)
    const coatCounts: ItemCounts = new Map([["coat", new Map([[0, { q: 10, inventorySpaces: 10 }]])]])
    const lockedShinyCoat = new Item({ name: "coat", level: 0, p: "shiny", l: "l" }, testG)

    expect(wantToUpgrade(shinySnring, DEFAULT_ITEM_CONFIG.snring, snringCounts)).toBe(false)
    expect(wantToUpgrade(lockedShinyCoat, DEFAULT_ITEM_CONFIG.coat, coatCounts)).toBe(false)
})

test("compounds titled sell-configured items when pooled", () => {
    // Rings keep 4 * 2 + 2 = 10 copies before compounding
    const counts: ItemCounts = new Map([["dexring", new Map([[0, { q: 11, inventorySpaces: 11 }]])]])
    const shinyDexring = new Item({ name: "dexring", level: 0, p: "shiny" }, testG)

    expect(wantToUpgrade(shinyDexring, DEFAULT_ITEM_CONFIG.dexring, counts)).toBe(true)
})
