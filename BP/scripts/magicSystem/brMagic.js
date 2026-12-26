// Every spell runs on Bedrock Reimagined (BR) mana.
// BR publishes its mana to two scoreboards and collects what is spent from a third.
// Values are stored x100 because scoreboards only hold whole numbers.
import { MolangVariableMap, world, system, ItemStack } from "@minecraft/server";
import { getLore, getElement, getElementColour, getElementIcon, levelText, debugMessage, getDurability } from "./main.js";
import { beginWardCast } from "./arcaneWard.js";
import { runSpell } from "./magicTriggered.js";
import { reportCast, runicThrift } from "../skillReport.js";

const tierNames = { basic: "Basic", enchanted: "Enchanted", greater: "Greater", ancient: "Ancient", mythic: "Mythic" };
// The blank scroll needed for level II and III, by the scroll that crafts level I.
const upgradePath = {
    basic: ["enchanted", "greater"], enchanted: ["greater", "ancient"], greater: ["ancient", "mythic"], ancient: ["mythic"]
};
const rune = (name, count = 1) => ({ id: `5fs_br:rune_of_${name}`, name: `Rune of ${name[0].toUpperCase()}${name.slice(1)}`, count });

// tier: scroll that crafts level I (undefined = loot only, no upgrades). cast: seconds per level.
// runes: used by crafting and by each upgrade. bookRune: used by each cast from a book.
function spell(tier, mana, cast, runes, bookCount, bookRune = runes[0]) {
    const upgrade = {};
    (upgradePath[tier] ?? []).forEach((name, i) => {
        upgrade[i + 2] = { id: `5fs_br:${name}_scroll`, name: `${tierNames[name]} Scroll` };
    });
    return { tier, mana, cast, upgrade, runes: runes.map(name => rune(name)), bookRune: rune(bookRune, bookCount) };
}
const instant = [0, 0, 0], quick = [0.5, 0.75, 1], medium = [0.5, 1, 1.5], heavy = [1.5, 2, 2.5], huge = [1.5, 2];

// Numbers come from the "MM spell tiers for BR" sheet. The mana list also sets the highest level.
export const brSpells = {
    // air
    "mm:dash": spell("basic", [3, 4, 5], instant, ["tides", "beasts"], 1),
    "mm:launch": spell("basic", [5, 6, 8], instant, ["tides", "light"], 1),
    "mm:retrieval": spell("enchanted", [8, 10, 12], quick, ["tides", "souls"], 2),
    "mm:supersonic": spell("enchanted", [10, 13, 15], quick, ["tides", "decay"], 2),
    "mm:cloudsurf": spell("greater", [15, 19, 23], quick, ["tides", "void"], 3),
    "mm:hurricane": spell("ancient", [30, 38], huge, ["tides", "storms", "blades"], 4),
    // ice
    "mm:chilling": spell("basic", [6, 8, 9], quick, ["frost", "blades"], 1),
    "mm:snowflake": spell("basic", [4, 5, 6], quick, ["frost", "light"], 1),
    "mm:glaciate": spell("enchanted", [10, 13, 15], quick, ["frost", "shields"], 2),
    "mm:snowball": spell("greater", [14, 18, 21], medium, ["frost", "beasts"], 3),
    "mm:icicle": spell(undefined, [18, 23, 27], medium, [], 3, "frost"),
    // fire
    "mm:burst": spell("basic", [10, 13, 15], medium, ["flame", "blades"], 1),
    "mm:cauterise": spell("enchanted", [10, 13, 15], quick, ["flame", "growth"], 2),
    "mm:overheat": spell("enchanted", [10, 13, 15], quick, ["flame", "shields"], 2),
    "mm:guardian": spell("greater", [18, 23, 27], quick, ["flame", "souls"], 3),
    "mm:cluster": spell("ancient", [30, 38], huge, ["flame", "earth", "decay"], 4),
    "mm:hellfire": spell(undefined, [22, 28, 33], heavy, [], 4, "flame"),
    // electric
    "mm:bolt": spell("basic", [3, 4, 5], instant, ["storms", "beasts"], 1),
    "mm:spark": spell("basic", [8, 10, 12], medium, ["storms", "light"], 1),
    "mm:overclock": spell("enchanted", [10, 13, 15], quick, ["storms", "growth"], 2),
    "mm:thunderbolt": spell("greater", [14, 18, 21], medium, ["storms", "blades"], 3),
    // earth
    "mm:terraform": spell("basic", [4, 5, 6], quick, ["earth", "eternity"], 1),
    "mm:entangle": spell("basic", [5, 6, 8], quick, ["earth", "shields"], 1),
    "mm:roots": spell("enchanted", [6, 8, 9], quick, ["earth", "growth"], 2),
    "mm:toxic": spell("enchanted", [15, 30, 50], heavy, ["earth", "venom"], 3),
    "mm:quake": spell("greater", [18, 23, 27], heavy, ["earth", "blades"], 3),
    "mm:meteor": spell("ancient", [28, 35], huge, ["earth", "flame", "void"], 4),
    // arcane
    "mm:swap": spell("enchanted", [8, 10, 12], quick, ["void", "souls"], 2),
    "mm:shadow": spell("enchanted", [10, 13, 15], medium, ["shadows", "blades"], 2, "void"),
    "mm:purify": spell("enchanted", [10, 13, 15], quick, ["light", "growth"], 2, "void"),
    "mm:teleport": spell("greater", [12, 15, 18], instant, ["void", "shadows"], 3),
    "mm:siphoning": spell("greater", [12, 15, 18], quick, ["souls", "shadows"], 3, "void"),
    "mm:imprison": spell(undefined, [22, 28, 33], medium, [], 3, "void")
};

