// Requiem armour: definitions, blocked enchantments, degrading and freeing old bound pieces.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, root)));
const pieces = ["helmet", "chestplate", "leggings", "boots"], slots = ["Head", "Chest", "Legs", "Feet"];

const server = `
const signal = () => { const list = []; return { subscribe: f => list.push(f), emit: e => list.forEach(f => f(e)) }; };
export const world = { beforeEvents: { entityHurt: signal() }, afterEvents: { playerInventoryItemChange: signal(), playerSpawn: signal(), playerLeave: signal() } };
const tasks = [];
export const system = { beforeEvents: { startup: signal() }, run: f => tasks.push(f), tick() { for (const f of tasks.splice(0)) f(); } };
export class EnchantmentType { constructor(id) { if (id === "gone") throw new Error("no such enchantment"); this.id = id; } }
export class ItemStack {
    constructor(typeId) { this.typeId = typeId; this.lore = []; this.props = {}; this.damage = 0; this.book = []; }
    get wears() { return this.typeId.includes("demon_"); }
    clone() { return Object.assign(new ItemStack(this.typeId), { ...this, lore: [...this.lore], props: { ...this.props }, book: [...this.book] }); }
    getLore() { return [...this.lore]; }
    setLore(l) { this.lore = [...l]; }
    getDynamicPropertyIds() { return Object.keys(this.props); }
    getDynamicProperty(k) { return this.props[k]; }
    setDynamicProperty(k, v) { this.props[k] = v; }
    getComponent(name) {
        if (!this.wears) return;
        const item = this;
        if (name === "minecraft:durability") return { maxDurability: 666, get damage() { return item.damage; }, set damage(v) { item.damage = v; } };
        return {
            hasEnchantment: id => item.book.some(e => e.type.id === id),
            removeEnchantment: id => { item.book = item.book.filter(e => e.type.id !== id); },
            getEnchantments: () => [...item.book], addEnchantments: l => { item.book.push(...l); }, addEnchantment: e => { item.book.push(e); }
        };
    }
}`;
const ui = `
export const shown = { buttons: [], pick: 0, before() {} };
export class ActionFormData {
    constructor() { shown.buttons = []; }
    title() { return this; }
    body() { return this; }
    button(b) { shown.buttons.push(b.rawtext.map(r => r.translate ?? r.text).join("")); return this; }
    async show() { shown.before(); return shown.pick === undefined ? { canceled: true } : { canceled: false, selection: shown.pick }; }
}`;
registerHooks({ resolve(name, context, next) {
    const mock = { "@minecraft/server": server, "@minecraft/server-ui": ui }[name];
    if (!mock) return next(name, context);
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mock) };
} });
const { world, system, ItemStack } = await import("@minecraft/server");
await import("../BP/scripts/itemBehaviour/requiemArmour.js");
const { openHymn } = await import("../BP/scripts/itemBehaviour/requiemRestore.js");
const { shown } = await import("@minecraft/server-ui");
const { dominionBonus, blastDamage } = await import("../BP/scripts/itemBehaviour/requiemRules.js");

let next = 0;
function player(worn = {}) {
    const gear = { ...worn }, bag = Array(36).fill(undefined), dropped = [];
    const dimension = { spawnItem: i => dropped.push(i), playSound() {}, getEntities: () => dropped.map(itemStack => ({ getComponent: () => ({ itemStack }) })) };
    const container = { size: 36, getItem: i => bag[i]?.clone(), setItem: (i, v) => { bag[i] = v; },
        addItem(v) { const i = bag.indexOf(undefined); if (i < 0) return v; bag[i] = v; } };
    return { id: "p" + next++, typeId: "minecraft:player", isValid: true, location: { x: 0, y: 0, z: 0 }, dimension, gear, bag, dropped, health: 20, tags: new Set(), messages: [],
        sendMessage(m) { this.messages.push(m); }, playSound() {}, removeTag(t) { this.tags.delete(t); },
        getComponent(name) {
            if (name === "minecraft:equippable") return { getEquipment: s => gear[s]?.clone(), setEquipment: (s, v) => { gear[s] = v; } };
            if (name === "minecraft:inventory") return { container };
            if (name === "minecraft:health") return { currentValue: this.health };
        } };
}
const piece = (name, damage = 0, book = [], lore = []) => {
    const item = new ItemStack("mm:demon_" + name);
    item.damage = damage; item.lore = lore;
    item.book = book.map(([id, level]) => ({ type: { id }, level }));
    return item;
};
const hurt = (p, during) => { world.beforeEvents.entityHurt.emit({ hurtEntity: p }); during?.(); system.tick(); };

