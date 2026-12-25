// Spells that run on Bedrock Reimagined (BR) mana instead of Myths and Magic mana.
// BR publishes its mana to two scoreboards and collects what is spent from a third.
// Values are stored x100 because scoreboards only hold whole numbers.
import { world, system, ItemStack } from "@minecraft/server";
import { getLore, getElement, getElementColour, getElementIcon, levelText, debugMessage, getDurability } from "./main.js";
import { beginWardCast } from "./arcaneWard.js";
import { runSpell } from "./magicTriggered.js";

// cast = seconds to charge at level I, II, III. upgrade = blank scroll needed to reach that level.
export const brSpells = {
    "mm:dash": {
        mana: [3, 4, 5],
        cast: [0, 0, 0],
        bookRune: { id: "5fs_br:rune_of_tides", name: "Rune of Tides", count: 1 },
        upgrade: {
            2: { id: "5fs_br:greater_scroll", name: "Greater Scroll" },
            3: { id: "5fs_br:ancient_scroll", name: "Ancient Scroll" }
        },
        runes: [
            { id: "5fs_br:rune_of_tides", name: "Rune of Tides", count: 1 },
            { id: "5fs_br:rune_of_beasts", name: "Rune of Beasts", count: 1 }
        ]
    }
};

// Rune Table results. A recipe cannot write item data, so these become real scrolls on pickup.
export const craftedScrolls = { "mm:dash_scroll": "mm:dash" };

// "/tag @s add mm:test_cast_time" gives every BR spell a 1 second cast, for testing.
const testTag = "mm:test_cast_time";
const lockTicks = 5;
const manaBoard = "5fs_br.mana", spendBoard = "5fs_br.spend";

export function isBrSpell(id) {
    return typeof id === "string" && Object.hasOwn(brSpells, id);
}

export function brLevel(level) {
    return Math.min(3, Math.max(1, Math.floor(Number(level)) || 1));
}

export function brManaCost(spell, level) {
    return brSpells[spell].mana[brLevel(level) - 1];
}

// The BR spell on a scroll, staff or single-spell book. Undefined for anything else.
export function brSpellOn(item) {
    if (!item) return;
    let kind, spell, level;
    if (item.typeId === "mm:scroll") kind = "scroll";
    else if (item.hasTag("mm:staff")) kind = "staff";
    else if (item.hasTag("mm:spell_caster")) kind = "book";
    else return;
    if (kind === "book") {
        if (item.getDynamicProperty("mm:spell_2") || item.getDynamicProperty("mm:spell_3")) return;
        spell = item.getDynamicProperty("mm:spell_1");
        level = item.getDynamicProperty("mm:level_1");
    } else {
        spell = item.getDynamicProperty("mm:spell");
        level = item.getDynamicProperty("mm:level");
    }
    if (isBrSpell(spell)) return { kind, spell, level: brLevel(level) };
}

export function brLore(kind, spell, level) {
    const mana = brManaCost(spell, level), rune = brSpells[spell].bookRune;
    const cost = kind === "scroll" ? "Instant, no mana"
        : kind === "book" ? `${mana} Mana + ${rune.count} ${rune.name}` : `${mana} Mana`;
    return [`§8§o${cost}§r`, getElementIcon(getElement(spell)) + " " + getElementColour(getElement(spell)) +
        getLore(spell) + " " + levelText(brLevel(level))];
}

function score(name, player) {
    try {
        const board = world.scoreboard.getObjective(name);
        return board?.hasParticipant(player) ? board.getScore(player) : undefined;
    } catch { return undefined; }
}

// Undefined when BR is missing or has not published this player's mana yet.
export function brMana(player) {
    const mana = score(manaBoard, player);
    if (mana === undefined) return;
    return (mana - (score(spendBoard, player) ?? 0)) / 100;
}

export function spendBrMana(player, amount) {
    const board = world.scoreboard.getObjective(spendBoard);
    board?.setScore(player, (score(spendBoard, player) ?? 0) + Math.round(amount * 100));
}

export function countItem(player, id) {
    const container = player.getComponent("minecraft:inventory").container;
    let count = 0;
    for (let i = 0; i < container.size; i++) {
        const item = container.getItem(i);
        if (item?.typeId === id) count += item.amount;
    }
    return count;
}

export function takeItem(player, id, count) {
    const container = player.getComponent("minecraft:inventory").container;
    for (let i = 0; i < container.size && count > 0; i++) {
        const item = container.getItem(i);
        if (item?.typeId !== id) continue;
        const take = Math.min(count, item.amount);
        count -= take;
        if (take === item.amount) container.setItem(i, undefined);
        else {
            item.amount -= take;
            container.setItem(i, item);
        }
    }
}

const locked = new Map();
const charging = new Map();

function fail(player, message) {
    player.sendMessage("§7§o" + message);
    player.playSound("item.spellbook.fail");
}

function heldMatches(player, cast) {
    const now = brSpellOn(player.getComponent("minecraft:equippable")?.getEquipment("Mainhand"));
    return player.selectedSlotIndex === cast.slot && now?.kind === cast.kind &&
        now.spell === cast.spell && now.level === cast.level;
}

// Returns a reason when the caster cannot pay.
function cannotPay(player, cast) {
    if (cast.kind === "scroll" || cast.creative) return;
    const mana = brMana(player);
    if (mana === undefined) return "This spell needs Bedrock Reimagined";
    if (mana < brManaCost(cast.spell, cast.level)) return "Not enough mana";
    const rune = brSpells[cast.spell].bookRune;
    if (cast.kind === "book" && countItem(player, rune.id) < rune.count) return `Needs ${rune.count} ${rune.name}`;
}

