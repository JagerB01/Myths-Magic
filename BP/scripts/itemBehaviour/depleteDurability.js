import { bridgeMagicDisplay } from "../bridge_display.js";
import {
    world,
    system
} from "@minecraft/server";

system.beforeEvents.startup.subscribe((event) => {
    event.itemComponentRegistry.registerCustomComponent("mm:deplete_durability", {
        onBeforeDurabilityDamage(e) {
            if (e.durabilityDamage == 2) e.durabilityDamage -= 1
            const enchantable = e.itemStack.getComponent("enchantable")
            if (enchantable) {
                var chance = 1
                const unbreaking = enchantable.getEnchantment("unbreaking")
                if (unbreaking) {
                    chance = 1 / (unbreaking.level + 1)
                }
                if (Math.random() > chance) e.durabilityDamage = 0;
            }
        },
        onMineBlock(e, p) {
            const tagToBreak = p.params.tag
            var item = e.itemStack;
            const player = e.source
            if (player.getGameMode() == "Creative") return;
            const equipment = player.getComponent("minecraft:equippable")
            const block = e.minedBlockPermutation;
            var chance = 1
            const enchantable = item.getComponent("enchantable")
            if (enchantable) {

                const unbreaking = enchantable.getEnchantment("unbreaking")
                if (unbreaking) {
                    chance = 1 / (unbreaking.level + 1)
                }
                if (Math.random() > chance) return;
            }
            var duraDamage = 0

            if (block.hasTag(tagToBreak)) {
                duraDamage = 1
            } else {
                duraDamage = 2
            }
            const durability = item.getComponent("minecraft:durability")
            if (!durability) return;

            if (durability.damage + duraDamage < durability.maxDurability) {
                durability.damage += duraDamage;
                equipment.setEquipment("Mainhand", item)
            } else {
                equipment.setEquipment("Mainhand", undefined)
                source.dimension.playSound("random.break", source.location, { volume: 1, pitch: 1 })

            }

        }
    })
})


system.runInterval(() => {
    const players = world.getAllPlayers();
    for (const player of players) {
        if (player.hasTag("dungeons:debug_durability")) {
            const equip = player.getComponent("equippable")
            const held = equip.getEquipment("Mainhand")
            if (!held) continue;
            const durability = held.getComponent("durability")
            if (!durability) continue;
            bridgeMagicDisplay(player, "aux", `${durability.maxDurability - durability.damage} / ${durability.maxDurability}`);
        }
    }
});