test("definitions", () => {
    const atlas = JSON.parse(readFileSync(new URL("RP/textures/item_texture.json", root)).toString().replace(/^ *\/\/.*$/gm, "")).texture_data;
    for (const [i, name] of pieces.entries()) {
        const c = json(`BP/items/demon_armour/demon_${name}.json`)["minecraft:item"].components;
        assert.equal(c["minecraft:durability"].max_durability, 666);
        assert.equal(c["minecraft:wearable"].protection, [3, 8, 6, 3][i]); // Bedrock Reimagined expects this
        assert.ok(c["minecraft:tags"].tags.includes("mm:requiem_armour"));
        const d = json(`BP/items/requiem/degraded_requiem_${name}.json`)["minecraft:item"].components;
        for (const part of ["wearable", "durability", "enchantable"]) assert.equal(d["minecraft:" + part], undefined);
        const icon = atlas[d["minecraft:icon"]].textures;
        for (const end of [".png", "_mer.png", ".texture_set.json"]) assert.ok(existsSync(new URL("RP/" + icon + end, root)));
        const look = json(`RP/attachables/demon/demon_${name}.json`)["minecraft:attachable"].description.textures.default;
        assert.ok(existsSync(new URL("RP/" + look + ".png", root)));
        for (const lang of ["en_US", "es_ES", "fr_FR", "de_DE", "pt_BR", "ru_RU", "zh_CN"]) {
            const lines = readFileSync(new URL(`RP/texts/${lang}.lang`, root)).toString().split(/\r?\n/);
            for (const id of ["demon_", "bound_demon_", "degraded_requiem_"]) assert.equal(lines.filter(l => l.startsWith(`item.mm:${id}${name}=`)).length, 1);
        }
    }
});

test("Unbreaking and Mending come off, everything else stays", () => {
    const p = player({ Head: piece("helmet", 0, [["mending", 1], ["protection", 4]]) });
    p.bag[5] = piece("boots", 3, [["unbreaking", 3], ["feather_falling", 4]], ["§6Unbreaking IV§r", "§r§7Dominion I"]);
    world.afterEvents.playerInventoryItemChange.emit({ player: p });
    assert.deepEqual(p.gear.Head.book.map(e => e.type.id), ["protection"]);
    assert.deepEqual(p.bag[5].book.map(e => e.type.id), ["feather_falling"]);
    assert.deepEqual(p.bag[5].lore, ["§r§7Dominion I"]);
    assert.equal(p.bag[5].damage, 3);
    assert.equal(p.messages.length, 1);
    world.afterEvents.playerInventoryItemChange.emit({ player: p });
    assert.equal(p.messages.length, 1);
});

test("a piece the game breaks comes back degraded with its enchantments recorded", () => {
    const p = player({ Head: piece("helmet", 660, [["protection", 4], ["fire_protection", 2]], ["§r§6Ancient Bark 0/3 Repairs Left", "§6Protection V§r"]), Chest: piece("chestplate", 100) });
    p.gear.Head.nameTag = "Crown";
    hurt(p, () => { p.gear.Head = undefined; });
    const got = p.bag[0];
    assert.equal(got.typeId, "mm:degraded_requiem_helmet");
    assert.equal(got.nameTag, "Crown");
    assert.deepEqual(JSON.parse(got.props["mm:enchantments"]), [{ id: "protection", level: 4 }, { id: "fire_protection", level: 2 }]);
    assert.deepEqual(got.lore, ["§r§cToo damaged to wear", "§r§7Protection IV", "§r§7Fire Protection II", "§6Protection V§r"]);
    assert.equal(p.gear.Chest.typeId, "mm:demon_chestplate");
});

