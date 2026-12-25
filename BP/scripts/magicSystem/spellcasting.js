// Spell books and scrolls. All casting rules are in brMagic.js; staffs are in itemBehaviour/magicStaff.js.
import { system } from "@minecraft/server";
import { brSpellOn, castBrSpell } from "./brMagic.js";

function useCaster({ source, itemStack }) {
    if (source.getDynamicProperty("mm:altered") == true) {
        source.runCommand("camerashake add @s 0.25 0.25");
        source.playSound("item.spellbook.disabled");
        return;
    }
    const held = brSpellOn(itemStack);
    if (!held) {
        source.playSound("item.spellbook.fail");
        source.sendMessage("§7§oIt is empty...");
        return;
    }
    castBrSpell(source, held.kind, held.spell, held.level);
}

system.beforeEvents.startup.subscribe(({ itemComponentRegistry: registry }) => {
    registry.registerCustomComponent("mm:magic_book", { onUse: useCaster });
    registry.registerCustomComponent("mm:scroll", {
        onBeforeDurabilityDamage(e) {
            if (e.durabilityDamage !== 0) e.durabilityDamage = 0;
        },
        onUse: useCaster
    });
});