function wearItem(player, cast) {
    if (cast.kind === "book" || cast.creative) return;
    const equippable = player.getComponent("minecraft:equippable");
    const item = equippable.getEquipment("Mainhand");
    const durability = item.getComponent("minecraft:durability");
    let damage = getDurability(cast.spell);
    if (cast.kind === "staff") {
        const unbreaking = item.getComponent("minecraft:enchantable")?.getEnchantment("unbreaking");
        const chance = unbreaking ? 1 / (unbreaking.level + 1) : 1;
        const wear = Math.ceil(brManaCost(cast.spell, cast.level) * 0.5);
        damage = 0;
        for (let i = 0; i < wear; i++) if (Math.random() <= chance) damage++;
    }
    if (!damage) return;
    if (durability.damage + damage < durability.maxDurability) {
        durability.damage += damage;
        equippable.setEquipment("Mainhand", item);
    } else {
        equippable.setEquipment("Mainhand", undefined);
        player.dimension.playSound("random.break", player.location, { volume: 1, pitch: 1 });
    }
}

function finish(player, cast) {
    const reason = cannotPay(player, cast);
    if (reason) return fail(player, reason);
    const { kind, spell, level } = cast;
    const mana = kind === "scroll" || cast.creative ? 0 : brManaCost(spell, level);
    if (kind === "book" && !cast.creative) takeItem(player, brSpells[spell].bookRune.id, brSpells[spell].bookRune.count);
    if (mana) spendBrMana(player, mana);
    wearItem(player, cast);
    const settle = beginWardCast(player, mana, 1);
    let location;
    if (kind === "staff") {
        const head = player.getHeadLocation(), view = player.getViewDirection();
        location = { x: head.x + view.x * 2.5, y: head.y + view.y * 2.5, z: head.z + view.z * 2.5 };
    }
    const result = runSpell(player, spell, level, location, kind === "staff");
    // Same contract as other spells: only a failed cast gives back half its mana.
    const refund = result === false ? mana / 2 : 0;
    if (refund) spendBrMana(player, -refund);
    settle?.(result !== false && result !== null, refund);
    player.playSound(kind === "staff" ? "item.spellstaff.success" : "item.spellbook.success");
    debugMessage(`§7${player.nameTag} cast §d${getLore(spell)} ${levelText(level)}§7 for §d${mana} BR mana§7.`);
    lock(player, lockTicks);
}

// Stops one press counting twice. This is not a cooldown.
function lock(player, ticks) {
    locked.set(player.id, system.currentTick + ticks);
    // Next tick, so it replaces the longer cooldown built into the item.
    system.run(() => { if (player.isValid) player.startItemCooldown("spell", ticks); });
}

function stopCharging(player, cast) {
    system.clearRun(cast.timer);
    charging.delete(player.id);
}

export function castBrSpell(player, kind, spell, level) {
    if (charging.has(player.id) || system.currentTick < (locked.get(player.id) ?? 0)) return;
    const cast = { kind, spell, level: brLevel(level), slot: player.selectedSlotIndex,
        creative: player.getGameMode() === "Creative" };
    const reason = cannotPay(player, cast);
    if (reason) {
        lock(player, lockTicks);
        return fail(player, reason);
    }
    const seconds = player.hasTag(testTag) ? 1 : brSpells[spell].cast[cast.level - 1];
    const ticks = kind === "scroll" ? 0 : Math.round(seconds * 20);
    if (!ticks) return finish(player, cast);

    // Nothing is paid until the charge completes. Changing item, dying or leaving cancels it.
    const end = system.currentTick + ticks;
    lock(player, ticks);
    player.playSound("block.enchanting_table.use", { volume: 0.4, pitch: 1.6 });
    charging.set(player.id, cast);
    cast.timer = system.runInterval(() => {
        if (!player.isValid) {
            system.clearRun(cast.timer);
            return;
        }
        if (!heldMatches(player, cast) || player.getDynamicProperty("mm:altered") === true ||
            !(player.getComponent("minecraft:health")?.currentValue > 0)) {
            stopCharging(player, cast);
            player.playSound("item.spellbook.fail");
            return;
        }
        if (system.currentTick < end) {
            const head = player.getHeadLocation();
            player.dimension.spawnParticle("minecraft:enchanting_table_particle", head);
            return;
        }
        stopCharging(player, cast);
        finish(player, cast);
    }, 2);
}

world.afterEvents.playerLeave.subscribe(({ playerId }) => {
    locked.delete(playerId);
    const cast = charging.get(playerId);
    if (cast) system.clearRun(cast.timer);
    charging.delete(playerId);
});

// Full scrolls of a BR spell, weakest first.
export function fullScrolls(player, spell) {
    const container = player.getComponent("minecraft:inventory").container;
    const found = [];
    for (let slot = 0; slot < container.size; slot++) {
        const item = container.getItem(slot);
        if (item?.typeId !== "mm:scroll" || item.getDynamicProperty("mm:spell") !== spell) continue;
        if (item.getComponent("minecraft:durability").damage > 0) continue;
        found.push({ slot, level: brLevel(item.getDynamicProperty("mm:level")) });
    }
    return found.sort((a, b) => a.level - b.level);
}

export function makeScroll(spell, level = 1) {
    const scroll = new ItemStack("mm:scroll", 1);
    scroll.setDynamicProperty("mm:spell", spell);
    scroll.setDynamicProperty("mm:level", level);
    scroll.setLore(brLore("scroll", spell, level));
    return scroll;
}
