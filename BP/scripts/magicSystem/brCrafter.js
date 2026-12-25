// Spellcrafter menus for spells that run on Bedrock Reimagined mana: upgrade and repair.
import { world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { getLore, levelText, updateLore } from "./main.js";
import { convertStaff } from "./spellCrafter.js";
import { brSpells, brSpellOn, brLore, brLevel, countItem, takeItem, fullScrolls, craftedScrolls, makeScroll } from "./brMagic.js";

const repairShare = 0.25;

// Write a spell level and its lore onto a caster. Staffs come back as a new item.
export function withBrLevel(item, held, level) {
    level = brLevel(level);
    const marker = `${held.spell}:${level}`;
    if (held.kind === "staff") {
        const staff = convertStaff(item, held.spell, undefined, level);
        staff.setDynamicProperty("mm:br_lore", marker);
        return staff;
    }
    if (held.kind === "book") {
        item.setDynamicProperty("mm:level_1", level);
        updateLore(item);
    } else {
        item.setDynamicProperty("mm:level", level);
        item.setLore(brLore("scroll", held.spell, level));
    }
    item.setDynamicProperty("mm:br_lore", marker);
    return item;
}

function refuse(player, block, message) {
    player.sendMessage("§7§o" + message);
    block.dimension.playSound("block.end_portal_frame.fill", block.location, { volume: 1, pitch: 0.3 });
}

// Forms stay open while the world moves on, so check everything again before taking items.
function stillHeld(player, block, item, held) {
    if (!player.isValid || !block.isValid || !(block.permutation.getState("mm:power") > 0)) return;
    const now = player.getComponent("minecraft:equippable").getEquipment("Mainhand");
    const spell = brSpellOn(now);
    if (now?.typeId === item.typeId && spell?.spell === held.spell && spell.level === held.level) return now;
}

function finishWork(player, block, item, reducePower) {
    player.getComponent("minecraft:equippable").setEquipment("Mainhand", item);
    player.playSound("random.levelup", { pitch: 1.4 });
    reducePower(block);
}

function upgradeMenu(player, item, block, held, actions) {
    const data = brSpells[held.spell], next = held.level + 1;
    const needs = [{ ...data.upgrade[next], count: 1 }, ...data.runes];
    const creative = player.getGameMode() === "Creative";
    const form = new ActionFormData()
        .title(`Upgrade ${getLore(held.spell)} to ${levelText(next)}`)
        .body("These will be used up:\n\n" + needs.map(n =>
            `${countItem(player, n.id) >= n.count ? "§a" : "§c"}${n.name} x${n.count}§r`).join("\n") + "\n\n")
        .button("Upgrade")
        .button("Back");
    form.show(player).then(r => {
        if (r.canceled) return;
        if (r.selection === 1) return openBrMenu(player, item, block, actions);
        const now = stillHeld(player, block, item, held);
        if (!now) return;
        if (held.kind === "scroll" && now.getComponent("minecraft:durability").damage > 0)
            return refuse(player, block, "Only a scroll with all its charges can be upgraded.");
        if (!creative) {
            if (needs.some(n => countItem(player, n.id) < n.count)) return refuse(player, block, "Not enough materials.");
            for (const n of needs) takeItem(player, n.id, n.count);
        }
        finishWork(player, block, withBrLevel(now, held, next), actions.reducePower);
    }).catch(e => console.error(e, e.stack));
}

function repairMenu(player, item, block, held, actions) {
    const name = getLore(held.spell);
    const form = new ActionFormData()
        .title(`Repair ${name} Staff`)
        .body(`Uses 1 ${name} Scroll with all its charges, any level. Restores ${repairShare * 100} percent.\n\n` +
            `You have ${fullScrolls(player, held.spell).length}. The weakest is used first.\n\n`)
        .button("Repair")
        .button("Back");
    form.show(player).then(r => {
        if (r.canceled) return;
        if (r.selection === 1) return openBrMenu(player, item, block, actions);
        const now = stillHeld(player, block, item, held);
        if (!now) return;
        const durability = now.getComponent("minecraft:durability");
        if (durability.damage <= 0) return;
        if (player.getGameMode() !== "Creative") {
            const scroll = fullScrolls(player, held.spell)[0];
            if (!scroll) return refuse(player, block, `You need a ${name} Scroll with all its charges.`);
            player.getComponent("minecraft:inventory").container.setItem(scroll.slot, undefined);
        }
        durability.damage = Math.max(0, durability.damage - Math.ceil(durability.maxDurability * repairShare));
        finishWork(player, block, now, actions.reducePower);
    }).catch(e => console.error(e, e.stack));
}

// actions: reducePower(block), swap(player, item, block), wipe(player, item, block)
export function openBrMenu(player, item, block, actions) {
    const held = brSpellOn(item);
    if (!held) return;
    const damage = item.getComponent("minecraft:durability")?.damage ?? 0;
    const options = [];
    const form = new ActionFormData()
        .title(`${getLore(held.spell)} ${levelText(held.level)}`)
        .body(held.kind === "scroll" && damage > 0 ? "Only a scroll with all its charges can be upgraded."
            : held.level === 3 ? "This spell is at its highest level." : "What would you like to do?");
    const add = (text, action) => { form.button(text); options.push(action); };
    if (held.level < 3 && !(held.kind === "scroll" && damage > 0))
        add(`Upgrade to ${levelText(held.level + 1)}`, () => upgradeMenu(player, item, block, held, actions));
    if (held.kind === "staff" && damage > 0) add("Repair", () => repairMenu(player, item, block, held, actions));
    if (held.kind === "staff") add("Swap Spell", () => actions.swap(player, item, block));
    if (held.kind !== "scroll") add("Remove Spell", () => actions.wipe(player, item, block));
    add("Exit", () => { });
    form.show(player).then(r => {
        if (!r.canceled) options[r.selection]?.();
    }).catch(e => console.error(e, e.stack));
}

// Turns Rune Table results into real scrolls, and gives older casters a level and new lore.
world.afterEvents.playerInventoryItemChange.subscribe(({ itemStack, player, slot }) => {
    if (!itemStack) return;
    const crafted = Object.hasOwn(craftedScrolls, itemStack.typeId) ? craftedScrolls[itemStack.typeId] : undefined;
    if (!crafted && !brSpellOn(itemStack)) return;
    const container = player.getComponent("minecraft:inventory")?.container;
    const item = container?.getItem(slot);
    if (item?.typeId !== itemStack.typeId) return;
    if (crafted) {
        container.setItem(slot, makeScroll(crafted));
        return;
    }
    const held = brSpellOn(item);
    if (held && item.getDynamicProperty("mm:br_lore") !== `${held.spell}:${held.level}`)
        container.setItem(slot, withBrLevel(item, held, held.level));
});
