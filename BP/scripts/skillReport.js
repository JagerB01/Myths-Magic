// Tells MineScape when a player finishes something worth skill XP. MineScape holds the XP values.
// action: "scroll_craft" or "spell_upgrade" (id = blank scroll used) or "booze_bottle" (id = potion taken).
import { system } from "@minecraft/server";

export function reportSkill(player, action, id) {
    if (player.getGameMode() === "Creative") return;
    system.sendScriptEvent("mm:skill_action", JSON.stringify({ playerId: player.id, action, id }));
}

// MineScape's Magic skill: a successful cast and the mana it really cost.
export function reportCast(player, spell, mana) {
    if (player.getGameMode() === "Creative") return;
    system.sendScriptEvent("msfm:magic_cast", JSON.stringify({ playerId: player.id, id: spell, mana: Math.round(mana * 100) / 100 }));
}

// Spells that drain mana while they last report about once a second.
const drained = new Map();
export function reportDrain(player, spell, mana) {
    const key = player.id + spell, waiting = drained.get(key);
    if (waiting) {
        waiting.mana += mana;
        return;
    }
    const entry = { mana };
    drained.set(key, entry);
    system.runTimeout(() => {
        drained.delete(key);
        if (player.isValid && entry.mana > 0) reportCast(player, spell, entry.mana);
    }, 20);
}

// MineScape sets this tag at Magic level 47: a 25% chance for a book to keep its runes.
export function runicThrift(player) {
    if (!player.hasTag("minescape:runic_thrift") || Math.random() >= 0.25) return false;
    system.sendScriptEvent("msfm:magic_cast", JSON.stringify({ playerId: player.id, thrift: true }));
    return true;
}

// Marks damage as a spell's. Every pack can see a tag while the hurt event runs, which a script
// event could not promise.
export function spellStrike(caster, hit) {
    const tagged = caster.typeId === "minecraft:player" && caster.addTag("minescape:spell");
    try {
        return hit();
    } finally {
        if (tagged && caster.isValid) caster.removeTag("minescape:spell");
    }
}
