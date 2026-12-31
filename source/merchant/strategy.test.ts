import { jest } from "@jest/globals"
import AL, {
    type GData,
    type IPosition,
    Item,
    type ItemName,
    type MapName,
    Merchant,
    type MerritReason,
    type NPCName,
    Pathfinder,
    Player,
    type ServerData,
} from "alclient"
import { setLastCheck } from "../base/general.js"
import { DEFAULT_ITEM_CONFIG, type ItemCounts, type LevelCounts } from "../base/itemsNew.js"
import { mainFishingSpot, miningSpot } from "../base/locations.js"
import {
    MERRIT_SQUARE_CENTER,
    NewMerchantStrategy,
    canSellStackToNpc,
    cloneItemCounts,
    decrementItemCount,
    findBankSlotsToCompound,
    hasSpaceForMarketParcel,
    hasValidMerritListing,
    isMerritCooldownReady,
    isMerritSpotClear,
    planBankCompounds,
    planBankUpgrades,
} from "./strategy.js"

const testG = {
    classes: {
        merchant: { damage_type: "physical", mainhand: {}, offhand: {} },
    },
    items: {
        amuletofm: { compound: { int: 2 }, g: 6_400_000, grades: [0, 0, 6, 7], type: "amulet" },
        bowofthedead: { g: 228_000, grades: [4, 7, 10, 12], type: "weapon", upgrade: { attack: 6.4 } },
        broom: { g: 128, grades: [4, 7, 10, 12], type: "weapon", upgrade: { speed: 1 }, wtype: "staff" },
        cscroll0: { g: 6_400, grade: 0, s: 9999, type: "cscroll" },
        cscroll1: { g: 240_000, grade: 1, s: 9999, type: "cscroll" },
        cscroll2: { g: 9_200_000, grade: 2, s: 9999, type: "cscroll" },
        cscroll3: { g: 1_840_000_000, grade: 3, markup: 20, s: 9999, type: "cscroll" },
        dexring: { compound: { dex: 1 }, g: 24_000, grades: [3, 5, 6, 7], type: "ring" },
        horsecapeg: { g: 1_600_000, grades: [0, 0, 10, 12], stat: 5, type: "cape", upgrade: { armor: 2 } },
        marketparcel: { g: 100, s: 9999, type: "gem" },
        offering: { g: 27_420_000, grade: 2, s: 9999, type: "offering" },
        offeringp: { g: 5_000_000, grade: 1, s: 9999, type: "offering" },
        offeringx: { g: 1_000_000_000, grade: 3, s: 9999, type: "offering" },
        pickaxe: { g: 2_000, type: "tool", wtype: "pickaxe" },
        pumpkinspice: { g: 200, s: 9999, type: "elixir" },
        rednose: { compound: { cuteness: 3, range: 4 }, g: 32_000, grades: [2, 4, 6, 7], type: "helmet" },
        rod: { g: 2_000, type: "tool", wtype: "rod" },
        scroll0: { g: 1_000, grade: 0, s: 9999, type: "uscroll" },
        scroll1: { g: 40_000, grade: 1, s: 9999, type: "uscroll" },
        scroll2: { g: 1_600_000, grade: 2, s: 9999, type: "uscroll" },
        scroll3: { g: 480_000_000, grade: 3, markup: 10, s: 9999, type: "uscroll" },
        smoke: { g: 20, s: 100, type: "throw" },
        stand0: { g: 10_000, stand: "stand0", type: "stand" },
        throwingstars: { g: 72_000, grades: [4, 7, 10, 12], type: "weapon", upgrade: { attack: 2.5 } },
    },
    maps: {
        main: {
            npcs: [
                { id: "secondhands", position: [106, -47] },
                { id: "citizen22", position: [0, 0] },
                { id: "bean", position: [74, -34] },
                { id: "premium", position: [192, -564] },
                { id: "scrolls", position: [-465, -71] },
            ],
            safe: true,
        },
        tunnel: { safe: true },
    },
    multipliers: {
        buy_to_sell: 0.6,
    },
    npcs: {
        bean: { moving: true, role: "events" },
        citizen22: { role: "citizen" },
        premium: { items: ["offering"] },
        scrolls: { items: ["scroll0", "scroll1", "scroll2", "cscroll0", "cscroll1", "cscroll2"] },
        secondhands: { role: "secondhands" },
    },
    skills: {
        fishing: { class: ["merchant"], cooldown: 2_880_000, level: 1, mp: 120, wtype: "rod" },
        mining: { class: ["merchant"], cooldown: 1_440_000, level: 1, mp: 120, wtype: "pickaxe" },
    },
    titles: {
        glitched: {},
        shiny: {},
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

let previousG: GData

beforeAll(() => {
    previousG = AL.Game.G
    AL.Game.G = testG
})

afterAll(() => {
    AL.Game.G = previousG
})

function makeMerchant(): Merchant {
    return new Merchant("", "", "", testG, serverData)
}

test("sells only stacks that keep remaining stock at or above sellExcess", () => {
    const merchant = makeMerchant()
    const levelCounts: LevelCounts = new Map<number | undefined, { q: number; inventorySpaces: number }>([
        [undefined, { q: 9999 * 3 + 50, inventorySpaces: 4 }],
    ])
    const counts: ItemCounts = new Map([["pumpkinspice", levelCounts]])

    const fullStack = new Item({ name: "pumpkinspice", q: 9999 }, testG)
    const partialStack = new Item({ name: "pumpkinspice", q: 50 }, testG)

    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, fullStack, merchant, counts)).toBe(false)
    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, partialStack, merchant, counts)).toBe(true)
})

