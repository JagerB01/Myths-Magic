// node --test tests/brMagic.test.mjs. Runs the real magic scripts against a small Bedrock mock.
// Set BR_SCRIPT to a BR scripts/imports.js to test its real mana bridge instead of the copy below.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const root = new URL("../BP/scripts/", import.meta.url).href;
const server = `
const deep = () => { const subs = []; return { subscribe: f => (subs.push(f), f), emit: e => subs.forEach(f => f(e)) }; };
const events = () => new Proxy({}, { get: (t, k) => t[k] ??= deep() });
const boards = new Map();
class Board { scores = new Map();
  hasParticipant(p) { return this.scores.has(p?.id); } getScore(p) { return this.scores.get(p.id); }
  setScore(p, v) { if (!Number.isInteger(v)) throw Error("not an integer"); this.scores.set(p.id, v); } }
export const world = { beforeEvents: events(), afterEvents: events(), players: [],
  getPlayers: () => world.players, getAllPlayers: () => world.players, gameRules: {},
  scoreboard: { getObjective: id => boards.get(id), addObjective: id => (boards.set(id, new Board()), boards.get(id)), clear: () => boards.clear() } };
let next = 1; const jobs = new Map();
export const system = { currentTick: 0, beforeEvents: events(), afterEvents: events(), sendScriptEvent() {},
  run: f => system.runTimeout(f, 1),
  runTimeout(f, d = 1) { jobs.set(next, { f, at: system.currentTick + Math.max(1, d) }); return next++; },
  runInterval(f, d = 1) { jobs.set(next, { f, at: system.currentTick + d, every: d }); return next++; },
  clearRun: id => jobs.delete(id), clearAll: () => jobs.clear(),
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
    if (n === "enchantable") return { getEnchantments: () => item.ench, getEnchantment: () => undefined, canAddEnchantment: () => true, addEnchantment: e => item.ench.push(e) };
    if (n === "mm:staff") return this.typeId.startsWith("mm:staff") ? {} : undefined;
    if (n === "cooldown") return { cooldownCategory: "spell" }; } }
const stub = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : k === "then" ? undefined : stub, apply: () => stub, construct: () => stub });
export const DimensionTypes = { getAll: () => [] }, TicksPerSecond = 20,
  BlockPermutation = stub, BlockVolume = stub, ButtonState = stub, Enchantment = stub, EnchantmentType = stub, EntityDamageCause = stub, GameMode = stub, InputButton = stub, ItemLockMode = stub, ItemTypes = stub, MolangVariableMap = stub;`;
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
system.clearAll(); // other systems' timers are not under test
const { brMana } = await import(root + "magicSystem/brMagic.js");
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
            p.props["5fs:mana"] = Math.max(0, p.props["5fs:mana"] - used / 100);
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
        props: { "5fs:mana": mana, "5fs:maxMana": 15, "mm:mana": 20, "mm:max_mana": 20 }, kicks: [], messages: [], slots, tags, location: { x: 0, y: 0, z: 0 },
        scoreboardIdentity: undefined, dimension: { playSound() { }, spawnParticle() { }, spawnItem() { }, id: "o" },
        hasTag: t => tags.has(t), addTag: t => tags.add(t), removeTag: t => tags.delete(t), getTags: () => [...tags],
        getDynamicProperty: k => self.props[k], setDynamicProperty: (k, v) => { self.props[k] = v; },
        getGameMode: () => self.mode, sendMessage: m => self.messages.push(m), playSound() { }, playAnimation() { }, runCommand() { },
        startItemCooldown() { }, getItemCooldown: () => 0, addEffect() { }, getEffect() { }, applyKnockback: (h, v) => self.kicks.push([h, v]),
        getViewDirection: () => ({ x: 1, y: 0, z: 0 }), getHeadLocation: () => ({ x: 0, y: 1, z: 0 }), matches: () => false,
        getComponent(n) {
            n = n.replace("minecraft:", "");
            if (n === "inventory") return { inventorySize: 36, container };
            if (n === "health") return { currentValue: self.health };
            if (n === "equippable") return {
                getEquipment: s => s === "Mainhand" ? container.getItem(self.selectedSlotIndex) : undefined,
                setEquipment: (s, i) => container.setItem(self.selectedSlotIndex, i),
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
        getSlot: i => ({ isValid: true, hasItem: () => !!slots[i], get typeId() { return slots[i].typeId; }, get amount() { return slots[i].amount; },
            getItem: () => slots[i]?.clone(), setItem: item => container.setItem(i, item), hasTag: t => slots[i].hasTag(t) })
    };
    self.container = container;
    world.players = [self];
    system.advance(2);
    return self;
}
const block = () => {
    let power = 4;
    const b = { typeId: "mm:spellcrafter", isValid: true, location: {}, dimension: { playSound() { }, spawnItem() { } }, above: () => b, center: () => ({}),
        get permutation() { return { getState: () => power, withState: (k, v) => v }; }, setPermutation: v => { power = v; }, get power() { return power; } };
    return b;
};
const settle = async () => { for (let i = 0; i < 12; i++) { await null; await new Promise(r => setImmediate(r)); system.advance(1); } };
const craft = (b, ...picks) => { answers.push(...picks); blocks["mm:spellcrafter"].onPlayerInteract({ player: p, block: b }); return settle(); };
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
    assert.equal(p.props["mm:mana"], 20);
    assert.equal(hand().damage, 2);

    await craft(b, "Upgrade to II", "Upgrade");
    assert.equal(hand().props["mm:level"], 1, "no materials, no upgrade");
    give(2, "5fs_br:greater_scroll"); give(3, "5fs_br:rune_of_tides", 5); give(4, "5fs_br:rune_of_beasts", 1);
    const power = b.power;
    await craft(b, "Upgrade to II", "Upgrade");
    assert.equal(hand().props["mm:level"], 2);
    assert.equal(hand().damage, 2, "wear is kept");
    assert.match(hand().lore[0], /4 Mana/);
    assert.deepEqual([has("5fs_br:greater_scroll"), has("5fs_br:rune_of_tides"), has("5fs_br:rune_of_beasts"), b.power], [0, 4, 0, power - 1]);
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
    assert.deepEqual(forms[0].labels, ["Upgrade to II", "Remove Spell", "Exit"]);
});

