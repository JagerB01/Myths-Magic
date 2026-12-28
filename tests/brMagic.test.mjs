// node --test tests/brMagic.test.mjs. Runs the real magic scripts against a small Bedrock mock.
// Set BR_SCRIPT to a BR scripts/imports.js to test its real mana bridge instead of the copy below.
import { registerHooks } from "node:module";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const root = new URL("../BP/scripts/", import.meta.url).href;
const server = `
const deep = () => { const subs = []; return { subscribe: f => (subs.push(f), f), emit: e => subs.forEach(f => f(e)) }; };
const events = () => new Proxy({}, { get: (t, k) => t[k] ??= deep() });
const boards = new Map();
export const BlockTypes = { get: () => undefined };
class Board { scores = new Map();
  hasParticipant(p) { return this.scores.has(p?.id); } getScore(p) { return this.scores.get(p.id); }
  addScore(p, v) { this.setScore(p, (this.getScore(p) ?? 0) + v); }
  setScore(p, v) { if (!Number.isInteger(v)) throw Error("not an integer"); this.scores.set(p.id, v); } }
export const world = { beforeEvents: events(), afterEvents: events(), players: [],
  getPlayers: () => world.players, getAllPlayers: () => world.players, gameRules: {},
  scoreboard: { getObjective: id => boards.get(id), addObjective: id => (boards.set(id, new Board()), boards.get(id)), clear: () => boards.clear() } };
let next = 1; const jobs = new Map();
export const system = { currentTick: 0, beforeEvents: events(), afterEvents: events(), sent: [], casts: [], sendScriptEvent(id, m) { if (id === "mm:skill_action") this.sent.push(JSON.parse(m)); if (id === "msfm:magic_cast") this.casts.push(JSON.parse(m)); },
  run: f => system.runTimeout(f, 1),
  runTimeout(f, d = 1) { jobs.set(next, { f, at: system.currentTick + Math.max(1, d) }); return next++; },
  runInterval(f, d = 1) { jobs.set(next, { f, at: system.currentTick + d, every: d }); return next++; },
  clearRun: id => jobs.delete(id), clearAll: () => jobs.clear(), pending: () => [...jobs.values()],
  advance(n) { while (n--) { system.currentTick++;
    for (const [id, j] of [...jobs]) if (jobs.has(id) && j.at <= system.currentTick) {
      if (j.every) j.at += j.every; else jobs.delete(id); j.f(); } } } };
const maxDamage = id => id === "mm:scroll" ? 8 : id.includes("staff") ? 250 : 0;
export class ItemStack {
  constructor(typeId, amount = 1) { Object.assign(this, { typeId, amount, props: {}, lore: [], damage: 0, ench: [] }); }
  clone() { return Object.assign(new ItemStack(this.typeId, this.amount), { props: { ...this.props }, lore: [...this.lore], damage: this.damage, ench: [...this.ench], nameTag: this.nameTag }); }
  hasTag(t) { return t === "mm:staff" ? this.typeId.startsWith("mm:staff") : t === "mm:spell_caster" && /^mm:(scroll$|staff|.*spell_book)/.test(this.typeId); }
  getDynamicProperty(k) { return this.props[k]; }
  setDynamicProperty(k, v) { if (v === undefined || v === null) delete this.props[k]; else this.props[k] = v; }
  getDynamicPropertyIds() { return Object.keys(this.props); }
  setLore(l = []) { this.lore = l; } getLore() { return this.lore; }
  getComponent(n) { n = n.replace("minecraft:", ""); const item = this;
    if (n === "durability") return maxDamage(this.typeId) ? { get damage() { return item.damage; }, set damage(v) { if (v < 0) throw Error("bad damage"); item.damage = v; }, maxDurability: maxDamage(this.typeId) } : undefined;
    if (n === "enchantable") return { getEnchantments: () => item.ench, getEnchantment: () => undefined, canAddEnchantment: () => true, addEnchantment: e => item.ench.push(e), removeEnchantment: id => { item.ench = item.ench.filter(e => e.type.id !== id); } };
    if (n === "mm:staff") return this.typeId.startsWith("mm:staff") ? {} : undefined;
    if (n === "cooldown") return { cooldownCategory: "spell" }; } }
const stub = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : k === "then" ? undefined : stub, apply: () => stub, construct: () => stub });
export const DimensionTypes = { getAll: () => [] }, TicksPerSecond = 20,
  BlockPermutation = stub, BlockVolume = stub, ButtonState = stub, Enchantment = stub, EnchantmentType = stub, EntityDamageCause = stub, GameMode = stub, InputButton = stub, ItemLockMode = stub, ItemTypes = stub, MolangVariableMap = stub, StructureSaveMode = stub, InputPermissionCategory = stub, CommandPermissionLevel = stub, CustomCommandParamType = stub, CustomCommandStatus = stub;`;