test("decrements cloned counts across withdrawals without mutating original counts", () => {
    const merchant = makeMerchant()
    const smokeCounts: LevelCounts = new Map<number | undefined, { q: number; inventorySpaces: number }>([
        [undefined, { q: 400, inventorySpaces: 4 }],
    ])
    const original: ItemCounts = new Map([["smoke", smokeCounts]])
    const planned = cloneItemCounts(original)

    const stacks = [
        new Item({ name: "smoke", q: 100 }, testG),
        new Item({ name: "smoke", q: 100 }, testG),
        new Item({ name: "smoke", q: 100 }, testG),
        new Item({ name: "smoke", q: 100 }, testG),
    ]

    let withdrawn = 0
    for (const stack of stacks) {
        if (!canSellStackToNpc(DEFAULT_ITEM_CONFIG, stack, merchant, planned)) continue
        decrementItemCount(planned, stack)
        withdrawn += 1
    }

    expect(withdrawn).toBe(2)
    expect(planned.get("smoke")?.get(undefined)?.q).toBe(200)
    expect(original.get("smoke")?.get(undefined)?.q).toBe(400)
})

test("keeps highest levels for leveled sellExcess items and still sells plain SELL_TO_NPC items", () => {
    const merchant = makeMerchant()
    const starCounts: LevelCounts = new Map<number | undefined, { q: number; inventorySpaces: number }>([
        [5, { q: 1, inventorySpaces: 1 }],
        [0, { q: 11, inventorySpaces: 11 }],
    ])
    const counts: ItemCounts = new Map([["throwingstars", starCounts]])

    const highStar = new Item({ name: "throwingstars", level: 5 }, testG)
    const lowStar = new Item({ name: "throwingstars", level: 0 }, testG)
    const deadBow = new Item({ name: "bowofthedead", level: 0 }, testG)

    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, highStar, merchant, counts)).toBe(false)
    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, lowStar, merchant, counts)).toBe(true)
    decrementItemCount(counts, lowStar)
    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, lowStar, merchant, counts)).toBe(true)
    decrementItemCount(counts, lowStar)
    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, lowStar, merchant, counts)).toBe(false)

    // Plain SELL_TO_NPC items work even when absent from itemCounts
    expect(canSellStackToNpc(DEFAULT_ITEM_CONFIG, deadBow, merchant, new Map())).toBe(true)
})

function setupErrandMerchant(id: string, fixedNow: number): {
    merchant: Merchant
    strategy: NewMerchantStrategy
    moveMainhand: Array<{ to: unknown; mainhand: string | undefined }>
    equipSpy: jest.SpiedFunction<Merchant["equip"]>
} {
    const merchant = makeMerchant()
    merchant.id = id
    merchant.name = id
    merchant.level = 80
    merchant.mp = 500
    merchant.map = "main"
    merchant.rip = false
    merchant.esize = 10
    merchant.isize = 42
    merchant.gold = 0
    merchant.c = {}
    merchant.s = {}
    merchant.S = {}
    merchant.merrit = {
        last: {
            at: fixedNow,
            character: id,
            id: "m1",
            item: "broom",
            name: id,
            quantity: 1,
            reason: "ok",
            shells: 0,
        },
        next_at: fixedNow + 3_600_000,
        reasons: [],
        server_now: fixedNow,
    }
    merchant.slots = { mainhand: { level: 7, name: "broom" } } as Merchant["slots"]
    merchant.items = [
        { level: 0, name: "rod" },
        { level: 0, name: "pickaxe" },
    ]
    setLastCheck(`${id}_banking`, fixedNow)

    const equipSpy = jest.spyOn(merchant, "equip").mockImplementation(async (inventoryPos) => {
        const nextItem = merchant.items[inventoryPos]
        const previous = merchant.slots.mainhand
        merchant.slots.mainhand = nextItem
        merchant.items[inventoryPos] = previous ?? undefined
        return Promise.resolve()
    })

    const moveMainhand: Array<{ to: unknown; mainhand: string | undefined }> = []
    jest.spyOn(merchant, "smartMove").mockImplementation(async (to) => {
        moveMainhand.push({ mainhand: merchant.slots.mainhand?.name, to })
        return Promise.resolve(to as IPosition)
    })

    const strategy = new NewMerchantStrategy({
        contexts: [],
        defaultPosition: { map: "main", x: 0, y: 0 },
        goldToHold: 0,
        itemConfig: {},
    })

    return { equipSpy, merchant, moveMainhand, strategy }
}

