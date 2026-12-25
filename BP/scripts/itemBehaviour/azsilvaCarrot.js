import { system } from "@minecraft/server";
import { spendBrMana } from "../magicSystem/brMagic.js";

system.beforeEvents.startup.subscribe((event) => {
    event.itemComponentRegistry.registerCustomComponent("mm:restore_mana_on_consume", {
        // BR stops at the player's maximum mana.
        onConsume({ source }, { params }) {
            spendBrMana(source, -params.amount);
        }
    })
})
