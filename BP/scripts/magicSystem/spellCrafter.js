// The Spellcrafter block.
import { system, world } from "@minecraft/server";
import { openWorkbench } from "./brCrafter.js";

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
});

world.afterEvents.dataDrivenEntityTrigger.subscribe(({ eventId, entity }) => {
    if (eventId === "mm:kill" && entity?.isValid && entity.typeId === orb) entity.remove();
});