test("re-equips broom between fishing, mining, and subsequent travel", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    try {
        const { equipSpy, merchant, moveMainhand, strategy } = setupErrandMerchant("mer_broom_cycle", fixedNow)
        const fishMainhands: Array<string | undefined> = []
        let fishCalls = 0
        jest.spyOn(merchant, "fish").mockImplementation(async () => {
            fishMainhands.push(merchant.slots.mainhand?.name)
            fishCalls += 1
            if (fishCalls >= 2) {
                merchant.nextSkill.set("fishing", new Date(fixedNow + 60_000))
            }
            return Promise.resolve("ok")
        })
        const mineMainhands: Array<string | undefined> = []
        jest.spyOn(merchant, "mine").mockImplementation(async () => {
            mineMainhands.push(merchant.slots.mainhand?.name)
            merchant.nextSkill.set("mining", new Date(fixedNow + 60_000))
            return Promise.resolve("ok")
        })

        await strategy.loops.get("move")?.fn(merchant)

        expect(fishMainhands).toEqual(["rod", "rod"])
        expect(mineMainhands).toEqual(["pickaxe"])
        expect(merchant.slots.mainhand?.name).toBe("broom")
        expect(moveMainhand).toEqual([
            { mainhand: "broom", to: mainFishingSpot },
            { mainhand: "rod", to: mainFishingSpot },
            { mainhand: "broom", to: miningSpot },
            { mainhand: "broom", to: { map: "main", x: 0, y: 0 } },
        ])
        expect(equipSpy).toHaveBeenCalledWith(0, "mainhand")
        expect(equipSpy).toHaveBeenCalledWith(1, "mainhand")
    } finally {
        nowSpy.mockRestore()
    }
})

test("re-equips broom when fishing or mining fails", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined)
    try {
        const { merchant, moveMainhand, strategy } = setupErrandMerchant("mer_broom_error", fixedNow)
        jest.spyOn(merchant, "fish").mockRejectedValue(new Error("fish timeout"))
        jest.spyOn(merchant, "mine").mockRejectedValue(new Error("mine timeout"))

        await strategy.loops.get("move")?.fn(merchant)

        expect(merchant.slots.mainhand?.name).toBe("broom")
        expect(moveMainhand).toEqual([
            { mainhand: "broom", to: mainFishingSpot },
            { mainhand: "broom", to: miningSpot },
            { mainhand: "broom", to: { map: "main", x: 0, y: 0 } },
        ])
    } finally {
        errorSpy.mockRestore()
        nowSpy.mockRestore()
    }
})

test("does not interrupt an active fishing cast when equipping broom", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    try {
        const { equipSpy, merchant, strategy } = setupErrandMerchant("mer_active_cast", fixedNow)
        merchant.slots.mainhand = { level: 0, name: "rod" }
        merchant.items = [{ level: 7, name: "broom" }]
        merchant.c.fishing = { drop: "f1", ms: 5_000 }
        merchant.nextSkill.set("fishing", new Date(fixedNow + 60_000))
        merchant.nextSkill.set("mining", new Date(fixedNow + 60_000))

        await strategy.loops.get("move")?.fn(merchant)

        expect(equipSpy).not.toHaveBeenCalled()
        expect(merchant.slots.mainhand?.name).toBe("rod")
    } finally {
        nowSpy.mockRestore()
    }
})

function makeTestPlayer(
    id: string,
    x: number,
    y: number,
    options: { in?: string; map?: MapName; npc?: NPCName } = {},
): Player {
    return new Player(
        {
            armor: 0,
            c: {},
            cid: 1,
            ctype: "merchant",
            cx: {},
            hp: 1000,
            id,
            level: 1,
            max_hp: 1000,
            npc: options.npc,
            owner: "",
            q: {},
            s: {},
            skin: "",
            speed: 50,
            x,
            y,
        },
        options.map ?? "main",
        options.in ?? "main",
        testG,
    )
}

