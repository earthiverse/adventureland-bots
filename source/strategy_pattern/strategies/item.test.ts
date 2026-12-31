import { jest } from "@jest/globals"
import AL, { type GData, Merchant, Priest } from "alclient"
import { setLastCheck } from "../../base/general.js"
import { OWNER_ITEM_COUNTS } from "../../base/itemsNew.js"
import { ItemStrategy, applyMassExchangeBuffs } from "./item.js"

const testG = {
    classes: {
        merchant: { mainhand: {}, offhand: {} },
    },
    conditions: {
        massexchange: { buff: true },
        massexchangepp: { buff: true },
    },
    items: {
        computer: { g: 1, type: "computer" },
        cscroll0: { g: 6_400, grade: 0, s: 9999, type: "cscroll" },
        cscroll1: { g: 240_000, grade: 1, s: 9999, type: "cscroll" },
        cscroll2: { g: 9_200_000, grade: 2, s: 9999, type: "cscroll" },
        cscroll3: { g: 1_840_000_000, grade: 3, markup: 20, s: 9999, type: "cscroll" },
        offering: { g: 27_420_000, grade: 2, s: 9999, type: "offering" },
        offeringp: { g: 5_000_000, grade: 1, s: 9999, type: "offering" },
        offeringx: { g: 1_000_000_000, grade: 3, s: 9999, type: "offering" },
        rednose: { compound: { cuteness: 3, range: 4 }, g: 32_000, grades: [2, 4, 6, 7], type: "helmet" },
        ringsj: { compound: { str: 1 }, g: 24_000, grades: [3, 5, 6, 7], type: "ring" },
    },
    maps: {
        main: { npcs: [], safe: true },
    },
    npcs: {},
    skills: {
        massexchange: {
            class: ["merchant"],
            condition: "massexchange",
            cooldown: 50,
            level: 40,
            mp: 30,
        },
        massexchangepp: {
            class: ["merchant"],
            condition: "massexchangepp",
            cooldown: 50,
            level: 70,
            mp: 200,
        },
    },
} as unknown as GData

const serverData = {
    region: "ASIA" as const,
    name: "I" as const,
    address: "test",
    path: "/test",
    players: 0,
    key: "ASIAI",
}

function makeMerchant(mp: number, level = 80): Merchant {
    const merchant = new Merchant("", "", "", testG, serverData)
    merchant.level = level
    merchant.mp = mp
    merchant.map = "main"
    merchant.rip = false
    return merchant
}

test("casts both massExchangePP and massExchange when merchant has enough MP", async () => {
    const merchant = makeMerchant(230)
    const ppMock = jest.spyOn(merchant, "massExchangePP").mockResolvedValue(undefined)
    const exMock = jest.spyOn(merchant, "massExchange").mockResolvedValue(undefined)

    await applyMassExchangeBuffs(merchant)

    expect(ppMock).toHaveBeenCalledTimes(1)
    expect(exMock).toHaveBeenCalledTimes(1)
})

test("skips massExchange when remaining MP after massExchangePP is insufficient", async () => {
    const merchant = makeMerchant(229)
    const ppMock = jest.spyOn(merchant, "massExchangePP").mockResolvedValue(undefined)
    const exMock = jest.spyOn(merchant, "massExchange").mockResolvedValue(undefined)

    await applyMassExchangeBuffs(merchant)

    expect(ppMock).toHaveBeenCalledTimes(1)
    expect(exMock).not.toHaveBeenCalled()
})

test("catches massExchangePP errors and still casts massExchange", async () => {
    const merchant = makeMerchant(250)
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined)
    const ppMock = jest.spyOn(merchant, "massExchangePP").mockRejectedValue(new Error("no_mp"))
    const exMock = jest.spyOn(merchant, "massExchange").mockResolvedValue(undefined)

    try {
        await applyMassExchangeBuffs(merchant)

        expect(ppMock).toHaveBeenCalledTimes(1)
        expect(exMock).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
        errorSpy.mockRestore()
    }
})

test("skips already-active buffs and ignores non-merchants", async () => {
    const merchant = makeMerchant(500)
    merchant.s.massexchangepp = { ms: 5000 }
    const ppMock = jest.spyOn(merchant, "massExchangePP").mockResolvedValue(undefined)
    const exMock = jest.spyOn(merchant, "massExchange").mockResolvedValue(undefined)

    await applyMassExchangeBuffs(merchant)

    expect(ppMock).not.toHaveBeenCalled()
    expect(exMock).toHaveBeenCalledTimes(1)

    const priest = new Priest("", "", "", testG, serverData)
    priest.level = 80
    priest.mp = 500
    await expect(applyMassExchangeBuffs(priest)).resolves.toBeUndefined()
})

