// Tells MineScape when a player finishes something worth skill XP. MineScape holds the XP values.
// action: "scroll_craft" or "spell_upgrade" (id = blank scroll used) or "booze_bottle" (id = potion taken).
import { system } from "@minecraft/server";

export function reportSkill(player, action, id) {
    if (player.getGameMode() === "Creative") return;
    system.sendScriptEvent("mm:skill_action", JSON.stringify({ playerId: player.id, action, id }));
}