type MerritTestSetup = {
    merchant: Merchant
    strategy: NewMerchantStrategy
    moves: IPosition[]
    openStandSpy: jest.SpiedFunction<Merchant["openMerchantStand"]>
    closeStandSpy: jest.SpiedFunction<Merchant["closeMerchantStand"]>
}

function setupMerritMerchant(
    id: string,
    fixedNow: number,
    customServerData: ServerData = serverData,
): MerritTestSetup {
    const merchant = new Merchant("", "", "", testG, customServerData)
    merchant.id = id
    merchant.name = id
    merchant.level = 80
    merchant.mp = 500
    merchant.map = "main"
    merchant.in = "main"
    merchant.x = MERRIT_SQUARE_CENTER.x
    merchant.y = MERRIT_SQUARE_CENTER.y
    merchant.rip = false
    merchant.esize = 5
    merchant.isize = 42
    merchant.gold = 100_000
    merchant.c = {}
    merchant.s = {}
    merchant.S = {}
    merchant.server = {
        S: {},
        gameplay: "normal",
        in: "main",
        info: {},
        map: "main",
        name: customServerData.name,
        pvp: false,
        region: customServerData.region,
        x: 0,
        y: 0,
    }
    merchant.items = [{ name: "stand0" }]
    merchant.slots = {
        trade1: { name: "pumpkinspice", price: 500, q: 1, rid: "r1" },
    } as Merchant["slots"]
    merchant.nextSkill.set("fishing", new Date(fixedNow + 60_000))
    merchant.nextSkill.set("mining", new Date(fixedNow + 60_000))
    setLastCheck(`${id}_banking`, fixedNow)

    const moves: IPosition[] = []
    jest.spyOn(merchant, "smartMove").mockImplementation(async (to) => {
        const target = to as IPosition
        moves.push(target)
        merchant.map = target.map ?? merchant.map
        merchant.in = target.in ?? merchant.in
        merchant.x = target.x
        merchant.y = target.y
        return Promise.resolve(target)
    })
    const openStandSpy = jest.spyOn(merchant, "openMerchantStand").mockImplementation(async () => {
        merchant.stand = "stand0"
        return Promise.resolve()
    })
    const closeStandSpy = jest.spyOn(merchant, "closeMerchantStand").mockImplementation(async () => {
        merchant.stand = false
        return Promise.resolve()
    })

    const strategy = new NewMerchantStrategy({
        contexts: [],
        defaultPosition: { map: "main", x: 0, y: 0 },
        goldToHold: 100_000,
        itemConfig: {},
    })

    return { closeStandSpy, merchant, moves, openStandSpy, strategy }
}

test("checks inventory space and stackability for marketparcel", () => {
    const merchant = makeMerchant()
    merchant.esize = 1
    merchant.items = []
    expect(hasSpaceForMarketParcel(merchant)).toBe(true)

    // Full inventory without any parcel cannot accept a new parcel
    merchant.esize = 0
    expect(hasSpaceForMarketParcel(merchant)).toBe(false)

    // Locked, PvP, or full-stack parcels cannot receive another parcel
    merchant.items = [
        { l: "l", name: "marketparcel", q: 1 },
        { name: "marketparcel", q: 1, v: "2026-12-10T00:00:00Z" },
        { name: "marketparcel", q: 9999 },
    ]
    expect(hasSpaceForMarketParcel(merchant)).toBe(false)

    // An unlocked non-PvP partial stack allows stacking when esize is 0
    merchant.items.push({ name: "marketparcel", q: 5 })
    expect(hasSpaceForMarketParcel(merchant)).toBe(true)
})

test("validates trade slot listings for Merrit", () => {
    const merchant = makeMerchant()
    merchant.gold = 100
    merchant.slots = {} as Merchant["slots"]
    expect(hasValidMerritListing(merchant)).toBe(false)

    // Placeholders, giveaways, locked items, and underfunded buy orders do not qualify
    merchant.slots = {
        trade1: { name: "placeholder", price: 100, rid: "r1" },
        trade2: { giveaway: 10, name: "smoke", price: 100, q: 1, rid: "r2" },
        trade3: { l: "l", name: "smoke", price: 100, q: 1, rid: "r3" },
        trade4: { b: true, name: "smoke", price: 500, q: 1, rid: "r4" },
    } as Merchant["slots"]
    expect(hasValidMerritListing(merchant)).toBe(false)

    // Funded buy order qualifies
    merchant.gold = 500
    expect(hasValidMerritListing(merchant)).toBe(true)

    // Regular sell listing qualifies regardless of gold
    merchant.gold = 0
    merchant.slots = {
        trade1: { name: "smoke", price: 100, q: 1, rid: "r5" },
    } as Merchant["slots"]
    expect(hasValidMerritListing(merchant)).toBe(true)
})

