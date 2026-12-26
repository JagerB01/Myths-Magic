// Requiem armour rules without Script API imports. Requiem keeps the old mm:demon_* item IDs so
// pieces already in a world carry over.
export const SLOTS = [["Head", "helmet"], ["Chest", "chestplate"], ["Legs", "leggings"], ["Feet", "boots"]];
const BLOCKED = ["unbreaking", "mending"];
const NUMERALS = ["", "I", "II", "III", "IV", "V"];

export const isRequiem = item => /^mm:demon_(?:helmet|chestplate|leggings|boots)$/.test(item?.typeId ?? "");
export const degradedId = id => id.replace("mm:demon_", "mm:degraded_requiem_");
export const isDegraded = item => /^mm:degraded_requiem_(?:helmet|chestplate|leggings|boots)$/.test(item?.typeId ?? "");
export const restoredId = id => id.replace("mm:degraded_requiem_", "mm:demon_");

// Dominion adds 15% melee, ranged and magic damage per worn piece. Bedrock Reimagined applies it,
// so keep the number in step with it.
export function dominionBonus(player) {
    try {
        if (player?.typeId !== "minecraft:player") return 1;
        const worn = player.getComponent("minecraft:equippable");
        return 1 + 0.15 * SLOTS.filter(([slot, piece]) => worn.getEquipment(slot)?.typeId === "mm:demon_" + piece).length;
    } catch {
        return 1; // the caster left before a delayed spell landed
    }
}

// BR raises every hit credited to the wearer except explosions, which it cannot tell apart from TNT.
// Spell blasts are raised here instead.
export const blastDamage = (attacker, target, cause, damage) =>
    cause === "entityExplosion" && target !== attacker ? damage * dominionBonus(attacker) : damage;

export function usesLeft(item) {
    const wear = item.getComponent("minecraft:durability");
    return wear.maxDurability - wear.damage;
}

// Removes Unbreaking and Mending, including MineScape's gold Unbreaking line. True if it changed the item.
export function stripBlocked(item) {
    const book = item.getComponent("minecraft:enchantable");
    let changed = false;
    for (const id of BLOCKED) {
        if (!book?.hasEnchantment(id)) continue;
        book.removeEnchantment(id);
        changed = true;
    }
    const lore = item.getLore(), kept = lore.filter(line => !/^(?:§.)*(?:Unbreaking|Mending)\b/.test(line));
    if (kept.length !== lore.length) {
        item.setLore(kept);
        changed = true;
    }
    return changed;
}

// What a degraded piece remembers, and the lines it shows. It carries no real enchantments,
// because the game's purple glint would hide its red one.
export function degradedRecord(item) {
    const kept = (item.getComponent("minecraft:enchantable")?.getEnchantments() ?? [])
        .map(({ type, level }) => ({ id: type.id.replace("minecraft:", ""), level }))
        .filter(({ id }) => !BLOCKED.includes(id));
    const special = item.getLore().filter(line => /^(?:§r)?§6/.test(line) && !line.includes("Ancient Bark"));
    const names = kept.map(({ id, level }) => {
        const name = id.split("_").map(word => word[0].toUpperCase() + word.slice(1)).join(" ");
        return `§r§7${name} ${NUMERALS[level] ?? level}`;
    });
    return { kept, special, lore: ["§r§cToo damaged to wear", ...names, ...special].slice(0, 20) };
}