const ui = `export const forms = []; export const answers = [];
class Form { labels = []; title(t) { this.t = t; return this; } body(b) { this.b = b; return this; } button(b) { this.labels.push(b); return this; }
  label() { return this; } divider() { return this; } slider() { return this; }
  show() { forms.push(this); const a = answers.shift(); if (a === undefined) return Promise.resolve({ canceled: true });
    const i = this.labels.findIndex(l => l === a); if (i < 0) throw Error("no button " + a + " in " + this.labels); return Promise.resolve({ canceled: false, selection: i }); } }
export { Form as ActionFormData, Form as ModalFormData, Form as MessageFormData };`;
const mocks = { "@minecraft/server": server, "@minecraft/server-ui": ui };
registerHooks({ resolve(name, context, next) {
    if (Object.hasOwn(mocks, name)) return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks[name]) };
    return next(/^(\.|file:|data:|node:)/.test(name) ? name : root + name, context);
} });

const { world, system, ItemStack } = await import("@minecraft/server");
const { forms, answers } = await import("@minecraft/server-ui");
await import(root + "main.js"); // the whole pack must load in its real order
const packTimers = system.pending();
system.clearAll(); // other systems' timers are not under test
const { brMana, brSpells, craftedScrolls, makeScroll } = await import(root + "magicSystem/brMagic.js");
const parts = {}, blocks = {};
system.beforeEvents.startup.emit({
    itemComponentRegistry: { registerCustomComponent: (n, c) => { parts[n] = c; } },
    blockComponentRegistry: { registerCustomComponent: (n, c) => { blocks[n] = c; } },
    customCommandRegistry: { registerEnum() { }, registerCommand() { } }, dimensionRegistry: { registerCustomDimension() { } }
});

if (process.env.BR_SCRIPT) {
    const text = readFileSync(process.env.BR_SCRIPT, "utf8");
    const from = text.indexOf("var sharedManaSent"), to = text.indexOf("function Po(e12)", from);
    assert.ok(from > 0 && to > from);
    new Function("xr", "Ao", "lt", "Po", "Li", text.slice(from, to))(world, system, () => world.players, () => { }, 15);
} else {
    system.runInterval(() => {
        const get = id => world.scoreboard.getObjective(id) ?? world.scoreboard.addObjective(id);
        for (const p of world.players) {
            const spend = get("5fs_br.spend"), used = spend.hasParticipant(p) ? spend.getScore(p) : 0;
            p.props["5fs:mana"] = Math.min(Math.max(p.props["5fs:maxMana"], p.props["5fs:mana"]), Math.max(0, p.props["5fs:mana"] - used / 100));
            spend.setScore(p, 0);
            get("5fs_br.mana").setScore(p, Math.floor(p.props["5fs:mana"] * 100 + 1e-6));
        }
    }, 1);
}

let count = 0, p;
function player(mana = 15) {
    const slots = Array(36).fill(undefined), tags = new Set(["mm:been_loaded"]);
    const self = {
        id: "p" + ++count, typeId: "minecraft:player", nameTag: "P", isValid: true, selectedSlotIndex: 0, health: 20, mode: "Survival",
        props: { "5fs:mana": mana, "5fs:maxMana": 100 }, worn: {}, kicks: [], messages: [], slots, tags, location: { x: 0, y: 0, z: 0 },
        scoreboardIdentity: undefined, dimension: { playSound() { }, spawnParticle() { }, spawnItem() { }, id: "o" },
        hasTag: t => tags.has(t), addTag: t => tags.add(t), removeTag: t => tags.delete(t), getTags: () => [...tags],
        getDynamicProperty: k => self.props[k], setDynamicProperty: (k, v) => { self.props[k] = v; },
        getGameMode: () => self.mode, sendMessage: m => self.messages.push(m), playSound() { }, playAnimation() { }, runCommand() { },
        startItemCooldown() { }, getItemCooldown: () => 0, addEffect() { }, getEffect() { }, applyKnockback: (h, v) => self.kicks.push([h, v]),
        getViewDirection: () => ({ x: 1, y: 0, z: 0 }), getHeadLocation: () => ({ x: 0, y: 1, z: 0 }), matches: () => false,
        getComponent(n) {
            n = n.replace("minecraft:", "");
            if (n === "inventory") return { inventorySize: 36, container };
            if (n === "health") return { get currentValue() { return self.health; }, defaultValue: 20, setCurrentValue: v => { self.health = v; } };
            if (n === "equippable") return {
                getEquipment: s => s === "Mainhand" ? container.getItem(self.selectedSlotIndex) : self.worn[s],
                setEquipment: (s, i) => { if (s === "Mainhand") container.setItem(self.selectedSlotIndex, i); else self.worn[s] = i; },
                getEquipmentSlot: () => ({ getItem: () => container.getItem(self.selectedSlotIndex) })
            };
        }
    };
    const container = {
        size: 36, getItem: i => slots[i]?.clone(),
        setItem(i, item) {
            slots[i] = item?.clone();
            system.run(() => world.afterEvents.playerInventoryItemChange.emit({ player: self, slot: i, itemStack: slots[i]?.clone() }));
        },
        addItem(item) {
            const i = slots.findIndex(s => !s);
            if (i < 0) return item;
            container.setItem(i, item);
        },
        getSlot: i => ({ isValid: true, hasItem: () => !!slots[i], get typeId() { return slots[i].typeId; }, get amount() { return slots[i].amount; },
            getItem: () => slots[i]?.clone(), setItem: item => container.setItem(i, item), hasTag: t => slots[i].hasTag(t) })
    };
    self.container = container;
    world.players = [self];
    system.advance(2);
    return self;
}
const block = (typeId = "mm:orb_ponderer", charge) => {
    let power = charge;
    const b = { typeId, isValid: true, location: {}, dimension: { playSound() { }, spawnItem() { } }, above: () => b, center: () => ({}),
        get permutation() { return { getState: () => power, withState: (k, v) => v }; }, setPermutation: v => { power = v; }, get power() { return power; } };
    return b;
};
const settle = async () => { for (let i = 0; i < 12; i++) { await null; await new Promise(r => setImmediate(r)); system.advance(1); } };
const craft = (b, ...picks) => { answers.push(...picks); blocks[b.typeId].onPlayerInteract({ player: p, block: b }); return settle(); };
const hand = () => p.slots[0];
const give = (i, id, n = 1) => { p.container.setItem(i, new ItemStack(id, n)); system.advance(2); };
const use = () => { const item = p.container.getItem(0);
    if (item.typeId === "mm:scroll") parts["mm:scroll"].onUse({ source: p, itemStack: item });
    else if (item.hasTag("mm:staff")) world.afterEvents.playerSwingStart.emit({ player: p, heldItemStack: item, swingSource: "Attack" });
    else parts["mm:magic_book"].onUse({ source: p, itemStack: item });
    system.advance(6); };