test("respects character receipt and account cooldown in Merrit readiness", () => {
    const fixedNow = 1_700_000_000_000
    const merchant = makeMerchant()

    // No merrit data yet means we should check
    expect(isMerritCooldownReady(merchant, fixedNow)).toBe(true)

    // Character receipt within 58 minutes is not ready
    merchant.merrit = {
        last: {
            at: fixedNow - 57 * 60 * 1000,
            character: "mer",
            id: "r1",
            item: "marketparcel",
            name: "mer",
            quantity: 1,
            reason: "ok",
            shells: 0,
        },
        next_at: fixedNow + 3 * 60 * 1000,
        reasons: [],
        server_now: fixedNow,
    }
    expect(isMerritCooldownReady(merchant, fixedNow)).toBe(false)

    // Character receipt older than 58 minutes is ready
    merchant.merrit.last = {
        ...merchant.merrit.last,
        at: fixedNow - 59 * 60 * 1000,
    }
    expect(isMerritCooldownReady(merchant, fixedNow)).toBe(true)

    // Account-wide cooldown on another character blocks even when last is null
    merchant.merrit = {
        last: null,
        next_at: fixedNow + 30 * 60 * 1000,
        reasons: [{ code: "cooldown", remaining_ms: 30 * 60 * 1000 }],
        server_now: fixedNow,
    }
    expect(isMerritCooldownReady(merchant, fixedNow)).toBe(false)

    // Account-wide cooldown within the 2-minute settle lead is ready
    merchant.merrit.next_at = fixedNow + 90 * 1000
    expect(isMerritCooldownReady(merchant, fixedNow)).toBe(true)
})

test("enforces NPC and player clearances when selecting Merrit spots", () => {
    const merchant = makeMerchant()

    // Rejects spots within 42px of stationary NPC secondhands at (106, -47)
    expect(isMerritSpotClear(merchant, { map: "main", x: 106, y: -10 })).toBe(false)

    // Allows spots near citizen22 (0, 0) and moving NPC bean (74, -34)
    expect(isMerritSpotClear(merchant, { map: "main", x: 10, y: 10 })).toBe(true)
    expect(isMerritSpotClear(merchant, { map: "main", x: 74, y: 0 })).toBe(true)

    // Rejects spots within 22px of another player on main, ignores other maps
    merchant.players.set("otherMain", makeTestPlayer("otherMain", 150, 80, { map: "main" }))
    merchant.players.set("otherBank", makeTestPlayer("otherBank", 200, 80, { map: "bank" }))
    expect(isMerritSpotClear(merchant, { map: "main", x: 160, y: 80 })).toBe(false)
    expect(isMerritSpotClear(merchant, { map: "main", x: 200, y: 80 })).toBe(true)
})

test("skips Merrit on hardcore servers and when inventory has no parcel space", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    const canStandSpy = jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)
    try {
        const hardcore = setupMerritMerchant("mer_hardcore", fixedNow, {
            ...serverData,
            name: "HARDCORE",
        })
        await hardcore.strategy.loops.get("move")?.fn(hardcore.merchant)
        expect(hardcore.openStandSpy).not.toHaveBeenCalled()

        const fullBag = setupMerritMerchant("mer_fullbag", fixedNow)
        fullBag.merchant.esize = 0
        await fullBag.strategy.loops.get("move")?.fn(fullBag.merchant)
        expect(fullBag.openStandSpy).not.toHaveBeenCalled()
    } finally {
        canStandSpy.mockRestore()
        nowSpy.mockRestore()
    }
})

