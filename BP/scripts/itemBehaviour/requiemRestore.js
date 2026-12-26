// Hymn of Renewal: placed in Bedrock Reimagined's Magical Anvil with a Requiem piece, it fully repairs
// the piece, or brings a degraded one back with what it remembers. This pack does the work because only
// the pack that wrote an item's dynamic properties can read them.
import { system, world, ItemStack, EnchantmentType } from "@minecraft/server";
import { isRequiem, isDegraded, restoredId, stripBlocked } from "./requiemRules.js";

const HYMN = "mm:hymn_of_renewal";
const ANVIL = "5fs_br:magical_anvil_entity";
const OUTPUT = 2; // inputs are 0 and 1, either way round

const needsHymn = item => isDegraded(item) || isRequiem(item) && item.getComponent("minecraft:durability").damage > 0;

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

// Works like the anvil's own Ancient Bark repair: waits while the output is full, then uses both inputs up.
export function mend(container) {
    if (container.getItem(OUTPUT)) return false;
    const inputs = [container.getItem(0), container.getItem(1)];
    const hymnSlot = inputs.findIndex(item => item?.typeId === HYMN);
    if (hymnSlot < 0 || !needsHymn(inputs[1 - hymnSlot])) return false;
    const hymn = inputs[hymnSlot];
    container.setItem(OUTPUT, renewed(inputs[1 - hymnSlot]));
    container.setItem(1 - hymnSlot, undefined);
    if (hymn.amount > 1) {
        hymn.amount--;
        container.setItem(hymnSlot, hymn);
    } else container.setItem(hymnSlot, undefined);
    return true;
}

let warned = false; // say it once, not twice a second

// Only anvils within reach of a player are looked at.
system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        try {
            for (const anvil of player.dimension.getEntities({ type: ANVIL, location: player.location, maxDistance: 8 })) {
                const container = anvil.getComponent("minecraft:inventory")?.container;
                if (container && mend(container)) anvil.dimension.playSound("random.anvil_use", anvil.location);
            }
        } catch (error) {
            if (!warned && player.isValid) console.warn(`Hymn of Renewal: ${error}`);
            warned = true;
        }
    }
}, 10);
