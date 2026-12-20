import { world } from "@minecraft/server";

const pieces = ["helmet", "chestplate", "leggings", "boots"].map(part => "mm:awakened_azsilva_" + part);
const property = "mm:azsilva_source";
const session = Math.random().toString(36).slice(2);
let serial = 0;
const sources = new Map();

// Creative can equip a copy without changing the source slot. Give each
// inventory piece its own identity before either hotbar or inventory use.
// Never infer a move from the item ID alone, even with only one spare.
function track(player, container, index) {
    const item = container.getItem(index);
    if (!pieces.includes(item?.typeId) || item.amount !== 1 || item.lockMode !== "none") return;
    let slots = sources.get(player.id);
    if (!slots) {
        slots = new Map();
        sources.set(player.id, slots);
    }
    if (slots.get(item.getDynamicProperty(property)) === index) return;
    for (const [key, slot] of slots) {
        if (slot === index) slots.delete(key);
    }
    const key = session + ":" + ++serial;
    slots.set(key, index);
    try {
        container.getSlot(index).setDynamicProperty(property, key);
    } catch (error) {
        slots.delete(key);
        console.warn("Could not mark an Awakened Azsilva inventory piece", error);
    }
}

function initialise(player) {
    sources.delete(player.id);
    if (!player.isValid || player.getGameMode() !== "Creative") return;
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (!inventory) return;
    for (let i = 0; i < inventory.size; i++) track(player, inventory, i);
}

export function installAzsilvaEquip() {
    world.afterEvents.worldLoad.subscribe(() => world.getAllPlayers().forEach(initialise));
    world.afterEvents.playerSpawn.subscribe(({ player }) => initialise(player));
    world.afterEvents.playerGameModeChange.subscribe(({ player }) => initialise(player));
    world.afterEvents.playerLeave.subscribe(({ playerId }) => sources.delete(playerId));
    world.afterEvents.playerInventoryItemChange.subscribe(({ player, itemStack, slot, inventoryType }) => {
        if (!pieces.includes(itemStack?.typeId) || player.getGameMode() !== "Creative") return;
        const inventory = player.getComponent("minecraft:inventory")?.container;
        if (!inventory) return;
        // Main-inventory indices can be relative to the end of the hotbar.
        if (slot >= 0 && slot < inventory.size) track(player, inventory, slot);
        if (inventoryType === "Inventory" && slot >= 0 && slot + 9 < inventory.size)
            track(player, inventory, slot + 9);
    }, { includeItems: pieces });
}

function details(item) {
    const enchants = item.getComponent("minecraft:enchantable")?.getEnchantments() ?? [];
    return JSON.stringify([
        item.nameTag, item.keepOnDeath, item.getComponent("minecraft:durability")?.damage,
        item.getCanDestroy(), item.getCanPlaceOn(), item.getRawLore(),
        enchants.map(e => [e.type.id, e.level]).sort(),
        item.getDynamicPropertyIds().sort().map(id => [id, item.getDynamicProperty(id)])
    ]);
}

// Use the live equipment reads from the five-tick mana pass. A successful
// native move/swap, a catalogue item or an unrecognised copy needs no write.
export function finishAzsilvaEquip(player, ...armour) {
    const slots = sources.get(player.id);
    if (!slots?.size || player.getGameMode() !== "Creative") return;
    for (const [i, worn] of armour.entries()) {
        if (worn?.typeId !== pieces[i] || worn.amount !== 1 || worn.lockMode !== "none") continue;
        const key = worn.getDynamicProperty(property);
        const index = slots.get(key);
        if (index === undefined) continue;
        slots.delete(key);
        try {
            finishMove(player, worn, key, index);
        } catch (error) {
            // An invalidated inventory must not interrupt mana regeneration.
            console.warn("Could not finish an Awakened Azsilva equip", error);
        }
    }
    if (!slots.size) sources.delete(player.id);
}

function finishMove(player, worn, key, index) {
    const inventory = player.getComponent("minecraft:inventory")?.container;
    const source = inventory?.getItem(index);
    if (source?.typeId !== worn.typeId || source.amount !== 1 || source.lockMode !== "none" ||
        source.getDynamicProperty(property) !== key) return;
    if (details(source) === details(worn)) inventory.setItem(index, undefined);
    else track(player, inventory, index);
}