test("moves to main square before picking a spot when starting on another map", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    const canStandSpy = jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)
    try {
        const { merchant, moves, openStandSpy, strategy } = setupMerritMerchant("mer_travel", fixedNow)
        merchant.map = "bank"
        merchant.in = "bank"
        merchant.x = 0
        merchant.y = 0

        let arrivedOnMain = false
        jest.spyOn(merchant, "smartMove").mockImplementation(async (to) => {
            const target = to as IPosition
            moves.push(target)
            merchant.map = target.map ?? merchant.map
            merchant.in = target.in ?? merchant.in
            merchant.x = target.x
            merchant.y = target.y
            if (!arrivedOnMain && merchant.map === "main") {
                arrivedOnMain = true
                // Populate a nearby player once the merchant enters main
                merchant.players.set("blocker", makeTestPlayer("blocker", 120, 72))
            }
            return Promise.resolve(target)
        })

        openStandSpy.mockImplementation(async () => {
            merchant.stand = "stand0"
            merchant.merrit = {
                last: null,
                next_at: fixedNow + 1_800_000,
                reasons: [{ code: "cooldown", remaining_ms: 1_800_000 }],
                server_now: fixedNow,
            }
            return Promise.resolve()
        })

        await strategy.loops.get("move")?.fn(merchant)

        // First move goes to the main square before choosing a stand spot
        expect(moves[0]).toEqual(MERRIT_SQUARE_CENTER)
        expect(Math.hypot(moves[1].x - 120, moves[1].y - 72)).toBeGreaterThan(22)
        expect(openStandSpy).toHaveBeenCalledTimes(1)
    } finally {
        canStandSpy.mockRestore()
        nowSpy.mockRestore()
    }
})

test("lists items after opening stand and exits early if still unlisted", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    const canStandSpy = jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)
    try {
        const { closeStandSpy, merchant, openStandSpy, strategy } = setupMerritMerchant("mer_unlisted", fixedNow)
        merchant.slots = {} as Merchant["slots"]

        await strategy.loops.get("move")?.fn(merchant)

        expect(openStandSpy).toHaveBeenCalledTimes(1)
        expect(closeStandSpy).toHaveBeenCalledTimes(1)
        expect(merchant.stand).toBe(false)
    } finally {
        canStandSpy.mockRestore()
        nowSpy.mockRestore()
    }
})

test("relocates on stand_close and finishes once a new receipt arrives", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    const canStandSpy = jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)
    try {
        const { closeStandSpy, merchant, moves, openStandSpy, strategy } = setupMerritMerchant("mer_relocate", fixedNow)
        const oldReceipt = {
            at: fixedNow - 59 * 60 * 1000,
            character: "mer_relocate",
            id: "old_receipt",
            item: "marketparcel" as const,
            name: "mer_relocate",
            quantity: 1,
            reason: "ok",
            shells: 0,
        }
        merchant.merrit = {
            last: oldReceipt,
            next_at: fixedNow,
            reasons: [],
            server_now: fixedNow,
        }

        let openCount = 0
        openStandSpy.mockImplementation(async () => {
            openCount += 1
            merchant.stand = "stand0"
            if (openCount === 1) {
                merchant.merrit = {
                    last: oldReceipt,
                    next_at: fixedNow,
                    reasons: [{ code: "stand_close" as MerritReason["code"] }],
                    server_now: fixedNow,
                }
            } else {
                merchant.merrit = {
                    last: { ...oldReceipt, at: fixedNow, id: "new_receipt" },
                    next_at: fixedNow + 3_600_000,
                    reasons: [{ code: "cooldown" }],
                    server_now: fixedNow,
                }
            }
            return Promise.resolve()
        })

        await strategy.loops.get("move")?.fn(merchant)

        expect(openStandSpy).toHaveBeenCalledTimes(2)
        expect(closeStandSpy).toHaveBeenCalledTimes(2)
        expect(Math.hypot(moves[1].x - moves[0].x, moves[1].y - moves[0].y)).toBeGreaterThan(22)
    } finally {
        canStandSpy.mockRestore()
        nowSpy.mockRestore()
    }
})

test("aborts when status reports an account-wide cooldown", async () => {
    const fixedNow = 1_700_000_000_000
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow)
    const canStandSpy = jest.spyOn(Pathfinder, "canStand").mockReturnValue(true)
    try {
        const { closeStandSpy, merchant, openStandSpy, strategy } = setupMerritMerchant("mer_cooldown", fixedNow)
        openStandSpy.mockImplementation(async () => {
            merchant.stand = "stand0"
            merchant.merrit = {
                last: null,
                next_at: fixedNow + 20 * 60 * 1000,
                reasons: [{ code: "cooldown", remaining_ms: 20 * 60 * 1000 }],
                server_now: fixedNow,
            }
            return Promise.resolve()
        })

        await strategy.loops.get("move")?.fn(merchant)

        expect(openStandSpy).toHaveBeenCalledTimes(1)
        expect(closeStandSpy).toHaveBeenCalledTimes(1)
        expect(merchant.stand).toBe(false)
    } finally {
        canStandSpy.mockRestore()
        nowSpy.mockRestore()
    }
})

