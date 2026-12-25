// Potency: each worn Eternal End Shulker piece gives one level. A level adds 5% spell damage
// and 10% spell effect duration. Bedrock Reimagined shows it on the armour and applies the same
// rule to its own spells, so keep the two in step.
const PIECES = [
    ["Head", "panascais_end:shulker_helmet"],
    ["Chest", "panascais_end:shulker_chestplate"],
    ["Legs", "panascais_end:shulker_leggings"],
    ["Feet", "panascais_end:shulker_boots"]
];

export function potencyLevel(caster) {
    try {
        if (caster?.typeId !== "minecraft:player") return 0;
        const worn = caster.getComponent("minecraft:equippable");
        return PIECES.filter(([slot, id]) => worn.getEquipment(slot)?.typeId === id).length;
    } catch {
        return 0; // the caster left before a delayed effect landed
    }
}

export const spellDamage = (caster, damage) => damage * (1 + potencyLevel(caster) * 0.05);
// Ticks, scoreboard counters and pulse counts.
export const spellTicks = (caster, ticks) => Math.round(ticks * (1 + potencyLevel(caster) * 0.1));
export const spellSeconds = (caster, seconds) => seconds * (1 + potencyLevel(caster) * 0.1);
