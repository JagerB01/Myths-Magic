// Blocks that open the Spellcrafter menu.
import { system, world } from "@minecraft/server";
import { openWorkbench } from "./brCrafter.js";

function fail(player, block, message) {
    player.sendMessage({ translate: message });
    block.dimension.playSound("block.spellcrafter.fail", block.location, { volume: 1, pitch: 1 });
}

// Recharges a Reforged Spellcrafter from the hand.
function recharge(player, block, item) {
    block.setPermutation(block.permutation.withState("mm:power", 1));
    block.dimension.spawnParticle("mm:mage_spellcrafter_fuel", block.center());
    block.dimension.playSound("block.spellcrafter.fail", block.location, { volume: 1, pitch: 2 });
    if (player.getGameMode() === "Creative") return;
    if (item.amount > 1) item.amount -= 1;
    else item = undefined;
    player.getComponent("minecraft:equippable").setEquipment("Mainhand", item);
    player.dimension.playSound("random.glass", player.location, { pitch: 1 });
    player.dimension.spawnParticle("mm:sparkling_crystal_destroyed", player.location);
}

const orb = "mm:orb_ponderer_orb";
function ensureOrb(block) {
    if (block.dimension.getEntitiesAtBlockLocation(block.center()).some(entity => entity.typeId === orb)) return;
    block.dimension.spawnEntity(orb, block.bottomCenter());
}

system.beforeEvents.startup.subscribe(({ blockComponentRegistry: registry }) => {
    // The Spellcrafter players build. It keeps the Orb Ponderer's block ID so placed ones become Spellcrafters.
    registry.registerCustomComponent("mm:orb_ponderer", {
        onPlayerInteract({ player, block }) {
            if (!player) return;
            openWorkbench(player, block);
        },
        onPlace: ({ block }) => ensureOrb(block),
        onTick({ block }) {
            const center = block.center();
            block.dimension.spawnParticle("mm:orb_ponderer", { x: center.x, y: center.y + 0.6, z: center.z });
            // Clears the in-use state left behind by the old enchanting menu.
            if (block.permutation.getState("mm:in_use")) block.setPermutation(block.permutation.withState("mm:in_use", false));
            ensureOrb(block);
        }
    });

    // Spellcrafters from Sparkling Towers and Reforged ones placed before 1.0.23. Both still run on charges.
    registry.registerCustomComponent("mm:spellcrafter", {
        onPlayerInteract({ player, block }) {
            if (!player) return;
            if (block.permutation.getState("mm:power") > 0) return openWorkbench(player, block);
            if (block.typeId === "mm:spellcrafter") return fail(player, block, "spellcrafter.out_of_power");
            const item = player.getComponent("minecraft:equippable").getEquipment("Mainhand");
            if (!item?.hasTag("mm:can_recharge_reforged_spellcrafter")) return fail(player, block, "reforged_spellcrafter.out_of_power");
            recharge(player, block, item);
        }
    });

    // Spell Managers placed before 1.0.23 keep their free features.
    registry.registerCustomComponent("mm:spell_manager", {
        onPlayerInteract({ player, block }) {
            if (player) openWorkbench(player, block, true);
        }
    });

    registry.registerCustomComponent("mm:scroll_crafter", {
        onPlayerInteract({ player, block }) {
            if (!player) return;
            player.sendMessage("§7§oSpell scrolls are now crafted at the Rune Table.");
            block.dimension.playSound("close.bamboo_wood_trapdoor", block.location, { volume: 1, pitch: 0.5 });
        }
    });
});

world.afterEvents.dataDrivenEntityTrigger.subscribe(({ eventId, entity }) => {
    if (eventId === "mm:kill" && entity?.isValid && entity.typeId === orb) entity.remove();
});