test("withdraws titled sell-configured items to compound", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.items = [{ name: "cscroll0", q: 10 }]
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "dexring", level: 0 },
                { name: "dexring", level: 0, p: "shiny" },
                { name: "dexring", level: 0, p: "glitched" },
                { name: "dexring", level: 0, p: "shiny" },
            ],
        },
    })
    const counts: ItemCounts = new Map([["dexring", new Map([[0, { q: 11, inventorySpaces: 11 }]])]])

    const slots = findBankSlotsToCompound(merchant, "dexring", 0, DEFAULT_ITEM_CONFIG.dexring, counts)

    expect(slots).toEqual([
        ["items0", 1],
        ["items0", 2],
        ["items0", 3],
    ])
})

test("ignores untitled inventory items when counting compound copies", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "dexring", level: 0, p: "shiny" },
                { name: "dexring", level: 0, p: "shiny" },
            ],
        },
    })
    const counts: ItemCounts = new Map([["dexring", new Map([[0, { q: 11, inventorySpaces: 11 }]])]])

    // An untitled +0 dexring in inventory must not count toward the 3 copies needed
    merchant.items = [
        { name: "cscroll0", q: 10 },
        { name: "dexring", level: 0 },
    ]
    expect(findBankSlotsToCompound(merchant, "dexring", 0, DEFAULT_ITEM_CONFIG.dexring, counts)).toEqual([])

    // A titled +0 dexring in inventory counts, so 2 more from bank complete the 3
    merchant.items = [
        { name: "cscroll0", q: 10 },
        { name: "dexring", level: 0, p: "shiny" },
    ]
    expect(findBankSlotsToCompound(merchant, "dexring", 0, DEFAULT_ITEM_CONFIG.dexring, counts)).toEqual([
        ["items0", 0],
        ["items0", 1],
    ])
})

test("skips uncompoundable items and withdraws multiple rednose sets", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 17
    merchant.esize = 15
    merchant.items = [
        { name: "cscroll0", q: 100 },
        { name: "cscroll1", q: 50 },
    ]
    // amuletofm +2 needs cscroll3 + offeringx, which the merchant cannot supply
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "amuletofm", level: 2 },
                { name: "amuletofm", level: 2 },
                { name: "amuletofm", level: 2 },
                { name: "rednose", level: 5, l: "l" },
                { name: "rednose", level: 5, l: "l" },
                { name: "rednose", level: 5, l: "l" },
                { name: "rednose", level: 4 },
                { name: "rednose", level: 2 },
                { name: "rednose", level: 2 },
                { name: "rednose", level: 2 },
                { name: "rednose", level: 2 },
                { name: "rednose", level: 1 },
                { name: "rednose", level: 1 },
                { name: "rednose", level: 1 },
                { name: "rednose", level: 1 },
            ],
            items1: [
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
            ],
        },
    })
    const counts: ItemCounts = new Map([
        ["amuletofm", new Map([[2, { q: 8, inventorySpaces: 8 }]])],
        [
            "rednose",
            new Map([
                [5, { q: 3, inventorySpaces: 3 }],
                [4, { q: 1, inventorySpaces: 1 }],
                [2, { q: 4, inventorySpaces: 4 }],
                [1, { q: 4, inventorySpaces: 4 }],
                [0, { q: 9, inventorySpaces: 9 }],
            ]),
        ],
    ])

    const slots = planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts)

    // With 15 free slots (leaving >=1 empty), withdraws 9x +0 and 3x +1 (lowest level first) in pack order
    expect(slots).toEqual([
        ["items0", 11],
        ["items0", 12],
        ["items0", 13],
        ["items1", 0],
        ["items1", 1],
        ["items1", 2],
        ["items1", 3],
        ["items1", 4],
        ["items1", 5],
        ["items1", 6],
        ["items1", 7],
        ["items1", 8],
    ])
})

test("reserves consumables for triples already in inventory", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 20
    merchant.esize = 15
    // Only 1 unlocked offeringp is available and it is already needed by the 3x rednose +3 in inventory
    merchant.items = [
        { name: "cscroll1", q: 10 },
        { name: "offeringp", q: 1 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
    ]
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
            ],
        },
    })
    const counts: ItemCounts = new Map([["rednose", new Map([[3, { q: 12, inventorySpaces: 12 }]])]])
    const reserved = new Map<ItemName, number>()

    const slots = planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts, reserved)

    expect(slots).toEqual([])
    expect(reserved.get("offeringp")).toBe(1)
})

test("keeps uncompoundable inventory triples in higher-level counts", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 20
    merchant.esize = 15
    // Without offeringp, the 3x rednose +3 in inventory cannot compound and must still count toward numToKeep
    merchant.items = [
        { name: "cscroll0", q: 10 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
    ]
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "rednose", level: 4 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
            ],
        },
    })
    const counts: ItemCounts = new Map([
        [
            "rednose",
            new Map([
                [4, { q: 1, inventorySpaces: 1 }],
                [3, { q: 3, inventorySpaces: 3 }],
                [0, { q: 3, inventorySpaces: 3 }],
            ]),
        ],
    ])

    const slots = planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts)

    expect(slots).toEqual([
        ["items0", 1],
        ["items0", 2],
        ["items0", 3],
    ])
})