const has = id => p.slots.reduce((n, i) => n + (i?.typeId === id ? i.amount : 0), 0);
beforeEach(() => { p = player(); forms.length = answers.length = 0; });

test("a crafted scroll becomes Dash I, casts free and breaks after 8 uses", () => {
    give(0, "mm:dash_scroll");
    assert.equal(hand().typeId, "mm:scroll");
    assert.deepEqual([hand().props["mm:spell"], hand().props["mm:level"]], ["mm:dash", 1]);
    for (let i = 0; i < 8; i++) use();
    assert.equal(p.kicks.length, 8);
    assert.equal(hand(), undefined);
    assert.equal(p.props["5fs:mana"], 15);
});

test("staff: made from a full scroll, costs BR mana, wears, upgrades keeping wear, repairs with a scroll", async () => {
    const b = block();
    give(0, "mm:staff"); give(1, "mm:dash_scroll");
    await craft(b, "Add Spell", "Dash I", "Yes");
    assert.equal(hand().typeId, "mm:staff_air");
    assert.equal(has("mm:scroll"), 0);
    assert.match(hand().lore[1], /Dash I$/);
    use();
    assert.equal(p.kicks.length, 1);
    assert.equal(p.props["5fs:mana"], 12);
    assert.equal(hand().damage, 2);

    await craft(b, "Upgrade to II", "Upgrade");
    assert.equal(hand().props["mm:level"], 1, "no materials, no upgrade");
    give(2, "5fs_br:enchanted_scroll"); give(3, "5fs_br:rune_of_tides", 5); give(4, "5fs_br:rune_of_beasts", 1);
    await craft(b, "Upgrade to II", "Upgrade");
    assert.equal(hand().props["mm:level"], 2);
    assert.equal(hand().damage, 2, "wear is kept");
    assert.match(hand().lore[0], /4 Mana/);
    assert.deepEqual([has("5fs_br:enchanted_scroll"), has("5fs_br:rune_of_tides"), has("5fs_br:rune_of_beasts"), b.power], [0, 4, 0, undefined]);
    use();
    assert.equal(p.props["5fs:mana"], 8);

    p.slots[0].damage = 200;
    await craft(b, "Repair", "Repair");
    assert.equal(hand().damage, 200, "no scroll, no repair");
    give(1, "mm:dash_scroll");
    await craft(b, "Repair", "Repair");
    assert.equal(hand().damage, 137);
    assert.equal(has("mm:scroll"), 0);
});

test("book: permanent, costs mana and a rune, and holds only Dash", async () => {
    const b = block();
    give(0, "mm:spell_book"); give(1, "mm:dash_scroll");
    await craft(b, "Add Spell", "Dash I", "Yes");
    assert.equal(hand().props["mm:spell_1"], "mm:dash");
    assert.equal(hand().typeId, "mm:dash_spell_book");
    use();
    assert.equal(p.kicks.length, 0);
    assert.match(p.messages.at(-1), /Rune of Tides/);
    give(2, "5fs_br:rune_of_tides", 2);
    use(); use(); use();
    assert.equal(p.kicks.length, 2);
    assert.equal(has("5fs_br:rune_of_tides"), 0);
    assert.equal(p.props["5fs:mana"], 9);
    forms.length = 0;
    await craft(b);
    assert.deepEqual(forms[0].labels, ["Swap Spell", "Upgrade to II", "Remove Spell", "Spell Info"]);
});