// Rune Table results. A recipe cannot write item data, so these become real scrolls on pickup.
export const craftedScrolls = Object.fromEntries(Object.keys(brSpells)
    .filter(id => brSpells[id].tier).map(id => [id + "_scroll", id]));

// "/tag @s add mm:test_cast_time" gives every BR spell a 1 second cast, for testing.
const testTag = "mm:test_cast_time";
const lockTicks = 5;
const manaBoard = "5fs_br.mana", spendBoard = "5fs_br.spend";

export function isBrSpell(id) {
    return typeof id === "string" && Object.hasOwn(brSpells, id);
}

export function maxLevel(id) {
    return brSpells[id]?.mana.length ?? 3;
}

export function brLevel(level, id) {
    return Math.min(maxLevel(id), Math.max(1, Math.floor(Number(level)) || 1));
}

export function brManaCost(id, level) {
    return brSpells[id].mana[brLevel(level, id) - 1];
}

// Item name colours: white, green, blue, purple and gold by scroll tier, one step per level.
// Loot-only spells start at purple, and red is theirs alone.
const nameColours = ["§f", "§a", "§9", "§u", "§6", "§c"];
export function nameColour(id, level) {
    const tier = brSpells[id].tier;
    return nameColours[(tier ? Object.keys(tierNames).indexOf(tier) : 3) + brLevel(level, id) - 1];
}

// Loot-only spells cannot be upgraded, so their level is decided when the scroll is opened.
export function foundLevel(id) {
    if (brSpells[id]?.tier) return 1;
    const roll = Math.random();
    return roll < 0.6 ? 1 : roll < 0.9 ? 2 : 3;
}

// The spells of a book. Books made before 1.0.23 can hold three.
export function bookSpells(book) {
    const found = [];
    for (let i = 1; i <= 3; i++) {
        const id = book.getDynamicProperty(`mm:spell_${i}`);
        if (isBrSpell(id)) found.push({ spell: id, level: brLevel(book.getDynamicProperty(`mm:level_${i}`), id) });
    }
    // A book straight from the creative menu or /give has only its item type.
    const own = book.typeId.replace("_spell_book", "");
    if (!found.length && isBrSpell(own)) found.push({ spell: own, level: 1 });
    return found;
}

// The spell on a scroll, staff or book. Undefined for anything else.
export function brSpellOn(item) {
    if (!item) return;
    let kind;
    if (item.typeId === "mm:scroll") kind = "scroll";
    else if (item.hasTag("mm:staff")) kind = "staff";
    else if (item.hasTag("mm:spell_caster")) {
        const first = bookSpells(item)[0];
        return first && { kind: "book", ...first };
    } else return;
    const id = item.getDynamicProperty("mm:spell");
    if (isBrSpell(id)) return { kind, spell: id, level: brLevel(item.getDynamicProperty("mm:level"), id) };
}

