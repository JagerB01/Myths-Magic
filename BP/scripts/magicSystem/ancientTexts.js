// Spell recipes no longer need unlocking. Old Ancient Texts turn into a blank Enchanted Scroll.
import { system, ItemStack } from "@minecraft/server";

system.beforeEvents.startup.subscribe(({ itemComponentRegistry: registry }) => {
    registry.registerCustomComponent("mm:ancient_texts", {
        onUse({ source }) {
            source.getComponent("minecraft:equippable").setEquipment("Mainhand", new ItemStack("5fs_br:enchanted_scroll", 1));
            source.dimension.spawnParticle("minecraft:witchspell_emitter", source.location);
            source.playSound("block.enchanting_table.use", { pitch: 0.5 });
        }
    });
});