test("a used scroll cannot make a staff", async () => {
    const b = block();
    give(0, "mm:staff"); give(1, "mm:dash_scroll");
    p.slots[1].damage = 1;
    await craft(b, "Add Spell", "§cDash (used)");
    assert.equal(hand().typeId, "mm:staff");
    assert.equal(has("mm:scroll"), 1);
});

test("scroll upgrade needs every charge", async () => {
    const b = block();
    give(0, "mm:dash_scroll");
    give(2, "5fs_br:enchanted_scroll"); give(3, "5fs_br:rune_of_tides"); give(4, "5fs_br:rune_of_beasts");
    use();
    await craft(b);
    assert.deepEqual(forms[0].labels, ["Spell Info"]);
    p.slots[0].damage = 0;
    await craft(b, "Upgrade to II", "Upgrade");
    assert.equal(hand().props["mm:level"], 2);
});

test("not enough mana, missing BR, creative and rapid clicks", () => {
    give(0, "mm:staff_air");
    p.slots[0].props = { "mm:spell": "mm:dash", "mm:level": 3 };
    p.props["5fs:mana"] = 4; system.advance(2);
    use();
    assert.equal(p.kicks.length, 0);
    p.props["5fs:mana"] = 100; system.advance(2);
    const item = p.container.getItem(0);
    for (let i = 0; i < 3; i++) world.afterEvents.playerSwingStart.emit({ player: p, heldItemStack: item, swingSource: "Attack" });
    assert.equal(p.kicks.length, 1, "one click, one cast");
    assert.equal(brMana(p), 95, "pending spending counts straight away");
    system.advance(6);
    p.mode = "Creative"; use(); p.mode = "Survival";
    assert.equal(p.props["5fs:mana"], 95);
    world.scoreboard.clear();
    world.players = [];
    use();
    assert.match(p.messages.at(-1), /Bedrock Reimagined/);
});

test("cast time: pays at the end, and switching item cancels for free", () => {
    give(0, "mm:staff_air");
    p.slots[0].props = { "mm:spell": "mm:dash", "mm:level": 1 };
    p.tags.add("mm:test_cast_time");
    use();
    assert.equal(p.kicks.length, 0);
    p.selectedSlotIndex = 1; system.advance(30);
    assert.equal(p.kicks.length, 0);
    assert.equal(p.props["5fs:mana"], 15);
    p.selectedSlotIndex = 0;
    use(); system.advance(12);
    assert.equal(p.kicks.length, 0);
    system.advance(10);
    assert.equal(p.kicks.length, 1);
    assert.equal(p.props["5fs:mana"], 12);
});

test("an old staff becomes level I once", () => {
    give(0, "mm:staff_air");
    p.slots[0].props = { "mm:spell": "mm:launch" };
    p.container.setItem(0, p.container.getItem(0));
    system.advance(5);
    assert.equal(hand().props["mm:level"], 1);
    assert.match(hand().lore[0], /5 Mana/);
});

test("an old three-spell book keeps one spell and returns the rest as scrolls, once", async () => {
    give(0, "mm:spell_book");
    p.slots[0].props = { "mm:spell_1": "mm:burst", "mm:level_1": 2, "mm:xp_1": 40, "mm:spell_2": "mm:hurricane", "mm:level_2": 3, "mm:spell_3": "mm:burst", "mm:level_3": 1 };
    await craft(block());
    assert.deepEqual([hand().props["mm:spell_1"], hand().props["mm:level_1"], hand().props["mm:spell_2"], hand().props["mm:xp_1"]], ["mm:burst", 2, undefined, undefined]);
    system.advance(10);
    await craft(block());
    assert.deepEqual(p.slots.slice(1).filter(Boolean).map(s => [s.props["mm:spell"], s.props["mm:level"]]), [["mm:hurricane", 2], ["mm:burst", 1]]);
});