test("compounds later items when an earlier scroll is locked or canCompound fails", async () => {
    const previousG = AL.Game.G
    const previousDb = AL.Database.connection
    AL.Game.G = testG
    AL.Database.connection = {} as typeof AL.Database.connection

    const merchant = makeMerchant(500)
    merchant.owner = "test_compound_owner"
    merchant.items = [
        { name: "computer" },
        { name: "cscroll0", q: 1, l: "l" },
        { name: "cscroll1", q: 10 },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 2 },
        { name: "rednose", level: 2 },
        { name: "rednose", level: 2 },
    ]
    OWNER_ITEM_COUNTS.set(
        merchant.owner,
        new Map([
            [
                "rednose",
                new Map([
                    [2, { q: 10, inventorySpaces: 10 }],
                    [0, { q: 10, inventorySpaces: 10 }],
                ]),
            ],
        ]),
    )
    // Mark item counts as freshly cached so getItemCounts uses OWNER_ITEM_COUNTS without querying MongoDB
    setLastCheck(`item_everything_counts_${merchant.owner}`)

    const compoundSpy = jest.spyOn(merchant, "compound").mockResolvedValue(true)
    const massProdSpy = jest.spyOn(merchant, "massProduction").mockResolvedValue(undefined)
    const strategy = new ItemStrategy({ itemConfig: {} })
    const compoundLoop = strategy.loops.get("compound")

    try {
        await compoundLoop.fn(merchant)

        // +0 rednose is tried first but needs cscroll0 (only locked copy exists), so it falls through to +2 with cscroll1
        expect(compoundSpy).toHaveBeenCalledTimes(1)
        expect(compoundSpy).toHaveBeenCalledWith(6, 7, 8, 2, undefined)
    } finally {
        compoundSpy.mockRestore()
        massProdSpy.mockRestore()
        OWNER_ITEM_COUNTS.delete(merchant.owner)
        AL.Database.connection = previousDb
        AL.Game.G = previousG
    }
})

test("compounds lowest level before higher levels", async () => {
    const previousG = AL.Game.G
    const previousDb = AL.Database.connection
    AL.Game.G = testG
    AL.Database.connection = {} as typeof AL.Database.connection

    const merchant = makeMerchant(500)
    merchant.owner = "test_compound_lowest_owner"
    merchant.items = [
        { name: "computer" },
        { name: "cscroll0", q: 10 },
        { name: "cscroll1", q: 10 },
        { name: "rednose", level: 2 },
        { name: "rednose", level: 2 },
        { name: "rednose", level: 2 },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 0 },
    ]
    OWNER_ITEM_COUNTS.set(
        merchant.owner,
        new Map([
            [
                "rednose",
                new Map([
                    [2, { q: 10, inventorySpaces: 10 }],
                    [0, { q: 10, inventorySpaces: 10 }],
                ]),
            ],
        ]),
    )
    setLastCheck(`item_everything_counts_${merchant.owner}`)

    const compoundSpy = jest.spyOn(merchant, "compound").mockResolvedValue(true)
    const massProdSpy = jest.spyOn(merchant, "massProduction").mockResolvedValue(undefined)
    const strategy = new ItemStrategy({ itemConfig: {} })
    const compoundLoop = strategy.loops.get("compound")

    try {
        await compoundLoop.fn(merchant)

        // +0 rednose (slots 6-8) must be compounded before +2 rednose (slots 3-5)
        expect(compoundSpy).toHaveBeenCalledTimes(1)
        expect(compoundSpy).toHaveBeenCalledWith(6, 7, 8, 1, undefined)
    } finally {
        compoundSpy.mockRestore()
        massProdSpy.mockRestore()
        OWNER_ITEM_COUNTS.delete(merchant.owner)
        AL.Database.connection = previousDb
        AL.Game.G = previousG
    }
})

test("skips unlocking copies when selecting compound triple", async () => {
    const previousG = AL.Game.G
    const previousDb = AL.Database.connection
    AL.Game.G = testG
    AL.Database.connection = {} as typeof AL.Database.connection

    const merchant = makeMerchant(500)
    merchant.owner = "test_compound_unlocking_owner"
    // Slot 2 is unlocking (l: "u") and must be skipped in favor of unlocked copies in slots 3-5
    merchant.items = [
        { name: "computer" },
        { name: "cscroll0", q: 10 },
        // @ts-expect-error -- game server sends "u" while an item is unlocking, omitted from alclient's ItemData.l type
        { name: "rednose", level: 0, l: "u" },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 0 },
        { name: "rednose", level: 0 },
    ]
    OWNER_ITEM_COUNTS.set(merchant.owner, new Map([["rednose", new Map([[0, { q: 10, inventorySpaces: 10 }]])]]))
    setLastCheck(`item_everything_counts_${merchant.owner}`)

    const compoundSpy = jest.spyOn(merchant, "compound").mockResolvedValue(true)
    const massProdSpy = jest.spyOn(merchant, "massProduction").mockResolvedValue(undefined)
    const strategy = new ItemStrategy({ itemConfig: {} })
    const compoundLoop = strategy.loops.get("compound")

    try {
        await compoundLoop.fn(merchant)

        expect(compoundSpy).toHaveBeenCalledTimes(1)
        expect(compoundSpy).toHaveBeenCalledWith(3, 4, 5, 1, undefined)
    } finally {
        compoundSpy.mockRestore()
        massProdSpy.mockRestore()
        OWNER_ITEM_COUNTS.delete(merchant.owner)
        AL.Database.connection = previousDb
        AL.Game.G = previousG
    }
})