test("a piece on its last use converts, one with uses left does not", () => {
    const p = player({ Legs: piece("leggings", 650), Feet: piece("boots", 640) });
    hurt(p, () => { p.gear.Legs.damage = 665; p.gear.Feet.damage = 650; });
    assert.equal(p.gear.Legs, undefined);
    assert.equal(p.bag[0].typeId, "mm:degraded_requiem_leggings");
    assert.equal(p.gear.Feet.damage, 650);
});

test("nothing is duplicated when armour is taken off, replaced or dropped on death", () => {
    let p = player({ Head: piece("helmet", 600) });
    hurt(p, () => { p.bag[3] = p.gear.Head; p.gear.Head = undefined; });
    assert.equal(p.bag.filter(Boolean).length, 1);
    p = player({ Head: piece("helmet", 600) });
    p.health = 20;
    hurt(p, () => { p.health = 0; p.dropped.push(p.gear.Head); p.gear.Head = undefined; });
    assert.equal(p.dropped.length, 1);
    p = player({ Head: piece("helmet", 100) });
    hurt(p, () => { p.gear.Head = undefined; });
    assert.equal(p.bag.filter(Boolean).length + p.dropped.length, 0);
});

test("broken by the killing blow, or with a full inventory, it drops instead", () => {
    let p = player({ Head: piece("helmet", 665) });
    hurt(p, () => { p.health = 0; p.gear.Head = undefined; });
    assert.deepEqual(p.dropped.map(i => i.typeId), ["mm:degraded_requiem_helmet"]);
    p = player({ Head: piece("helmet", 665) });
    p.bag.fill(new ItemStack("minecraft:dirt"));
    hurt(p, () => { p.gear.Head = undefined; });
    assert.deepEqual(p.dropped.map(i => i.typeId), ["mm:degraded_requiem_helmet"]);
});

test("old bound pieces are freed on joining", () => {
    const old = new ItemStack("mm:bound_demon_boots");
    old.damage = 40; old.nameTag = "§vHooves§r"; old.book = [{ type: { id: "mending" }, level: 1 }, { type: { id: "protection" }, level: 3 }];
    const p = player({ Feet: old });
    p.tags.add("mm:demon_armour");
    world.afterEvents.playerSpawn.emit({ player: p, initialSpawn: true });
    assert.equal(p.gear.Feet.typeId, "mm:demon_boots");
    assert.equal(p.gear.Feet.damage, 40);
    assert.equal(p.gear.Feet.nameTag, "Hooves");
    assert.deepEqual(p.gear.Feet.book.map(e => e.type.id), ["protection"]);
    assert.equal(p.tags.size, 0);
});

test("Dominion counts worn pieces in their own slots", () => {
    for (let n = 0; n <= 4; n++) {
        const p = player(Object.fromEntries(slots.slice(0, n).map((s, i) => [s, piece(pieces[i])])));
        assert.ok(Math.abs(dominionBonus(p) - (1 + 0.15 * n)) < 1e-9);
    }
    assert.equal(dominionBonus({ typeId: "mm:guardian_myth" }), 1);
    const full = player(Object.fromEntries(slots.map((s, i) => [s, piece(pieces[i])]))), mob = {};
    assert.equal(blastDamage(full, mob, "entityExplosion", 10), 16);
    for (const cause of ["entityAttack", "lightning", "fire", "freezing", "wither", "fall"]) assert.equal(blastDamage(full, mob, cause, 10), 10);
    assert.equal(blastDamage(full, full, "entityExplosion", 10), 10);
});

// Hymn of Renewal
function singer(worn, amount = 1) {
    const p = player(worn);
    p.selectedSlotIndex = 0;
    p.getGameMode = () => "Survival";
    p.bag[0] = Object.assign(new ItemStack("mm:hymn_of_renewal"), { amount });
    shown.pick = 0;
    shown.before = () => {};
    return p;
}

