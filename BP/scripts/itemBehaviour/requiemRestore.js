// Hymn of Renewal: fully repairs one Requiem piece, or brings a degraded one back with what it remembers.
import { system, ItemStack, EnchantmentType } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { SLOTS, isRequiem, isDegraded, restoredId, stripBlocked, usesLeft } from "./requiemRules.js";

const HYMN = "mm:hymn_of_renewal";
const equipmentOf = player => player.getComponent("minecraft:equippable");
const containerOf = player => player.getComponent("minecraft:inventory")?.container;

const needsHymn = item => isDegraded(item) || isRequiem(item) && item.getComponent("minecraft:durability").damage > 0;

// Every place a piece can be mended in: worn first, then carried.
function places(player) {
    const gear = equipmentOf(player), bag = containerOf(player);
    const all = SLOTS.map(([slot]) => ({ get: () => gear?.getEquipment(slot), set: item => gear.setEquipment(slot, item) }));
    for (let i = 0; bag && i < bag.size; i++) all.push({ get: () => bag.getItem(i), set: item => bag.setItem(i, item) });
    return all;
}

function remembered(item, key) {
    try {
        const list = JSON.parse(item.getDynamicProperty(key) ?? "[]");
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

export function renewed(item) {
    if (isRequiem(item)) {
        item.getComponent("minecraft:durability").damage = 0;
        return item;
    }
    const result = new ItemStack(restoredId(item.typeId), 1);
    const book = result.getComponent("minecraft:enchantable");
    for (const { id, level } of remembered(item, "mm:enchantments")) {
        try {
            book.addEnchantment({ type: new EnchantmentType(id), level });
        } catch (error) {
            console.warn(`Requiem: could not restore ${id} ${level}: ${error}`);
        }
    }
    if (item.nameTag) result.nameTag = item.nameTag;
    const special = remembered(item, "mm:special_lore");
    if (special.length) result.setLore(special);
    stripBlocked(result);
    return result;
}

function takeHymn(player) {
    const bag = containerOf(player);
    const slots = [player.selectedSlotIndex, ...Array(bag.size).keys()];
    const slot = slots.find(i => bag.getItem(i)?.typeId === HYMN);
    if (slot === undefined) return false;
    if (player.getGameMode() === "Creative") return true;
    const hymn = bag.getItem(slot);
    if (hymn.amount > 1) {
        hymn.amount--;
        bag.setItem(slot, hymn);
    } else bag.setItem(slot, undefined);
    return true;
}

const refuse = (player, text) => {
    player.sendMessage("§c" + text);
    player.playSound("note.bass");
};

const nameKey = item => `item.${isDegraded(item) ? restoredId(item.typeId) : item.typeId}`;
const state = item => isDegraded(item) ? "Degraded" : `${usesLeft(item)} / ${item.getComponent("minecraft:durability").maxDurability}`;

export async function openHymn(player) {
    const choices = places(player).map(place => ({ place, item: place.get() })).filter(({ item }) => needsHymn(item));
    if (!choices.length) return refuse(player, "You have no damaged Requiem armour.");
    const form = new ActionFormData().title("Hymn of Renewal").body("Fully repairs one piece and uses up the Hymn.\n\n");
    for (const { item } of choices) form.button({ rawtext: [{ translate: nameKey(item) }, { text: `\n${state(item)}` }] });
    const { canceled, selection } = await form.show(player);
    if (canceled || !player.isValid) return;
    const { place, item } = choices[selection];
    // The inventory can change while the menu is open, so look again before touching anything.
    const now = place.get();
    if (now?.typeId !== item.typeId || !needsHymn(now)) return refuse(player, "That piece is no longer there.");
    const result = renewed(now);
    if (!takeHymn(player)) return refuse(player, "You no longer have a Hymn of Renewal.");
    place.set(result);
    player.playSound("block.enchanting_table.use");
    player.sendMessage({ rawtext: [{ text: "§aYour " }, { translate: `item.${result.typeId}` }, { text: " is whole again." }] });
}

system.beforeEvents.startup.subscribe(({ itemComponentRegistry }) => {
    itemComponentRegistry.registerCustomComponent(HYMN, {
        onUse({ source }) {
            system.run(() => openHymn(source).catch(error => console.warn(`Hymn of Renewal: ${error}`)));
        }
    });
});