const ids = Object.keys(brSpells);
const wait = () => system.advance(80);
test("all 33 spells: costs, scrolls, staffs, books, levels and wear", () => {
    assert.equal(ids.length, 33);
    const oldLimit = p.props["5fs:maxMana"];
    for (const id of ids) for (let level = 1; level <= brSpells[id].mana.length; level++) {
        const data = brSpells[id];
        for (const kind of ["scroll", "staff", "book"]) {
            p = player(100);
            p.dimension = new Proxy(p.dimension, { get: (t, k) => t[k] ?? (k === "isChunkLoaded" ? () => true : k === "getEntities" || k === "getPlayers" ? () => [] : k === "getBlock" || k === "getTopmostBlock" ? () => air : k === "spawnEntity" ? () => entity : () => { }) });
            Object.assign(p, { health: 10, getEntitiesFromViewDirection: () => [], getBlockFromViewDirection: () => undefined, getEntities: () => [], getRotation: () => ({ x: 0, y: 0 }), getVelocity: () => ({ x: 0, y: 0, z: 0 }), applyDamage() { }, removeEffect() { }, extinguishFire() { }, isOnGround: true });
            if (kind === "scroll") p.container.setItem(0, makeScroll(id, level));
            else {
                give(0, kind === "staff" ? "mm:staff_air" : "mm:spell_book");
                p.slots[0].props = kind === "staff" ? { "mm:spell": id, "mm:level": level, "mm:br_lore": `${id}:${level}` } : { "mm:spell_1": id, "mm:level_1": level, "mm:br_lore": `${id}:${level}` };
                give(1, data.bookRune.id, 9);
            }
            system.advance(3);
            use();
            const paid = () => Math.round((100 - brMana(p)) * 100) / 100;
            if (kind !== "scroll" && data.cast[level - 1] > 0) assert.equal(paid(), 0, `${id} ${kind} pays after the cast time`);
            wait();
            const failed = ["mm:swap", "mm:teleport"].includes(id); // no target in this empty world
            assert.equal(paid(), kind === "scroll" ? 0 : failed ? data.mana[level - 1] / 2 : data.mana[level - 1], `${id} ${level} ${kind}`);
            if (kind === "book") assert.equal(has(data.bookRune.id), 9 - (failed ? 0 : data.bookRune.count), id);
            if (kind === "staff") assert.ok(hand().damage >= 2 && hand().damage <= 8, id);
            if (kind === "scroll") assert.ok(hand().damage >= 1 && hand().damage <= 4, id);
        }
    }
});
const entity = new Proxy({ isValid: true, gravity: 0, tryTeleport: () => true }, { get: (t, k) => t[k] ?? (() => entity) });
const air = { typeId: "minecraft:air", isAir: true, isLiquid: false, y: 0, location: { x: 0, y: 0, z: 0 }, setType() { }, above: () => air };

test("every craftable spell upgrades to its last level with the right scrolls and runes", async () => {
    for (const [item, id] of Object.entries(craftedScrolls)) {
        p = player();
        give(0, item);
        assert.equal(hand().props["mm:spell"], id);
        for (let next = 2; next <= brSpells[id].mana.length; next++) {
            give(1, brSpells[id].upgrade[next].id);
            brSpells[id].runes.forEach((r, i) => give(2 + i, r.id));
            const label = "Upgrade to " + "I".repeat(next);
            await craft(block(), label, "Upgrade");
            assert.equal(hand().props["mm:level"], next, id);
            assert.equal(p.slots.filter(Boolean).length, 1, id + " uses everything");
        }
        forms.length = 0;
        await craft(block());
        assert.deepEqual(forms[0].labels, ["Spell Info"]);
    }
});

test("scroll crafting, upgrades and Booze bottles are reported once to MineScape", async () => {
    const sent = () => system.sent.splice(0).map(m => { assert.equal(m.playerId, p.id); return [m.action, m.id]; });
    for (const [item, id] of Object.entries(craftedScrolls)) {
        p = player(); system.sent.length = 0;
        give(0, item); system.advance(5);
        assert.deepEqual(sent(), [["scroll_craft", `5fs_br:${brSpells[id].tier}_scroll`]]);
        p.container.setItem(5, p.container.getItem(0)); p.container.setItem(0); system.advance(5);
        assert.deepEqual(sent(), [], "moving a scroll");
        p.container.setItem(0, p.container.getItem(5)); p.container.setItem(5); system.advance(5);
        await craft(block(), "Upgrade to II", "Upgrade");
        assert.deepEqual(sent(), [], "no materials");
        give(1, brSpells[id].upgrade[2].id);
        brSpells[id].runes.forEach((r, i) => give(2 + i, r.id));
        await craft(block(), "Upgrade to II", "Upgrade");
        assert.deepEqual(sent(), [["spell_upgrade", brSpells[id].upgrade[2].id]]);
    }
    p = player(); p.mode = "Creative"; system.sent.length = 0;
    give(0, "mm:dash_scroll"); await craft(block(), "Upgrade to II", "Upgrade");
    assert.deepEqual(sent(), []);

    p = player();
    const props = { "mm:mood": 4, "mm:potion": "haste" };
    const booze = { typeId: "mm:booze", location: p.location, dimension: p.dimension, getProperty: k => props[k], setProperty: (k, v) => { props[k] = v; }, setDynamicProperty() { }, triggerEvent() { } };
    const bottle = () => { give(0, "mm:amethyst_bottle"); world.afterEvents.playerInteractWithEntity.emit({ player: p, target: booze, beforeItemStack: p.container.getItem(0), itemStack: p.container.getItem(0) }); system.advance(3); };
    bottle();
    assert.deepEqual(sent(), [["booze_bottle", "mm:booze_potion_haste"]]);
    bottle();
    assert.deepEqual(sent(), [], "nothing brewed");
});