test("stops reserving inventory triples at numToKeep", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 20
    merchant.esize = 12
    // 6 copies in inventory out of 7 total at +3: only 1 triple can compound before hitting numToKeep (6)
    merchant.items = [
        { name: "cscroll0", q: 10 },
        { name: "cscroll1", q: 10 },
        { name: "offeringp", q: 5 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
        { name: "rednose", level: 3 },
    ]
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "rednose", level: 3 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
                { name: "rednose", level: 0 },
            ],
        },
    })
    const counts: ItemCounts = new Map([
        [
            "rednose",
            new Map([
                [3, { q: 7, inventorySpaces: 7 }],
                [0, { q: 3, inventorySpaces: 3 }],
            ]),
        ],
    ])
    const reserved = new Map<ItemName, number>()

    const slots = planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts, reserved)

    expect(reserved.get("offeringp")).toBe(1)
    expect(slots).toEqual([
        ["items0", 1],
        ["items0", 2],
        ["items0", 3],
    ])
})

test("leaves two empty slots when both scroll and offering must be bought", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.gold = 100_000_000
    merchant.isize = 10
    // rednose +4 needs cscroll2 + offering, neither currently in inventory
    merchant.items = []
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "rednose", level: 4 },
                { name: "rednose", level: 4 },
                { name: "rednose", level: 4 },
            ],
        },
    })
    const counts: ItemCounts = new Map([["rednose", new Map([[4, { q: 10, inventorySpaces: 10 }]])]])

    merchant.esize = 4
    expect(planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts)).toEqual([])

    merchant.esize = 5
    expect(planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts)).toEqual([
        ["items0", 0],
        ["items0", 1],
        ["items0", 2],
    ])
})

test("matches missing-level bank copies with level-zero compounds", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 10
    merchant.esize = 8
    merchant.items = [{ name: "cscroll0", q: 10 }]
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [{ name: "rednose" }, { name: "rednose", level: 0 }, { name: "rednose", level: 0 }],
        },
    })
    const counts: ItemCounts = new Map([
        [
            "rednose",
            new Map<number | undefined, { q: number; inventorySpaces: number }>([
                [undefined, { q: 1, inventorySpaces: 1 }],
                [0, { q: 6, inventorySpaces: 6 }],
            ]),
        ],
    ])

    const slots = planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts)

    expect(slots).toEqual([
        ["items0", 0],
        ["items0", 1],
        ["items0", 2],
    ])
})

test("caps compound withdrawals by unlocked non-buyable consumables", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 20
    merchant.esize = 17
    // rednose +3 needs cscroll1 + offeringp; locked offeringp must not be counted
    merchant.items = [
        { name: "cscroll1", q: 10 },
        { name: "offeringp", q: 1 },
        { name: "offeringp", q: 5, l: "l" },
    ]
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
                { name: "rednose", level: 3 },
            ],
        },
    })
    const counts: ItemCounts = new Map([["rednose", new Map([[3, { q: 15, inventorySpaces: 15 }]])]])

    const slots = planBankCompounds(merchant, DEFAULT_ITEM_CONFIG, counts)

    expect(slots).toEqual([
        ["items0", 0],
        ["items0", 1],
        ["items0", 2],
    ])
})

test("skips upgradables needing unavailable offeringx or scroll3", () => {
    const merchant = makeMerchant()
    merchant.map = "bank"
    merchant.isize = 10
    merchant.esize = 8
    merchant.gold = 10_000_000
    merchant.items = [{ name: "scroll0", q: 10 }]
    // horsecapeg +10 needs scroll3 + offeringx; broom +0 uses scroll0 and stops at numToKeep (4)
    Object.defineProperty(merchant, "bank", {
        configurable: true,
        value: {
            gold: 0,
            items0: [
                { name: "horsecapeg", level: 10 },
                { name: "broom", level: 0 },
                { name: "broom", level: 0 },
            ],
        },
    })
    const counts: ItemCounts = new Map([
        ["horsecapeg", new Map([[10, { q: 10, inventorySpaces: 10 }]])],
        ["broom", new Map([[0, { q: 5, inventorySpaces: 5 }]])],
    ])

    const slots = planBankUpgrades(merchant, DEFAULT_ITEM_CONFIG, counts)

    expect(slots).toEqual([["items0", 1]])
})
