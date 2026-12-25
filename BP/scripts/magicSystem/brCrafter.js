// The Spellcrafter: everything that happens to a staff, spell book or scroll after the Rune Table.
import { ItemStack, world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { getLore, levelText, updateLore } from "./main.js";
import { reportSkill } from "../skillReport.js";
import { convertStaff, nameCaster, removeMending } from "./staffItems.js";
import { spellInfoMenu, designStaffMenu } from "./spellManager.js";
import { brSpells, brSpellOn, brLore, brLevel, bookSpells, countItem, takeItem, fullScrolls, craftedScrolls, makeScroll } from "./brMagic.js";

const repairShare = 0.25;
const listTitle = "mm:spell_crafter_grid_menu"; // drawn as the purple list
const icon = name => "textures/ui/form/" + name;
export const spellIcon = spell => icon("spell/spell_" + spell.replace("mm:", ""));

// Each spell has its own book item. No spell gives the empty book.
const bookId = spell => spell ? spell + "_spell_book" : "mm:spell_book";

function convertBook(item, spell, level) {
    const book = item.typeId === bookId(spell) ? item : new ItemStack(bookId(spell), 1);
    if (book !== item) {
        for (const id of item.getDynamicPropertyIds()) book.setDynamicProperty(id, item.getDynamicProperty(id));
        if (item.nameTag) book.nameTag = item.nameTag;
        book.lockMode = item.lockMode;
        book.keepOnDeath = item.keepOnDeath;
    }
    for (let i = 1; i <= 3; i++) for (const key of ["spell", "level", "xp"]) book.setDynamicProperty(`mm:${key}_${i}`, undefined);
    if (spell) {
        book.setDynamicProperty("mm:spell_1", spell);
        book.setDynamicProperty("mm:level_1", level);
    }
    book.setDynamicProperty("mm:br_lore", spell && `${spell}:${level}`);
    updateLore(book);
    nameCaster(book);
    return book;
}

// Write a spell level and its lore onto a caster. Staffs and books can come back as a new item.
export function withBrLevel(item, held, level) {
    level = brLevel(level, held.spell);
    const marker = `${held.spell}:${level}`;
    if (held.kind === "staff") {
        const staff = convertStaff(item, held.spell, undefined, level);
        staff.setDynamicProperty("mm:br_lore", marker);
        return staff;
    }
    if (held.kind === "book") return convertBook(item, held.spell, level);
    item.setDynamicProperty("mm:level", level);
    item.setLore(brLore("scroll", held.spell, level));
    item.setDynamicProperty("mm:br_lore", marker);
    return item;
}

// Brings an older item up to date. A book from before 1.0.23 keeps its first spell; the others come back as full scrolls.
// Books from before 1.0.25 were one item for every spell, plain or dyed.
function modernise(player, item) {
    const held = brSpellOn(item);
    if (!held) {
        if (!item.typeId.endsWith("_spell_book") || item.typeId === bookId()) return;
        return { item: convertBook(item), giveExtra() { } };
    }
    if (item.getDynamicProperty("mm:br_lore") === `${held.spell}:${held.level}` &&
        (held.kind !== "book" || item.typeId === bookId(held.spell))) return;
    const extra = held.kind === "book" ? bookSpells(item).slice(1) : [];
    return { item: withBrLevel(item, held, held.level), giveExtra() {
        const container = player.getComponent("minecraft:inventory").container;
        for (const { spell, level } of extra) {
            const left = container.addItem(makeScroll(spell, level));
            if (left) player.dimension.spawnItem(left, player.location);
        }
    } };
}

function refuse(player, block, message) {
    player.sendMessage(typeof message === "string" ? "§7§o" + message : message);
    block.dimension.playSound("block.end_portal_frame.fill", block.location, { volume: 1, pitch: 0.3 });
}

// Forms stay open while the world moves on, so check everything again before changing items.
function stillHeld(player, bench, item, held) {
    const { block } = bench;
    if (!player.isValid || !block.isValid || block.typeId !== bench.typeId) return;
    const now = player.getComponent("minecraft:equippable").getEquipment("Mainhand");
    const spell = brSpellOn(now);
    if (now?.typeId === item.typeId && spell?.spell === held?.spell && spell?.level === held?.level) return now;
}

function finishWork(player, bench, item) {
    const { block } = bench;
    player.getComponent("minecraft:equippable").setEquipment("Mainhand", item);
    player.playSound("random.levelup", { pitch: 1.4 });
    block.dimension.playSound("block.orb_ponderer.success", block.location, { volume: 1 });
}

function show(form, player, onPick, onCancel) {
    form.show(player).then(r => {
        if (!player.isValid) return;
        if (r.canceled) onCancel?.();
        else onPick(r.selection);
    }).catch(e => console.error(e, e.stack));
}

const itemName = { staff: "Staff", book: "Spell Book", scroll: "Scroll" };

function confirmScroll(player, bench, item, held, kind, spell) {
    const best = fullScrolls(player, spell).pop();
    if (!best) return refuse(player, bench.block, "That scroll needs all its charges.");
    const name = `${getLore(spell)} ${levelText(best.level)}`;
    const form = new ActionFormData()
        .title(`${held ? "Swap to" : "Add"} ${name}`)
        .body(`Uses up your ${name} Scroll.\n` + (held ? `§c${getLore(held.spell)} ${levelText(held.level)} will be lost.§r\n` : "") + "\n")
        .button("Yes")
        .button("Back");
    show(form, player, pick => {
        if (pick === 1) return scrollMenu(player, bench, item, held, kind);
        const now = stillHeld(player, bench, item, held);
        if (!now) return;
        const scroll = fullScrolls(player, spell).pop();
        if (!scroll) return refuse(player, bench.block, "That scroll needs all its charges.");
        player.getComponent("minecraft:inventory").container.setItem(scroll.slot, undefined);
        finishWork(player, bench, withBrLevel(now, { kind, spell }, scroll.level));
    });
}

function scrollMenu(player, bench, item, held, kind) {
    const container = player.getComponent("minecraft:inventory").container;
    const spells = [];
    for (let i = 0; i < container.size; i++) {
        const scroll = container.getItem(i);
        const found = scroll?.typeId === "mm:scroll" ? brSpellOn(scroll) : undefined;
        if (found && !spells.includes(found.spell)) spells.push(found.spell);
    }
    if (!spells.length) return refuse(player, bench.block, { translate: "spellcrafter.no_scrolls" });
    const form = new ActionFormData().title(listTitle).body("Choose a Scroll");
    for (const spell of spells) {
        const best = fullScrolls(player, spell).pop();
        form.button(best ? `${getLore(spell)} ${levelText(best.level)}` : `§c${getLore(spell)} (used)`, spellIcon(spell));
    }
    show(form, player, pick => confirmScroll(player, bench, item, held, kind, spells[pick]),
        () => itemMenu(player, bench, item));
}

function upgradeMenu(player, bench, item, held) {
    const data = brSpells[held.spell], next = held.level + 1;
    const needs = [{ ...data.upgrade[next], count: 1 }, ...data.runes];
    const creative = player.getGameMode() === "Creative";
    const form = new ActionFormData()
        .title(`Upgrade ${getLore(held.spell)} to ${levelText(next)}`)
        .body("These will be used up:\n\n" + needs.map(n =>
            `${countItem(player, n.id) >= n.count ? "§a" : "§c"}${n.name} x${n.count}§r`).join("\n") + "\n\n")
        .button("Upgrade")
        .button("Back");
    show(form, player, pick => {
        if (pick === 1) return itemMenu(player, bench, item);
        const now = stillHeld(player, bench, item, held);
        if (!now) return;
        if (held.kind === "scroll" && now.getComponent("minecraft:durability").damage > 0)
            return refuse(player, bench.block, "Only a scroll with all its charges can be upgraded.");
        if (!creative) {
            if (needs.some(n => countItem(player, n.id) < n.count)) return refuse(player, bench.block, "Not enough materials.");
            for (const n of needs) takeItem(player, n.id, n.count);
        }
        finishWork(player, bench, withBrLevel(now, held, next));
        reportSkill(player, "spell_upgrade", data.upgrade[next].id);
    });
}

function repairMenu(player, bench, item, held) {
    const name = getLore(held.spell);
    const form = new ActionFormData()
        .title(`Repair ${name} Staff`)
        .body(`Uses 1 ${name} Scroll with all its charges, any level. Restores ${repairShare * 100} percent.\n\n` +
            `You have ${fullScrolls(player, held.spell).length}. The weakest is used first.\n\n`)
        .button("Repair")
        .button("Back");
    show(form, player, pick => {
        if (pick === 1) return itemMenu(player, bench, item);
        const now = stillHeld(player, bench, item, held);
        if (!now) return;
        const durability = now.getComponent("minecraft:durability");
        if (durability.damage <= 0) return;
        if (player.getGameMode() !== "Creative") {
            const scroll = fullScrolls(player, held.spell)[0];
            if (!scroll) return refuse(player, bench.block, `You need a ${name} Scroll with all its charges.`);
            player.getComponent("minecraft:inventory").container.setItem(scroll.slot, undefined);
        }
        durability.damage = Math.max(0, durability.damage - Math.ceil(durability.maxDurability * repairShare));
        finishWork(player, bench, now);
    });
}

function removeMenu(player, bench, item, held) {
    const form = new ActionFormData()
        .title(`Remove ${getLore(held.spell)}`)
        .body(`${getLore(held.spell)} ${levelText(held.level)} will be lost. You keep the ${itemName[held.kind].toLowerCase()}.\n\n`)
        .button("Remove")
        .button("Back");
    show(form, player, pick => {
        if (pick === 1) return itemMenu(player, bench, item);
        const now = stillHeld(player, bench, item, held);
        if (!now) return;
        if (held.kind === "staff") return finishWork(player, bench, convertStaff(now, undefined));
        finishWork(player, bench, convertBook(now));
    });
}

function itemMenu(player, bench, item) {
    const held = brSpellOn(item);
    const kind = held?.kind ?? (item.hasTag("mm:staff") ? "staff" : item.typeId === "mm:scroll" ? "scroll" : "book");
    if (kind === "scroll" && !held) return refuse(player, bench.block, "This scroll is empty. Craft spell scrolls at the Rune Table.");
    const damage = item.getComponent("minecraft:durability")?.damage ?? 0;
    const back = () => itemMenu(player, bench, item);
    const options = [];
    const form = new ActionFormData().title(listTitle)
        .body(held ? `${getLore(held.spell)} ${levelText(held.level)} ${itemName[kind]}` : `Empty ${itemName[kind]}`);
    const add = (text, image, action) => { form.button(text, image); options.push(action); };
    if (kind !== "scroll") {
        const image = kind === "book" ? "add_spell" : held ? "swap_spell_staff" : "add_spell_staff";
        add(held ? "Swap Spell" : "Add Spell", icon(image), () => scrollMenu(player, bench, item, held, kind));
    }
    if (held && brSpells[held.spell].upgrade[held.level + 1] && !(kind === "scroll" && damage > 0))
        add(`Upgrade to ${levelText(held.level + 1)}`, icon("spell_exp"), () => upgradeMenu(player, bench, item, held));
    if (held && kind === "staff" && damage > 0)
        add("Repair", "textures/items/spell_charge", () => repairMenu(player, bench, item, held));
    if (held && kind !== "scroll") add("Remove Spell", icon("wipe_spells"), () => removeMenu(player, bench, item, held));
    if (held) add("Spell Info", icon("research_spell"), () => spellInfoMenu(player, held.spell, held.level, back));
    if (kind === "staff") add("Design", icon("apply_design_pattern"), () => designStaffMenu(player, item, bench.block, back));
    show(form, player, pick => options[pick]?.());
}

export function openWorkbench(player, block) {
    const equippable = player.getComponent("minecraft:equippable");
    let item = equippable.getEquipment("Mainhand");
    if (!item) return refuse(player, block, { translate: "spellcrafter.no_held_item" });
    if (!item.hasTag("mm:spell_caster") && !item.hasTag("mm:staff"))
        return refuse(player, block, { translate: "spellcrafter.held_item_invalid" });
    const updated = modernise(player, item);
    if (updated) {
        item = updated.item;
        equippable.setEquipment("Mainhand", item);
        updated.giveExtra();
    }
    itemMenu(player, { block, typeId: block.typeId }, item);
}

// Applies the name and staff rules to an item that was made or enchanted elsewhere. Returns true if it changed.
function tidyCaster(player, item) {
    if (item.typeId === "mm:scroll") return false;
    if (!item.hasTag("mm:staff")) return nameCaster(item);
    const mended = removeMending(item);
    if (mended) player.sendMessage("§7§oMending does not work on staffs.");
    return nameCaster(item) || mended;
}

function refresh(player, container, slot) {
    let item = container.getItem(slot);
    if (!item) return;
    const updated = modernise(player, item);
    if (updated) item = updated.item;
    const tidied = tidyCaster(player, item);
    if (!updated && !tidied) return;
    container.setItem(slot, item);
    updated?.giveExtra();
}

// Turns Rune Table results into real scrolls, and brings older casters up to date.
world.afterEvents.playerInventoryItemChange.subscribe(({ itemStack, player, slot }) => {
    if (!itemStack) return;
    const crafted = Object.hasOwn(craftedScrolls, itemStack.typeId) ? craftedScrolls[itemStack.typeId] : undefined;
    if (!crafted && !itemStack.hasTag("mm:spell_caster") && !itemStack.hasTag("mm:staff")) return;
    const container = player.getComponent("minecraft:inventory")?.container;
    const item = container?.getItem(slot);
    if (item?.typeId !== itemStack.typeId) return;
    if (crafted) {
        container.setItem(slot, makeScroll(crafted));
        return reportSkill(player, "scroll_craft", `5fs_br:${brSpells[crafted].tier}_scroll`);
    }
    refresh(player, container, slot);
});

// Casters already carried when the player joins do not raise the event above.
world.afterEvents.playerSpawn.subscribe(({ player, initialSpawn }) => {
    if (!initialSpawn) return;
    const container = player.getComponent("minecraft:inventory")?.container;
    for (let slot = 0; container && slot < container.size; slot++) refresh(player, container, slot);
});