test("swap, remove, spell info, and loot-only spells", async () => {
    const b = block();
    give(0, "mm:staff_air");
    p.slots[0].props = { "mm:spell": "mm:dash", "mm:level": 1 };
    p.slots[0].damage = 50;
    p.container.setItem(1, makeScroll("mm:hellfire", 3)); system.advance(2);
    await craft(b, "Swap Spell", "Hellfire III", "Yes");
    assert.deepEqual([hand().typeId, hand().props["mm:level"], hand().damage], ["mm:staff_fire", 3, 50]);
    forms.length = 0;
    await craft(b, "Spell Info", "Back");
    assert.deepEqual(forms[0].labels, ["Swap Spell", "Repair", "Remove Spell", "Spell Info", "Design"]);
    await craft(b, "Remove Spell", "Remove");
    assert.deepEqual([hand().typeId, hand().props["mm:spell"], hand().damage], ["mm:staff", undefined, 50]);
});

test("books: each spell has its own item, and older or dyed books turn into it", async () => {
    const b = block(), lang = readFileSync(new URL("../RP/texts/en_US.lang", import.meta.url), "utf8");
    const icons = JSON.parse(readFileSync(new URL("../RP/textures/item_texture.json", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")).texture_data;
    for (const id of Object.keys(brSpells)) {
        const name = id.replace("mm:", "") + "_spell_book";
        const item = JSON.parse(readFileSync(new URL(`../BP/items/spells/books/${name}.json`, import.meta.url), "utf8"))["minecraft:item"];
        assert.equal(item.description.identifier, "mm:" + name);
        assert.ok(item.components["minecraft:tags"].tags.includes("mm:spell_caster"));
        const png = readFileSync(new URL(`../RP/${icons[item.components["minecraft:icon"]].textures}.png`, import.meta.url));
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [16, 16]);
        give(0, "mm:" + name); // from the creative menu, so it has no data yet
        p.container.setItem(0, p.container.getItem(0)); system.advance(5);
        assert.deepEqual([hand().typeId, hand().props["mm:spell_1"], hand().props["mm:level_1"]], ["mm:" + name, id, 1]);
    }
    for (const old of ["mm:spell_book", "mm:red_spell_book"]) {
        give(0, old);
        Object.assign(p.slots[0], { nameTag: "Mine", props: { "mm:spell_1": "mm:burst", "mm:level_1": 2, "mm:br_lore": "mm:burst:2" } });
        p.container.setItem(0, p.container.getItem(0)); system.advance(5);
        assert.deepEqual([hand().typeId, hand().props["mm:level_1"], hand().nameTag], ["mm:burst_spell_book", 2, "Mine"]);
    }
    give(0, "mm:red_spell_book"); p.container.setItem(0, p.container.getItem(0)); system.advance(5);
    assert.equal(hand().typeId, "mm:spell_book");
    give(0, "mm:spell_book"); give(1, "mm:dash_scroll"); give(2, "mm:launch_scroll"); system.advance(5);
    await craft(b, "Add Spell", "Dash I", "Yes");
    await craft(b, "Swap Spell", "Launch I", "Yes");
    assert.deepEqual([hand().typeId, hand().props["mm:spell_1"]], ["mm:launch_spell_book", "mm:launch"]);
    await craft(b, "Remove Spell", "Remove");
    assert.deepEqual([hand().typeId, hand().props["mm:spell_1"], hand().lore.length], ["mm:spell_book", undefined, 0]);
});

const amulet = name => ({ typeId: "mm:" + name, damage: 0, hasTag: t => t === "mm:amulet" || t === "mm:" + name,
    getComponent() { const item = this; return { get damage() { return item.damage; }, set damage(v) { item.damage = v; }, maxDurability: 100 }; } });
test("amulets: cheaper, faster, health cost, and wear", () => {
    const cast = (name, id = "mm:burst") => {
        p = player(50); p.health = 20;
        p.dimension = new Proxy(p.dimension, { get: (t, k) => t[k] ?? (k === "isChunkLoaded" ? () => true : k === "getEntities" ? () => [] : k === "getBlock" ? () => air : () => { }) });
        give(0, "mm:spell_book"); give(1, brSpells[id].bookRune.id, 5);
        p.slots[0].props = { "mm:spell_1": id, "mm:level_1": 3, "mm:br_lore": id + ":3" };
        p.worn.Offhand = amulet(name);
        use();
    };
    cast("shivering_amulet"); system.advance(40);
    assert.equal(p.props["5fs:mana"], 40);
    assert.equal(p.worn.Offhand.damage, 1);
    cast("blazing_amulet"); system.advance(10);
    assert.equal(p.props["5fs:mana"], 50);
    system.advance(6);
    assert.equal(p.props["5fs:mana"], 35, "1.5 seconds becomes 1");
    cast("altered_amulet"); system.advance(40);
    assert.equal(p.health, 18);
});

test("the names of recipes, items and languages match the spell table", () => {
    const read = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
    const seen = new Set();
    for (const [item, id] of Object.entries(craftedScrolls)) {
        const r = JSON.parse(read(`BP/recipes/rune_table/${id.slice(3)}.json`))["minecraft:recipe_shaped"];
        assert.equal(r.result.item, item);
        assert.deepEqual([r.pattern[0][0], r.pattern[0][2], r.pattern[2]], [" ", " ", "   "], "the Rune Table has no corner slots");
        const top = r.key.D?.item ?? "", sides = [r.key.A.item, r.key.C.item].sort().join();
        assert.ok(!seen.has(r.key.B.item + top + sides)); seen.add(r.key.B.item + top + sides);
        assert.equal(JSON.parse(read(`BP/items/spells/crafted/${id.slice(3)}.json`))["minecraft:item"].description.identifier, item);
        for (const l of ["en_US", "de_DE", "es_ES", "fr_FR", "pt_BR", "ru_RU", "zh_CN"]) assert.match(read(`RP/texts/${l}.lang`), new RegExp(`^item\\.${item}=`, "m"));
    }
});

const timer = text => packTimers.filter(j => String(j.f).includes(text)).map(j => j.f);
test("gear regeneration pauses after spending, stops when full, and Reduction drains", () => {
    const [pass] = timer("updateMana(player");
    p.scoreboardIdentity = p; // boards in this mock are keyed by id
    p.props["5fs:mana"] = 50;
    const run = seconds => { for (let i = 0; i < seconds * 4; i++) { pass(); system.advance(5); } };
    run(2);
    assert.equal(p.props["5fs:mana"], 50, "no gear, no bonus");
    p.worn.Offhand = amulet("sparkling_amulet");
    run(2);
    assert.ok(Math.abs(p.props["5fs:mana"] - 52) < 0.3, String(p.props["5fs:mana"]));
    p.props["5fs:mana"] = 40; system.advance(1);
    run(1);
    assert.equal(p.props["5fs:mana"], 40);
    p.props["5fs:mana"] = 99.9; run(5);
    assert.equal(p.props["5fs:mana"], 100);
    world.scoreboard.addObjective("mm:reduction_lvl").setScore(p, 2);
    run(2);
    assert.equal(p.props["5fs:mana"], 96);
});

test("Snowflake drains BR mana by level and stops at zero", () => {
    const [drain] = timer('"mm:snowflake_active"');
    world.getPlayers = ({ tags } = {}) => world.players.filter(x => !tags || tags.every(x.hasTag));
    p.removeEffect = () => { };
    give(0, "mm:staff_ice"); p.slots[0].props = { "mm:spell": "mm:snowflake", "mm:level": 1 };
    for (const [level, perSecond] of [[1, 3], [2, 2], [3, 1.5]]) {
        p.props["5fs:mana"] = 10; system.advance(2);
        p.tags.add("mm:snowflake_active"); p.tags.add("mm:snowflake_active_" + level);
        for (let i = 0; i < 4; i++) { drain(); system.advance(5); }
        assert.ok(Math.abs(10 - perSecond - p.props["5fs:mana"]) < 0.05, `${level}: ${p.props["5fs:mana"]}`);
        p.props["5fs:mana"] = 0; system.advance(2);
        drain();
        assert.ok(!p.tags.has("mm:snowflake_active"));
    }
});

test("staffs are named for their spell, keep a chosen name, and lose Mending", async () => {
    const { convertStaff, nameCaster, removeMending } = await import(root + "magicSystem/staffItems.js");
    const staff = convertStaff(new ItemStack("mm:staff"), "mm:dash", undefined, 1);
    assert.equal(staff.nameTag, "§r§fStaff of Dash");
    assert.equal(convertStaff(staff, "mm:burst", undefined, 1).nameTag, "§r§fStaff of Burst");
    assert.equal(convertStaff(staff, undefined).nameTag, undefined);
    staff.nameTag = "§r§eStaff of Dash"; staff.props["mm:auto_name"] = staff.nameTag; // named by an older version
    assert.equal(nameCaster(staff), true);
    assert.equal(staff.nameTag, "§r§fStaff of Dash");
    staff.nameTag = "Old Faithful";
    assert.equal(nameCaster(staff), false);
    assert.equal(convertStaff(staff, "mm:burst", undefined, 1).nameTag, "Old Faithful");
    staff.ench = [{ type: { id: "mending" }, level: 1 }, { type: { id: "unbreaking" }, level: 3 }];
    assert.equal(removeMending(staff), true);
    assert.deepEqual(staff.ench.map(e => e.type.id), ["unbreaking"]);
    assert.equal(removeMending(staff), false);
});

test("names are coloured by scroll tier, one step per level", async () => {
    const { nameColour } = await import(root + "magicSystem/brMagic.js");
    const colours = id => brSpells[id].mana.map((_, i) => nameColour(id, i + 1)).join("");
    const want = { basic: "§f§a§9", enchanted: "§a§9§u", greater: "§9§u§6", ancient: "§u§6", undefined: "§u§6§c" };
    for (const id of Object.keys(brSpells)) assert.equal(colours(id), want[brSpells[id].tier], id);
    p = player(50);
    give(0, "mm:hellfire_spell_book");
    Object.assign(p.slots[0], { nameTag: undefined, props: { "mm:spell_1": "mm:hellfire", "mm:level_1": 3 } });
    p.container.setItem(0, p.container.getItem(0)); system.advance(5);
    assert.equal(hand().nameTag, "§r§cSpellbook of Hellfire");
    await craft(block(), "Remove Spell", "Remove");
    assert.deepEqual([hand().typeId, hand().nameTag], ["mm:spell_book", undefined]);
});

// Creative menu copies have no lore yet, so their item name carries the whole tooltip.
// WRITE_BOOK_NAMES=1 node --test tests/brMagic.test.mjs rewrites those names after a spell change.
test("creative menu books show the same name and lore as a held level I book", () => {
    p = player(50);
    const dir = new URL("../RP/texts/", import.meta.url), names = {};
    for (const id of Object.keys(brSpells)) {
        give(0, id + "_spell_book");
        p.container.setItem(0, p.container.getItem(0)); system.advance(5);
        assert.equal(hand().lore.length, 2);
        assert.ok(hand().nameTag.startsWith("§r§"));
        names[id + "_spell_book"] = [hand().nameTag, ...hand().lore].join("\\n");
    }
    for (const file of readdirSync(dir).filter(f => f.endsWith(".lang"))) {
        let text = readFileSync(new URL(file, dir), "utf8");
        for (const [id, name] of Object.entries(names)) {
            const line = new RegExp(`^item\\.${id}=([^\r\n]*)`, "gm");
            if (process.env.WRITE_BOOK_NAMES) text = text.replace(line, () => `item.${id}=${name}`);
            assert.deepEqual([...text.matchAll(line)].map(m => m[1]), [name], `${file} ${id}`);
        }
        if (process.env.WRITE_BOOK_NAMES) writeFileSync(new URL(file, dir), text);
    }
});

test("Magic skill: casts report the mana they cost, failed and creative casts do not", () => {
    const casts = () => system.casts.splice(0).map(({ playerId, ...rest }) => { assert.equal(playerId, p.id); return rest; });
    system.casts.length = 0;
    give(0, "mm:dash_scroll"); use();
    assert.deepEqual(casts(), [{ id: "mm:dash", mana: 0 }], "scrolls spend no mana");
    give(0, "mm:staff_air"); p.slots[0].props = { "mm:spell": "mm:dash", "mm:level": 2 };
    use();
    assert.deepEqual(casts(), [{ id: "mm:dash", mana: 4 }]);
    p.mode = "Creative"; use(); p.mode = "Survival";
    assert.deepEqual(casts(), []);
    p.props["5fs:mana"] = 0; system.advance(2); use();
    assert.deepEqual(casts(), [], "no mana, no cast");
    p.props["5fs:mana"] = 50; system.advance(2);
    p.slots[0].props = { "mm:spell": "mm:roots", "mm:level": 1 };
    use(); system.advance(20);
    assert.deepEqual(casts(), [], "roots at full health does nothing");
});

test("Runic Thrift: only tagged players, only books, one roll per cast", () => {
    const random = Math.random, thrift = () => system.casts.splice(0).filter(c => c.thrift).length;
    system.casts.length = 0;
    give(0, "mm:dash_spell_book"); give(1, "5fs_br:rune_of_tides", 5);
    p.props["5fs:mana"] = 100; system.advance(2);
    try {
        Math.random = () => 0;
        use(); assert.equal(has("5fs_br:rune_of_tides"), 4); assert.equal(thrift(), 0);
        p.tags.add("minescape:runic_thrift");
        use(); assert.equal(has("5fs_br:rune_of_tides"), 4); assert.equal(thrift(), 1);
        Math.random = () => 0.25;
        use(); assert.equal(has("5fs_br:rune_of_tides"), 3); assert.equal(thrift(), 0);
    } finally { Math.random = random; }
});

test("spell damage is marked while it lands, and the mark never stays", async () => {
    const { applyElementDamage } = await import(root + "magicSystem/main.js");
    const seen = [], target = { typeId: "minecraft:zombie", hasTag: () => false, matches: () => false, getProperty() { },
        applyDamage: () => { seen.push(p.tags.has("minescape:spell")); return true; } };
    applyElementDamage(5, target, p, "fire", "fire");
    applyElementDamage(5, target, p, "fire", "ice", undefined, false);
    assert.deepEqual(seen, [true, false]);
    target.applyDamage = () => { throw Error("target left"); };
    assert.throws(() => applyElementDamage(5, target, p, "fire", "fire"), /target left/);
    assert.equal(p.tags.has("minescape:spell"), false);
});