export function brLore(kind, spell, level) {
    const mana = brManaCost(spell, level), needed = brSpells[spell].bookRune;
    const cost = kind === "scroll" ? "Instant, no mana"
        : kind === "book" ? `${mana} Mana + ${needed.count} ${needed.name}` : `${mana} Mana`;
    return [`§8§o${cost}§r`, getElementIcon(getElement(spell)) + " " + getElementColour(getElement(spell)) +
        getLore(spell) + " " + levelText(brLevel(level, spell))];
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

// MM amulets work in the offhand, or as a tag set by an accessory slot add-on.
export function hasAmulet(player, name) {
    if (player.hasTag("novelty:mm:" + name)) return true;
    return !!player.getComponent("minecraft:equippable")?.getEquipment("Offhand")?.hasTag("mm:" + name);
}

function amuletCost(player, mana) {
    return hasAmulet(player, "shivering_amulet") ? Math.round(mana * 200 / 3) / 100 : mana;
}

function amuletCastTime(player) {
    return (hasAmulet(player, "blazing_amulet") ? 2 / 3 : 1) * (hasAmulet(player, "shivering_amulet") ? 1.25 : 1) *
        (hasAmulet(player, "resonance_amulet") ? 1.2 : 1);
}

function useAmulet(player, creative) {
    const equippable = player.getComponent("minecraft:equippable");
    const amulet = equippable.getEquipment("Offhand");
    if (amulet?.hasTag("mm:amulet") && !creative) {
        const durability = amulet.getComponent("minecraft:durability");
        if (durability.damage + 1 < durability.maxDurability) {
            durability.damage += 1;
            equippable.setEquipment("Offhand", amulet);
        } else {
            equippable.setEquipment("Offhand", new ItemStack("mm:amulet_core", 1));
            player.dimension.playSound(amulet.typeId.replace("mm:", "item.break."), player.location, { volume: 1, pitch: 0.5 });
        }
    }
}

function payHealth(player) {
    const health = player.getComponent("minecraft:health");
    if (health.currentValue - 2 > 0) health.setCurrentValue(health.currentValue - 2);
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
    if (mana < amuletCost(player, brManaCost(cast.spell, cast.level))) return "Not enough mana";
    const needed = brSpells[cast.spell].bookRune;
    if (cast.kind === "book" && countItem(player, needed.id) < needed.count) return `Needs ${needed.count} ${needed.name}`;
}

// Wear follows the spell, not its level: a staff gets about four times the casts per point of a scroll's charges.
function wearItem(player, cast) {
    if (cast.kind === "book" || cast.creative) return;
    const equippable = player.getComponent("minecraft:equippable");
    const item = equippable.getEquipment("Mainhand");
    const durability = item.getComponent("minecraft:durability");
    let damage = getDurability(cast.spell);
    if (cast.kind === "staff") {
        const unbreaking = item.getComponent("minecraft:enchantable")?.getEnchantment("unbreaking");
        const chance = unbreaking ? 1 / (unbreaking.level + 1) : 1;
        const wear = damage * 2;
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
    const mana = kind === "scroll" || cast.creative ? 0 : amuletCost(player, brManaCost(spell, level));
    if (mana) spendBrMana(player, mana);
    wearItem(player, cast);
    const settle = beginWardCast(player);
    const takeRunes = () => {
        if (!runicThrift(player)) takeItem(player, brSpells[spell].bookRune.id, brSpells[spell].bookRune.count);
    };
    // An aimed spell lands a moment later, so its runes go now and cannot be put away mid-flight.
    const runesUpFront = kind === "book" && !cast.creative && !!cast.travel;
    if (runesUpFront) takeRunes();
    const resolve = location => {
        if (!player.isValid) return;
        const result = runSpell(player, spell, level, location, kind === "staff");
        // Only a failed cast (result false) gives back half its mana, and a book keeps its runes.
        const refund = result === false ? mana / 2 : 0;
        if (refund) spendBrMana(player, -refund);
        if (kind === "book" && !cast.creative && !runesUpFront && result !== false) takeRunes();
        const worked = result !== false && result !== null;
        if (worked && !cast.creative) reportCast(player, spell, mana);
        settle?.(worked);
    };
    if (cast.travel) cast.travel(player, spell, resolve);
    else resolve();
    useAmulet(player, cast.creative);
    if (hasAmulet(player, "altered_amulet")) payHealth(player);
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

// travel(player, spell, resolve): how a staff carries the spell away from the caster.
export function castBrSpell(player, kind, spell, level, travel) {
    if (charging.has(player.id) || system.currentTick < (locked.get(player.id) ?? 0)) return;
    const cast = { kind, spell, level: brLevel(level, spell), travel, slot: player.selectedSlotIndex,
        creative: player.getGameMode() === "Creative" };
    const reason = cannotPay(player, cast);
    if (reason) {
        lock(player, lockTicks);
        return fail(player, reason);
    }
    const seconds = player.hasTag(testTag) ? 1 : brSpells[spell].cast[cast.level - 1] * amuletCastTime(player);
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
            lock(player, lockTicks);
            return;
        }
        if (system.currentTick < end) {
            const head = player.getHeadLocation();
            // The vanilla particle errors unless it is told which way to drift.
            const drift = new MolangVariableMap();
            drift.setVector3("variable.direction", { x: Math.random() - 0.5, y: 0.5, z: Math.random() - 0.5 });
            player.dimension.spawnParticle("minecraft:enchanting_table_particle", head, drift);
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
        found.push({ slot, level: brLevel(item.getDynamicProperty("mm:level"), spell) });
    }
    return found.sort((a, b) => a.level - b.level);
}

export function makeScroll(spell, level = 1) {
    level = brLevel(level, spell);
    const scroll = new ItemStack("mm:scroll", 1);
    scroll.setDynamicProperty("mm:spell", spell);
    scroll.setDynamicProperty("mm:level", level);
    scroll.setDynamicProperty("mm:br_lore", `${spell}:${level}`);
    scroll.setLore(brLore("scroll", spell, level));
    return scroll;
}