test("a Hymn fully repairs the chosen piece and keeps everything else", async () => {
    const p = singer({ Head: piece("helmet", 600, [["protection", 4]], ["§6Protection V§r"]), Chest: piece("chestplate") }, 3);
    p.bag[4] = piece("boots", 12);
    shown.pick = 1;
    await openHymn(p);
    assert.deepEqual(shown.buttons, ["item.mm:demon_helmet\n66 / 666", "item.mm:demon_boots\n654 / 666"], "whole pieces are not offered");
    assert.equal(p.bag[4].damage, 0);
    assert.equal(p.gear.Head.damage, 600);
    assert.equal(p.bag[0].amount, 2);
    shown.pick = 0;
    await openHymn(p);
    assert.equal(p.gear.Head.damage, 0);
    assert.deepEqual(p.gear.Head.book.map(e => e.type.id), ["protection"]);
    assert.deepEqual(p.gear.Head.lore, ["§6Protection V§r"]);
});

test("a Hymn restores a degraded piece with its name, enchantments and gold line", async () => {
    const p = singer({ Head: piece("helmet", 665, [["protection", 4], ["respiration", 3]], ["§6Protection V§r"]) });
    p.gear.Head.nameTag = "Crown";
    hurt(p, () => { p.gear.Head = undefined; });
    assert.equal(p.bag[1].typeId, "mm:degraded_requiem_helmet");
    await openHymn(p);
    assert.deepEqual(shown.buttons, ["item.mm:demon_helmet\nDegraded"]);
    const got = p.bag[1];
    assert.equal(got.typeId, "mm:demon_helmet");
    assert.equal(got.damage, 0);
    assert.equal(got.nameTag, "Crown");
    assert.deepEqual(got.book.map(e => [e.type.id, e.level]), [["protection", 4], ["respiration", 3]]);
    assert.deepEqual(got.lore, ["§6Protection V§r"]);
    assert.equal(p.bag[0], undefined, "the last Hymn is used up");
});

test("nothing is used up when there is nothing to repair, the menu closes or the inventory changes", async () => {
    const kept = p => assert.equal(p.bag[0]?.amount, 1);
    let p = singer({ Head: piece("helmet") });
    await openHymn(p);
    kept(p);
    p = singer({ Head: piece("helmet", 5) });
    shown.pick = undefined;
    await openHymn(p);
    kept(p);
    assert.equal(p.gear.Head.damage, 5);
    p = singer({ Head: piece("helmet", 5) });
    shown.before = () => { p.gear.Head = undefined; };
    await openHymn(p);
    kept(p);
    p = singer({ Head: piece("helmet", 5) });
    shown.before = () => { p.bag[0] = undefined; };
    await openHymn(p);
    assert.equal(p.gear.Head.damage, 5, "no Hymn, no repair");
});

test("a damaged record still gives the armour back", async () => {
    const p = singer({});
    p.bag[2] = new ItemStack("mm:degraded_requiem_boots");
    p.bag[2].props = { "mm:enchantments": '[{"id":"gone","level":1},{"id":"feather_falling","level":4}]', "mm:special_lore": "{" };
    await openHymn(p);
    assert.equal(p.bag[2].typeId, "mm:demon_boots");
    assert.deepEqual(p.bag[2].book.map(e => e.type.id), ["feather_falling"]);
});

test("Hymn recipe", () => {
    const r = json("BP/recipes/demon_armour/hymn_of_renewal.json")["minecraft:recipe_shaped"];
    assert.deepEqual(r.pattern, [" H ", "EBC", " H "]);
    assert.deepEqual(r.key, { H: { item: "5fs_br:ironclad_hide" }, E: { item: "panascais_end:enderite_ingot" }, B: { item: "5fs_br:malgoreth_core" }, C: { item: "5fs_br:compact_cobalt_ingot" } });
});
