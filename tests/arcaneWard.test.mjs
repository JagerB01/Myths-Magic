// node --test tests/arcaneWard.test.mjs (Node 24). Exercise the real payment,
// equipment, event and bridge code with deterministic Bedrock signals.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const server = `
    const signal = () => {
        const callbacks = [];
        return {subscribe: fn => callbacks.push(fn), emit: e => callbacks.forEach(fn => fn(e))};
    };
    export class ItemStack {}
    export const world = {
        beforeEvents: {entityHurt:signal()},
        afterEvents: {entityHurt:signal(), playerLeave:signal(), entityDie:signal(),
            playerDimensionChange:signal(), playerInventoryItemChange:signal()},
        scoreboard: {getObjective: () => undefined}
    };
    const tasks = new Map();
    export const system = {
        currentTick: 0, beforeEvents: {startup:signal()}, afterEvents: {scriptEventReceive:signal()}, messages: [], intervals: [],
        sendScriptEvent(id, payload) {this.messages.push([id, JSON.parse(payload)])},
        runInterval(fn) {this.intervals.push(fn)},
        run(fn) {this.runTimeout(fn, 1)},
        runTimeout(fn, delay) {
            const tick = this.currentTick + delay;
            if (!tasks.has(tick)) tasks.set(tick, []);
            tasks.get(tick).push(fn);
        },
        advance(ticks) {
            while (ticks--) {
                this.currentTick++;
                for (const fn of tasks.get(this.currentTick) ?? []) fn();
                tasks.delete(this.currentTick);
            }
        }
    };
`;
const mocks = {
    "@minecraft/server": server, "./brMagic.js": "export const brMana = () => undefined, spendBrMana = 0, hasAmulet = 0"
};
registerHooks({resolve(name, context, next) {
    if (!Object.hasOwn(mocks, name)) return next(name, context);
    return {shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(mocks[name])};
}});
const {world, system} = await import("@minecraft/server");
const {installArcaneWard, syncWard, beginWardCast} = await import("../BP/scripts/magicSystem/arcaneWard.js");
const cast = (p, times = 1) => { while (times--) beginWardCast(p)?.(true); };
await import("../BP/scripts/magicSystem/mana.js");
installArcaneWard();
const components = {};
system.beforeEvents.startup.emit({itemComponentRegistry: {
    registerCustomComponent(name, component) {components[name] = component}
}});

const slots = ["Head", "Chest", "Legs", "Feet"];
function player(id, pieces = 4) {
    return {
        id, pieces, isValid:true, mana:20,
        getComponent() {
            return {getEquipment: slot => {
                const i = slots.indexOf(slot);
                if (i >= 0) return {hasTag: tag => tag === "mm:boosted_mana_regen" ||
                    (tag === "mm:arcane_ward" && i < this.pieces)};
            }};
        },
        setDynamicProperty(key, value) {assert.equal(key,"mm:mana"); this.mana = value},
        getDynamicProperty: () => undefined, getEffect(name) {return this.effect === name},
        hasTag: tag => tag === "mm:been_loaded", playSound() {}, startItemCooldown() {}, sendMessage() {}
    };
}
function state(p) {
    const gear = p.getComponent();
    return syncWard(p, ...slots.map(slot => gear.getEquipment(slot)));
}
function hit(p, damage, cause = "entityAttack", options = {}) {
    const event = {hurtEntity:p, damage, cancel:options.cancel, damageSource:{cause, damagingEntity:options.attacker}};
    world.beforeEvents.entityHurt.emit(event);
    if (!event.cancel && !options.cancelLater) {
        world.afterEvents.entityHurt.emit({...event, damage:options.effective ?? event.damage});
    }
    return event.damage;
}

const boss = {id:"boss"};
const attack = (p, damage = 10, cause = "entityAttack", options = {}) => hit(p, damage, cause, {attacker:boss, ...options});

test("each cast adds 5 points up to 5 per worn piece, whatever it cost", () => {
    for (let pieces = 0; pieces <= 4; pieces++) {
        const p = player("p" + pieces, pieces);
        for (let n = 1; n <= 6; n++) {
            cast(p);
            assert.equal(state(p)?.current ?? 0, Math.min(5 * n, 5 * pieces));
        }
    }
});

test("Bedrock Reimagined's spells charge it too", () => {
    const p = player("br");
    p.typeId = "minecraft:player";
    world.getEntity = id => id === "br" ? p : undefined;
    system.afterEvents.scriptEventReceive.emit({id:"mm:spell_cast", message:"br"});
    system.afterEvents.scriptEventReceive.emit({id:"mm:spell_cast", message:"gone"});
    system.afterEvents.scriptEventReceive.emit({id:"other", message:"br"});
    assert.equal(state(p).current, 5);
});

test("failed and unresolved casts add nothing", () => {
    const p = player("fail");
    beginWardCast(p)(false);
    beginWardCast(p);
    assert.equal(state(p).current, 0);
    assert.equal(state(p).expires, 0);
});

test("a cast refreshes the ten seconds and the state is published for Bedrock Reimagined", () => {
    const p = player("timer");
    cast(p, 4);
    system.advance(199);
    cast(p);
    const expires = system.currentTick + 200;
    system.advance(1);
    assert.deepEqual(system.messages.at(-1), ["msfm:arcane_ward", {player:p.id, current:20, maximum:20, expires}]);
    system.advance(198);
    assert.equal(state(p).current, 20);
    system.advance(1);
    assert.equal(state(p).current, 0);
});

test("one landed attack spends the whole ward; this pack leaves the damage to Bedrock Reimagined", () => {
    const p = player("spend");
    cast(p, 3);
    assert.equal(attack(p, 100, "entityExplosion"), 100);
    assert.equal(state(p).current, 0);
    system.advance(1);
    assert.deepEqual(system.messages.at(-1)[1], {player:p.id, current:0, maximum:20, expires:0});
});

test("environment, damage over time, cancelled and harmless hits keep the ward", () => {
    const p = player("sources");
    cast(p, 4);
    for (const cause of ["fall","fire","lava","drowning","magic","contact","fireTick"]) hit(p, 10, cause);
    for (const cause of ["wither","fireTick","thorns"]) attack(p, 10, cause);
    hit(p, 10, "magic", {attacker:p});
    attack(p, 0);
    attack(p, 10, "entityAttack", {cancel:true});
    attack(p, 10, "entityAttack", {effective:0});
    attack(p, 10, "projectile", {cancelLater:true});
    assert.equal(state(p).current, 20);
    system.advance(1);
    attack(p, 10, "magic");
    assert.equal(state(p).current, 0);
});

test("death, travel, leaving and taking armour off clear it, and late casts cannot restore it", () => {
    const p = player("life");
    for (const event of ["entityDie","playerDimensionChange","playerLeave"]) {
        cast(p);
        const delayed = beginWardCast(p);
        world.afterEvents[event].emit({player:p, deadEntity:p, playerId:p.id});
        state(p);
        delayed(true);
        assert.equal(state(p).current, 0);
    }
    cast(p, 4);
    p.pieces = 2;
    assert.equal(state(p).current, 10);
    p.pieces = 4;
    assert.equal(state(p).current, 10);
    p.pieces = 0;
    state(p);
    p.pieces = 4;
    assert.equal(state(p).current, 0);
});