test("a used scroll cannot make a staff, and mixed books are refused", async () => {
    const b = block();
    give(0, "mm:staff"); give(1, "mm:dash_scroll");
    p.slots[1].damage = 1;
    await craft(b, "Add Spell", "§cDash");
    assert.equal(hand().typeId, "mm:staff");
    p.slots[1].damage = 0;
    give(0, "mm:spell_book");
    p.slots[0].props = { "mm:spell_1": "mm:burst", "mm:level_1": 1, "mm:xp_1": 0 };
    await craft(b, "Add Spell", "Dash I");
    assert.equal(hand().props["mm:spell_2"], undefined);
    assert.equal(has("mm:scroll"), 1);
});

test("scroll upgrade needs every charge", async () => {
    const b = block();
    give(0, "mm:dash_scroll");
    give(2, "5fs_br:greater_scroll"); give(3, "5fs_br:rune_of_tides"); give(4, "5fs_br:rune_of_beasts");
    use();
    await craft(b);
    assert.deepEqual(forms[0].labels, ["Exit"]);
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

test("an old Dash staff becomes level I once, and other spells still use MM mana", () => {
    give(0, "mm:staff_air");
    p.slots[0].props = { "mm:spell": "mm:dash" };
    p.container.setItem(0, p.container.getItem(0));
    system.advance(5);
    assert.equal(hand().props["mm:level"], 1);
    give(0, "mm:scroll");
    p.slots[0].props = { "mm:spell": "mm:launch" };
    use();
    assert.ok(p.props["mm:mana"] < 20);
    assert.equal(p.props["5fs:mana"], 15);
    assert.equal(p.kicks.length, 1);
});
