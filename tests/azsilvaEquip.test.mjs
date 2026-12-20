import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const server = "export const world = {afterEvents:{}};";
registerHooks({ resolve(name, context, next) {
    if (name !== "@minecraft/server") return next(name, context);
    return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(server) };
}});
const { world } = await import("@minecraft/server");
const events = world.afterEvents;
for (const name of ["worldLoad", "playerSpawn", "playerGameModeChange", "playerLeave", "playerInventoryItemChange"]) {
    events[name] = { subscribe(fn) { this.emit = fn; } };
}
const { installAzsilvaEquip, finishAzsilvaEquip } = await import("../BP/scripts/itemBehaviour/awakenedAzsilva.js");
installAzsilvaEquip();

class Piece {
    constructor(name = "helmet") {
        this.typeId = "mm:awakened_azsilva_" + name;
        this.lockMode = "none";
        this.amount = 1;
        this.props = { "mm:custom": 23 };
        this.damage = 11;
        this.level = 2;
    }
    clone() { return Object.assign(new Piece(), structuredClone(this)); }
    getComponent(id) {
        if (id === "minecraft:durability") return {damage: this.damage};
        if (id === "minecraft:enchantable") return { getEnchantments: () => [{type:{id:"protection"}, level:this.level}] };
    }
    getCanDestroy() { return []; }
    getCanPlaceOn() { return []; }
    getRawLore() { return [{text:"A crafted piece"}]; }
    getDynamicPropertyIds() { return Object.keys(this.props); }
    getDynamicProperty(id) { return this.props[id]; }
}

function setup(id, gameMode = "Creative") {
    const items = Array(36);
    const writes = [];
    const container = {
        size: items.length,
        getItem: i => items[i]?.clone(),
        getSlot: i => ({ setDynamicProperty(key, value) {
            items[i].props[key] = value;
            changed(i);
        }}),
        setItem(i, item) { items[i] = item; writes.push(i); changed(i); }
    };
    const player = {
        id, isValid:true, gameMode, getGameMode() { return this.gameMode; },
        getComponent(key) { assert.equal(key, "minecraft:inventory"); return {container}; }
    };
    function changed(i, relative = false) {
        events.playerInventoryItemChange.emit({
            player, itemStack:container.getItem(i), slot:relative ? i - 9 : i,
            inventoryType:i < 9 ? "Hotbar" : "Inventory"
        });
    }
    return { player, items, writes, changed };
}

test("Creative hotbar and inventory copies move only their original, including with identical spares", () => {
    const {player, items, writes, changed} = setup("four");
    const names = ["helmet","chestplate","leggings","boots"];
    const indices = [0, 8, 15, 35];
    const gear = names.map((name, i) => {
        items[i+9] = new Piece(name);
        changed(i+9);
        items[indices[i]] = new Piece(name);
        changed(indices[i], i === 2);
        return items[indices[i]].clone();
    });
    finishAzsilvaEquip(player, ...gear);
    finishAzsilvaEquip(player, ...gear);
    assert.deepEqual(writes, indices);
    for (let i=0; i<4; i++) {
        assert.equal(items[indices[i]], undefined);
        assert.equal(items[i+9].typeId, gear[i].typeId);
        assert.equal(gear[i].getDynamicProperty("mm:custom"), 23);
        assert.equal(gear[i].level, 2);
    }
});

test("native moves, swaps, catalogue pieces and independently modified sources stay untouched", () => {
    for (const edit of ["move","swap","catalogue","damage","enchant","lock","property","replace"]) {
        const {player, items, writes} = setup(edit);
        items[5] = new Piece();
        events.playerSpawn.emit({player});
        const worn = edit === "catalogue" ? new Piece() : items[5].clone();
        if (edit === "move") items[5] = undefined;
        if (edit === "swap") items[5].typeId = "minecraft:iron_helmet";
        if (edit === "damage") items[5].damage++;
        if (edit === "enchant") items[5].level++;
        if (edit === "lock") items[5].lockMode = "slot";
        if (edit === "property") items[5].props["mm:custom"]++;
        if (edit === "replace") items[5] = new Piece();
        finishAzsilvaEquip(player, worn);
        finishAzsilvaEquip(player, worn);
        assert.deepEqual(writes, [], edit);
    }
});

test("reload, leave, mode change and other players cannot consume a spare", () => {
    const {player, items, writes, changed} = setup("lifecycle", "Survival");
    items[3] = new Piece();
    events.playerSpawn.emit({player});
    changed(3);
    assert.deepEqual(items[3].props, {"mm:custom":23});
    player.gameMode = "Creative";
    events.playerGameModeChange.emit({player});
    const old = items[3].clone();
    world.getAllPlayers = () => [player];
    events.worldLoad.emit();
    finishAzsilvaEquip(player, old);
    const worn = items[3].clone();
    const other = setup("other");
    other.items[3] = worn.clone();
    other.changed(3);
    finishAzsilvaEquip(other.player, worn);
    assert.deepEqual(other.writes, []);
    player.gameMode = "Survival";
    finishAzsilvaEquip(player, worn);
    events.playerLeave.emit({playerId:player.id});
    player.gameMode = "Creative";
    finishAzsilvaEquip(player, worn);
    assert.deepEqual(writes, []);
});
