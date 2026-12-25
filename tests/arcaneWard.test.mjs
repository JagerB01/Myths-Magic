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
    export const EntityDamageCause = {fall:"fall", fireTick:"fireTick", wither:"wither", magic:"magic"};
    export class ItemStack {}
    export const world = {
        beforeEvents: {entityHurt:signal()},
        afterEvents: {entityHurt:signal(), playerLeave:signal(), entityDie:signal(),
            playerDimensionChange:signal(), playerInventoryItemChange:signal()},
        scoreboard: {getObjective: () => undefined}
    };
    const tasks = new Map();
    export const system = {
        currentTick: 0, beforeEvents: {startup:signal()}, messages: [], intervals: [],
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
const magic = `
    export const getCurrentMana = p => p.mana, getMaxMana = () => 20,
        getCost = () => 12, getMana = () => 6, getCooldown = () => 10,
        debugMessage = () => {}, getDurability = () => 1,
        clampValue=0, updateLore=0, getElement=0, getElementColour=0, getLore=0, spellList=0, getElementIcon=0, levelText=0;
`;
const mocks = {
    "@minecraft/server": server, "./main.js": magic, "main.js": "export const sendNotification = 0",
    "./magicTriggered.js": "export const runSpell = (_, id) => ({fail:false, noop:null})[id]"
};
registerHooks({resolve(name, context, next) {
    if (!Object.hasOwn(mocks, name)) return next(name, context);
    return {shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(mocks[name])};
}});
const {world, system} = await import("@minecraft/server");
const {installArcaneWard, syncWard, channelWard} = await import("../BP/scripts/magicSystem/arcaneWard.js");
const {payForCast} = await import("../BP/scripts/magicSystem/spellcasting.js");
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

test("mixed pieces, regen, cap changes and independent players", () => {
    const a = player("a",0), b = player("b");
    for (let i=0; i<=4; i++) {
        a.pieces = i;
        assert.equal(state(a)?.maximum ?? 0, 5*i);
        assert.equal(state(a)?.current ?? 0, 0);
    }
    payForCast(a,20)("ok");
    a.pieces = 1;
    assert.equal(hit(a,10),9.5);
    a.pieces = 2;
    world.getAllPlayers = () => [a];
    system.intervals[0]();
    assert.ok(Math.abs(a.mana - 0.2)<1e-9);
    assert.equal(state(a).current,0);
    channelWard(a,12);
    assert.equal(state(a).current,10);
    payForCast(b,12)("ok");
    a.pieces = 0;
    world.afterEvents.playerInventoryItemChange.emit({player:a});
    a.pieces = 4;
    assert.equal(state(a).current,0);
    assert.equal(hit(b,50,"projectile"),44);
    assert.equal(hit(b,50),50);
});

test("discounted book, partial refunds, failed, free and cancelled spells", () => {
    const p = player("book");
    p.hasTag = tag => tag === "novelty:mm:shivering_amulet";
    const itemStack = {
        getDynamicProperty: key => ({"mm:spell_1":"ok","mm:spell_2":"fail"})[key],
        getComponent: () => ({cooldownCategory:"spell"})
    };
    p.getItemCooldown = () => 50;
    const use = () => components["mm:magic_book"].onUse({source:p,itemStack});
    use();
    assert.equal(p.mana,12);
    system.advance(2);
    assert.equal(p.mana,14);
    assert.equal(state(p).current,6);
    const expiry = state(p).expires;
    payForCast(p,4)("fail");
    payForCast(p,0)("ok");
    payForCast(p,2)("noop");
    payForCast(p,2); // staff that never resolves
    p.mana = 0;
    use();
    assert.equal(state(p).current,6);
    assert.equal(state(p).expires,expiry);
});

test("full refresh, precise expiration, HUD payload and single lethal hit", () => {
    const p = player("timer");
    payForCast(p,20)("ok");
    system.advance(199);
    channelWard(p,0.4);
    const expires = system.currentTick + 200;
    system.advance(1);
    assert.deepEqual(system.messages.at(-1),["msfm:arcane_ward",{player:p.id,current:20,maximum:20,expires}]);
    const count = system.messages.length;
    state(p);
    system.advance(198);
    assert.equal(system.messages.length,count);
    assert.equal(state(p).current,20);
    system.advance(1);
    assert.equal(hit(p,100),100);
    channelWard(p,20);
    assert.equal(hit(p,100,"entityExplosion"),80); // survives with 81 HP
    assert.equal(state(p).expires,0);
    assert.equal(hit(p,100),100);
});

test("excluded, cancelled and ineffective hits, direct fire and magic", () => {
    const p = player("sources");
    channelWard(p,5);
    for (const cause of ["fall","fireTick","wither"]) assert.equal(hit(p,10,cause),10);
    p.effect = "poison";
    assert.equal(hit(p,10,"magic"),10);
    assert.equal(hit(p,0),0);
    assert.equal(hit(p,10,"entityAttack",{cancel:true}),10);
    hit(p,10,"entityAttack",{effective:0});
    hit(p,10,"projectile",{cancelLater:true});
    system.advance(1);
    assert.equal(hit(p,10,"magic",{attacker:{id:"mage"}}),9.5);
    channelWard(p,5);
    assert.equal(hit(p,10,"fire"),9.5);
    assert.equal(state(p).current,0);
});

test("death, travel and leave invalidate delayed casts and charge", () => {
    const p = player("life");
    for (const event of ["entityDie","playerDimensionChange","playerLeave"]) {
        channelWard(p,2.5);
        const delayed = payForCast(p,3);
        world.afterEvents[event].emit({player:p, deadEntity:p, playerId:p.id});
        state(p);
        delayed("ok");
        assert.equal(state(p).current,0);
    }
});

test("delayed staff, fractional spending, live clamp and no retroactive capacity", () => {
    const p = player("staff", 1);
    const cast = payForCast(p, 12);
    assert.equal(state(p).current, 0);
    p.pieces = 4;
    system.advance(10);
    cast("ok", 3, {}, true);
    assert.equal(state(p).current, 5);
    payForCast(p, 2.25)("ok");
    assert.equal(state(p).current, 7.25);
    p.pieces = 1;
    assert.equal(state(p).current, 5);
    p.pieces = 3;
    assert.equal(state(p).current, 5);
    p.pieces = 0;
    assert.equal(hit(p, 10), 10);
});

test("failed book never charges even if the original refund is partial", () => {
    const p = player("failure");
    const cast = payForCast(p, 12, 3);
    for (let i = 0; i < 3; i++) cast("fail");
    assert.equal(p.mana, 14);
    assert.equal(state(p).current, 0);
    assert.equal(state(p).expires, 0);
});
