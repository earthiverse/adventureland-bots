import { type GData, type ItemDataTrade, Merchant } from "alclient"
import { TradeItem } from "alclient/build/TradeItem.js"
import {
    DEFAULT_ITEM_CONFIG,
    type ItemConfig,
    type ItemCounts,
    type LevelCounts,
    OWNER_ITEM_COUNTS,
    adjustItemConfig,
    getOwnedItemCount,
    increaseCount,
    wantToBuyFromPlayer,
} from "../../base/itemsNew.js"
import { getPlayerPurchaseQuantity, shouldBuyFromPonty } from "./buy.js"

const testG = {
    items: {
        fury: { g: 6_400_000, grades: [0, 0, 10, 12], name: "Fury", type: "helmet", upgrade: { armor: 1.5 } },
        hpot1: { g: 100, name: "HP Potion", s: 9999, type: "pot" },
        jacko: { compound: { rpiercing: 15 }, g: 96_000, grades: [2, 4, 6, 7], name: "Jacko", type: "orb" },
        offeringp: { g: 480_000, name: "Primordial Essence", s: 9999, type: "material" },
        seashell: { e: 20, g: 800, name: "Seashell", s: 9999, type: "quest" },
        "5bucks": { cash: 1, g: 50_000_000, name: "5 Bucks", type: "material" },
    },
    multipliers: {
        buy_to_sell: 0.6,
        lostandfound_mult: 4,
        secondhands_cash_mult: 3,
        secondhands_mult: 2,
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

function makeMerchant(gold: number): Merchant {
    const merchant = new Merchant("", "", "", testG, serverData)
    merchant.gold = gold
    merchant.esize = 10
    return merchant
}

test("buys full affordable stack of offeringp from players", () => {
    const config: ItemConfig = {
        offeringp: { buy: true, buyPrice: 5_000_000 },
    }
    const listing = new TradeItem({ name: "offeringp", price: 5_000_000, q: 25, rid: "r1" }, testG)

    expect(getPlayerPurchaseQuantity(config, listing, makeMerchant(500_000_000), false, testG)).toBe(25)
    expect(getPlayerPurchaseQuantity(config, listing, makeMerchant(12_000_000), false, testG)).toBe(2)
    expect(getPlayerPurchaseQuantity(config, listing, makeMerchant(4_999_999), false, testG)).toBe(0)
})

test("caps replenish stack purchases to missing quantity", () => {
    const config: ItemConfig = {
        hpot1: { hold: true, replenish: 1000 },
    }
    const merchant = makeMerchant(1_000_000)
    merchant.items = [{ name: "hpot1", q: 800 }]
    const listing = new TradeItem({ name: "hpot1", price: 100, q: 9999, rid: "r2" }, testG)

    expect(getPlayerPurchaseQuantity(config, listing, merchant, false, testG)).toBe(200)
})

test("allows numeric buyPrice at Ponty when Ponty price is within limit", () => {
    const config: ItemConfig = {
        "5bucks": { buy: true, buyPrice: 100_000_000 },
        fury: { buy: true, buyPrice: 10_000_000 },
        jacko: { buy: true, buyPrice: "ponty" },
        offeringp: { buy: true, buyPrice: 5_000_000 },
    }
    const merchant = makeMerchant(500_000_000)

    // offeringp: 480k * 2 = 960k <= 5M
    const pontyPrim: ItemDataTrade = { name: "offeringp", price: 0, q: 3, rid: "p1" }
    expect(shouldBuyFromPonty(config, pontyPrim, merchant, testG)).toBe(true)

    // fury: 6.4M * 2 = 12.8M > 10M limit
    const pontyFury: ItemDataTrade = { level: 0, name: "fury", price: 0, rid: "p2" }
    expect(shouldBuyFromPonty(config, pontyFury, merchant, testG)).toBe(false)

    // cash item uses secondhands_cash_mult (50M * 3 = 150M > 100M limit)
    const pontyCash: ItemDataTrade = { name: "5bucks", price: 0, rid: "p3" }
    expect(shouldBuyFromPonty(config, pontyCash, merchant, testG)).toBe(false)

    // "ponty" buyPrice still buys
    const pontyJacko: ItemDataTrade = { level: 0, name: "jacko", price: 0, rid: "p4" }
    expect(shouldBuyFromPonty(config, pontyJacko, merchant, testG)).toBe(true)
})

test("caps player purchases at buyMax using ownedCount", () => {
    const config: ItemConfig = {
        offeringp: { buy: true, buyMax: 1000, buyPrice: 5_000_000 },
    }
    const listing = new TradeItem({ name: "offeringp", price: 5_000_000, q: 25, rid: "r3" }, testG)
    const merchant = makeMerchant(500_000_000)

    expect(getPlayerPurchaseQuantity(config, listing, merchant, false, testG, 990)).toBe(10)
    expect(getPlayerPurchaseQuantity(config, listing, merchant, false, testG, 1000)).toBe(0)
    expect(getPlayerPurchaseQuantity(config, listing, merchant, false, testG, 1050)).toBe(0)
})

test("caps Ponty purchases so stack does not exceed buyMax", () => {
    const config: ItemConfig = {
        offeringp: { buy: true, buyMax: 1000, buyPrice: 5_000_000 },
    }
    const merchant = makeMerchant(500_000_000)
    const pontyStack: ItemDataTrade = { name: "offeringp", price: 0, q: 3, rid: "p5" }
    const pontySingle: ItemDataTrade = { name: "offeringp", price: 0, q: 1, rid: "p6" }

    expect(shouldBuyFromPonty(config, pontyStack, merchant, testG, 997)).toBe(true)
    expect(shouldBuyFromPonty(config, pontyStack, merchant, testG, 998)).toBe(false)
    expect(shouldBuyFromPonty(config, pontySingle, merchant, testG, 1000)).toBe(false)
})

test("wantToBuyFromPlayer respects buyMax when ownedCount is provided", () => {
    const config: ItemConfig = {
        offeringp: { buy: true, buyMax: 1000, buyPrice: 5_000_000 },
    }
    const listing = new TradeItem({ name: "offeringp", price: 5_000_000, q: 10, rid: "r4" }, testG)

    expect(wantToBuyFromPlayer(config, listing, 999)).toBe(true)
    expect(wantToBuyFromPlayer(config, listing, 1000)).toBe(false)
    expect(wantToBuyFromPlayer(config, listing, 1200)).toBe(false)
})

test("getOwnedItemCount combines live bots safely and increaseCount tracks reservations", () => {
    const owner = "test_owner_buymax"
    const bot1 = makeMerchant(0)
    bot1.id = "mer1"
    bot1.owner = owner
    bot1.items = [{ name: "offeringp", q: 400 }]

    const bot2 = makeMerchant(0)
    bot2.id = "war1"
    bot2.owner = owner
    bot2.items = [{ name: "offeringp", q: 250 }]

    const otherOwnerBot = makeMerchant(0)
    otherOwnerBot.id = "other1"
    otherOwnerBot.owner = "someone_else"
    otherOwnerBot.items = [{ name: "offeringp", q: 999 }]

    const levelCounts: LevelCounts = new Map<number | undefined, { inventorySpaces: number; q: number }>([
        [undefined, { inventorySpaces: 1, q: 900 }],
    ])
    const itemCounts: ItemCounts = new Map([["offeringp", levelCounts]])

    try {
        OWNER_ITEM_COUNTS.set(owner, itemCounts)

        // Uses DB count when higher than live bots (900 > 650), ignores other owners & duplicates
        expect(getOwnedItemCount("offeringp", bot1, itemCounts, [bot1, bot2, otherOwnerBot])).toBe(900)

        // Uses live count when higher than DB count (650 > 500)
        levelCounts.set(undefined, { inventorySpaces: 1, q: 500 })
        expect(getOwnedItemCount("offeringp", bot1, itemCounts, [bot1, bot2, otherOwnerBot])).toBe(650)

        // increaseCount updates cached OWNER_ITEM_COUNTS and rolls back cleanly
        increaseCount(owner, { name: "offeringp", q: 10 })
        expect(itemCounts.get("offeringp")?.get(undefined)?.q).toBe(510)
        increaseCount(owner, { name: "offeringp", q: -10 })
        expect(itemCounts.get("offeringp")?.get(undefined)?.q).toBe(500)
    } finally {
        OWNER_ITEM_COUNTS.delete(owner)
    }
})

test("DEFAULT_ITEM_CONFIG caps offeringp at 1000", () => {
    expect(DEFAULT_ITEM_CONFIG.offeringp?.buyMax).toBe(1000)
})

test("buy: false opts seashell out of adjustItemConfig auto-buying while keeping exchange", async () => {
    expect(DEFAULT_ITEM_CONFIG.seashell?.buy).toBe(false)
    expect(DEFAULT_ITEM_CONFIG.seashell?.exchange).toBe(true)

    const config: ItemConfig = {
        seashell: { buy: false, exchange: true },
    }
    await adjustItemConfig(config, testG)

    expect(config.seashell?.buy).toBe(false)
    expect(config.seashell?.buyPrice).toBeUndefined()

    const merchant = makeMerchant(1_000_000)
    const listing = new TradeItem({ name: "seashell", price: 1_600, q: 100, rid: "r5" }, testG)
    const pontySeashell: ItemDataTrade = { name: "seashell", price: 0, q: 10, rid: "p7" }

    expect(getPlayerPurchaseQuantity(config, listing, merchant, false, testG)).toBe(0)
    expect(shouldBuyFromPonty(config, pontySeashell, merchant, testG)).toBe(false)
})
