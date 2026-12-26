// Requiem armour: no Unbreaking or Mending, and a worn-out piece degrades instead of breaking.
// Its armour values, toughness, tooltip and Dominion are applied by Bedrock Reimagined.
import { world, system, ItemStack } from "@minecraft/server";
import { SLOTS, isRequiem, degradedId, stripBlocked, usesLeft, degradedRecord } from "./requiemRules.js";

const equipmentOf = player => player.getComponent("minecraft:equippable");
const containerOf = player => player.getComponent("minecraft:inventory")?.container;

function clean(player) {
    const gear = equipmentOf(player), bag = containerOf(player);
    let stripped = false;
    for (const [slot] of SLOTS) {
        const item = gear?.getEquipment(slot);
        if (!isRequiem(item) || !stripBlocked(item)) continue;
        gear.setEquipment(slot, item);
        stripped = true;
    }
    for (let i = 0; bag && i < bag.size; i++) {
        const item = bag.getItem(i);
        if (!isRequiem(item) || !stripBlocked(item)) continue;
        bag.setItem(i, item);
        stripped = true;
    }
    if (!stripped) return;
    player.sendMessage("§cRequiem armour cannot hold Unbreaking or Mending.");
    player.playSound("random.fizz");
}

world.afterEvents.playerInventoryItemChange.subscribe(({ player }) => {
    if (player.isValid) clean(player);
}, { includeTags: ["mm:requiem_armour"] });

function degrade(item) {
    const result = new ItemStack(degradedId(item.typeId), 1);
    const { kept, special, lore } = degradedRecord(item);
    // Read back by the Hymn of Renewal (requiemRestore.js).
    result.setDynamicProperty("mm:enchantments", JSON.stringify(kept));
    if (special.length) result.setDynamicProperty("mm:special_lore", JSON.stringify(special));
    if (item.nameTag) result.nameTag = item.nameTag;
    result.setLore(lore);
    return result;
}

function give(player, item, place) {
    const left = player.isValid && player.getComponent("minecraft:health")?.currentValue > 0
        ? containerOf(player)?.addItem(item) : item;
    if (left) place.dimension.spawnItem(left, place.location);
    if (!player.isValid) return;
    place.dimension.playSound("item.demon_armour.break", place.location);
    player.sendMessage({ rawtext: [{ text: "§cYour " }, { translate: `item.${item.typeId.replace("degraded_requiem_", "demon_")}` }, { text: " has degraded." }] });
}

function count(player, id) {
    let total = 0;
    const bag = containerOf(player);
    for (let i = 0; bag && i < bag.size; i++) if (bag.getItem(i)?.typeId === id) total++;
    if (player.getComponent("minecraft:cursor_inventory")?.item?.typeId === id) total++;
    return total;
}

const checking = new Set();
const nearlyBroken = 200; // more uses than one hit can take

function settle(player, worn, place) {
    checking.delete(player.id);
    const gear = player.isValid ? equipmentOf(player) : undefined;
    if (!gear) return;
    const alive = player.getComponent("minecraft:health")?.currentValue > 0;
    for (const { slot, item, left, spares } of worn) {
        const now = gear.getEquipment(slot);
        if (isRequiem(now)) {
            if (usesLeft(now) > 1) continue;
            gear.setEquipment(slot, undefined);
            give(player, degrade(now), place);
        } else if (!now && left <= nearlyBroken) {
            // The game broke it. Make sure it was not taken off or dropped on death instead.
            if (count(player, item.typeId) > spares) continue;
            if (!alive && place.dimension.getEntities({ type: "minecraft:item", location: place.location, maxDistance: 12 })
                .some(drop => drop.getComponent("minecraft:item")?.itemStack.typeId === item.typeId)) continue;
            give(player, degrade(item), place);
        }
    }
}

world.beforeEvents.entityHurt.subscribe(({ hurtEntity: player }) => {
    if (checking.has(player.id)) return;
    const gear = equipmentOf(player), worn = [];
    for (const [slot] of SLOTS) {
        const item = gear?.getEquipment(slot);
        if (!isRequiem(item)) continue;
        const left = usesLeft(item);
        if (left <= nearlyBroken) worn.push({ slot, item, left, spares: count(player, item.typeId) });
    }
    if (!worn.length) return;
    checking.add(player.id);
    const place = { dimension: player.dimension, location: { ...player.location } };
    system.run(() => settle(player, worn, place));
}, { entityFilter: { type: "minecraft:player" } });

// Worlds from before 1.0.34 can hold bound pieces, locked onto the player. Free them once.
function unbind(player) {
    const gear = equipmentOf(player);
    for (const [slot] of SLOTS) {
        const old = gear?.getEquipment(slot);
        if (!old?.typeId.startsWith("mm:bound_demon_")) continue;
        const item = new ItemStack(old.typeId.replace("bound_", ""), 1);
        for (const id of old.getDynamicPropertyIds()) item.setDynamicProperty(id, old.getDynamicProperty(id));
        const name = old.nameTag?.replace(/^§v/, "").replace(/§r$/, "");
        if (name) item.nameTag = name;
        const list = old.getComponent("minecraft:enchantable")?.getEnchantments() ?? [];
        if (list.length) item.getComponent("minecraft:enchantable").addEnchantments(list);
        stripBlocked(item);
        item.getComponent("minecraft:durability").damage = Math.min(old.getComponent("minecraft:durability").damage, 660);
        gear.setEquipment(slot, item);
    }
    player.removeTag("mm:demon_armour");
}

world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
    if (initialSpawn) unbind(player);
    clean(player);
});
world.afterEvents.playerLeave.subscribe(({ playerId }) => checking.delete(playerId));
