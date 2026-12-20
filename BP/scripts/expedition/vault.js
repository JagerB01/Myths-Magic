import { world, StructureSaveMode } from "@minecraft/server";
import { DIM } from "./state.js";

const equipment = ["Head","Chest","Legs","Feet","Offhand"];
const bag = owner => owner.getComponent("minecraft:inventory")?.container;
const gear = player => player.getComponent("minecraft:equippable");
const cursor = player => player.getComponent("minecraft:cursor_inventory");
const bottles = "minecraft:experience_bottle";

// These descriptions are equality checks only. They never reconstruct items.
function describe(item) {
    if (!item) return null;
    const nested = bag(item);
    return [item.typeId,item.amount,item.nameTag,item.keepOnDeath,item.lockMode,item.getRawLore(),
        item.getCanDestroy(),item.getCanPlaceOn(),item.getComponent("minecraft:durability")?.damage,
        item.getComponent("minecraft:enchantable")?.getEnchantments().map(e=>[e.type.id,e.level]).sort(),
        item.getDynamicPropertyIds().sort().map(k=>[k,item.getDynamicProperty(k)]),
        nested && Array.from({length:nested.size},(_,i)=>describe(nested.getItem(i)))];
}

// Persist a separate audit copy of the visible fields. Compare it again
// after a restart before touching the player's current inventory. Native
// ItemStacks in the saved structure remain the only source for restoration.
function audit(m,items,write) {
    const data = JSON.stringify(items.map(describe));
    // Split by Unicode code point to stay below the 32 KiB property limit.
    const chunks = data.match(/[\s\S]{1,7000}/gu);
    if (write) m.parts = chunks.length;
    if (m.parts !== chunks.length) throw Error("Snapshot audit length changed");
    chunks.forEach((part,i)=>{
        const key = m.snapshot+"_audit_"+i;
        if (write) world.setDynamicProperty(key,part);
        if (world.getDynamicProperty(key) !== part) throw Error("Snapshot audit mismatch: "+m.snapshot);
    });
}

function check(items, copies) {
    if (JSON.stringify(items.map(describe)) !== JSON.stringify(copies.map(describe)))
        throw Error("Native inventory round trip mismatch");
}

function read(p) {
    const inv = bag(p);
    if (inv?.size !== 36 || !gear(p)) throw Error("Unsupported player inventory");
    return [...Array.from({length:36},(_,i)=>inv.getItem(i)), ...equipment.map(s=>gear(p).getEquipment(s))];
}

// Two transient, reserved barrel blocks in the loaded void above the jigsaw.
// Never leave container contents on the ground, including on a failed read.
function stage(origin, fn) {
    const d = world.getDimension(DIM);
    const blocks = [0,1].map(dx=>d.getBlock({x:origin.x+dx,y:d.heightRange.max-4,z:origin.z}));
    if (!blocks.every(b=>b?.isAir)) throw Error("Snapshot staging space unavailable");
    try {
        return fn(d,blocks);
    } finally {
        for (const b of blocks) {
            if (b.typeId === "minecraft:barrel") {
                bag(b).clearAll();
                b.setType("minecraft:air");
            }
        }
    }
}

function retrieve(run,m) {
    return stage(run.origin,(d,blocks)=>{
        const saved = world.structureManager.get(m.snapshot);
        if (!saved) throw Error("Missing snapshot " + m.snapshot);
        world.structureManager.place(saved,d,blocks[0].location,{includeEntities:false});
        const stores = blocks.map(b=>bag(b));
        const items = Array.from({length:42},(_,i)=>stores[Math.floor(i/27)].getItem(i%27));
        audit(m,items,false);
        return items;
    });
}

export function capture(run,m,p) {
    const inv = bag(p), slot = p.selectedSlotIndex, key = inv.getItem(slot);
    if (key?.typeId !== "mm:altered_key" || key.amount !== 1 || cursor(p)?.item)
        throw Error("Hold one Altered Key with empty cursor");
    m.slot = slot;
    m.xp = p.getTotalXp();
    inv.setItem(slot,undefined);
    try {
        const items = read(p);
        if (items[slot]) throw Error("Key debit failed");
        m.thrown = 0;
        m.bottles = items.reduce((n,i)=>n+(i?.typeId===bottles ? i.amount : 0),0);
        // Separate technical-refund slot, never installed on gameplay failure.
        items.push(key);
        audit(m,items,true);
        stage(run.origin,(d,blocks)=>{
            blocks.forEach(b=>b.setType("minecraft:barrel"));
            const stores = blocks.map(b=>bag(b));
            items.forEach((item,i)=>{ if (item) stores[Math.floor(i/27)].setItem(i%27,item); });
            world.structureManager.createFromWorld(m.snapshot,d,blocks[0].location,blocks[1].location,
                {includeBlocks:true,includeEntities:false,saveMode:StructureSaveMode.World});
        });
        check(items,retrieve(run,m));
    } catch (error) {
        inv.setItem(slot,key);
        discard(m);
        throw error;
    }
}

const exclusions = {
    [bottles](item,budget) {
        const remove = Math.min(budget.spent,item.amount);
        budget.spent -= remove;
        if (remove === item.amount) return undefined;
        if (remove) item.amount -= remove;
        return item;
    }
};

export function restore(run,m,p) {
    const items = retrieve(run,m), refund = items.pop();
    if (run.outcome === "technical") items[m.slot] = refund;
    const budget = {spent:m.spent};
    const target = items.map(i=>i && exclusions[i.typeId] ? exclusions[i.typeId](i,budget) : i);
    const inv = bag(p), eq = gear(p);
    if (inv?.size !== 36 || !eq) throw Error("Inventory not ready");
    cursor(p)?.clear();
    for (let i=0;i<36;i++) inv.setItem(i,target[i]);
    for (const [i,slot] of equipment.entries()) {
        if (!target[36+i] && !eq.getEquipment(slot)) continue;
        if (!eq.setEquipment(slot,target[36+i])) throw Error("Cannot restore " + slot);
    }
    check(target,read(p));
    p.selectedSlotIndex = m.slot;
    p.resetLevel();
    if (m.xp > 0 && m.xp <= 16777216) {
        p.addExperience(m.xp);
        if (p.getTotalXp() !== m.xp) p.resetLevel();
    }
}

export function discard(m) {
    const manager = world.structureManager;
    for (let i=0;i<m.parts;i++) world.setDynamicProperty(m.snapshot+"_audit_"+i,undefined);
    if (manager.get(m.snapshot) && !manager.delete(m.snapshot)) throw Error("Cannot retire " + m.snapshot);
}
