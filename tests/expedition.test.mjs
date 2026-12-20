// Node 24. Model native containers, persistent structures, two event buses
// and restarts. The mock explicitly cannot prove Bedrock's NBT serialization.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { duration, region, cells, finish, canJoin, validLevel, enter, DIM } from "../BP/scripts/expedition/state.js";

function signals() {
    return new Proxy({}, {get(obj,name) {
        return obj[name] ??= {callbacks:[],subscribe(fn){this.callbacks.push(fn)},
            emit(event){for(const fn of this.callbacks) fn(event)}};
    }});
}
const scores = new Map(), properties = new Map(), players = new Map(), tiles = new Map();
const structures = new Map(), areas = new Set(), forms = [];
let tick, command, generations = 0, failGeneration = false, failCell = false, writes = 0;
const key = p => JSON.stringify([p.x,p.y,p.z]);
const clone = i => i && Object.assign(new Stack(i.typeId),structuredClone(i));
class Stack {
    constructor(typeId,amount=1) {
        Object.assign(this,{typeId,amount,lockMode:"slot",keepOnDeath:true,nameTag:"Test",
            props:{mythic:57},trim:"gold",damage:23});
    }
    getRawLore(){return [{text:"custom"}]}
    getCanDestroy(){return []}
    getCanPlaceOn(){return []}
    getDynamicPropertyIds(){return Object.keys(this.props)}
    getDynamicProperty(k){return this.props[k]}
    getComponent(id) {
        if (id==="minecraft:durability") return {damage:this.damage};
        if (id==="minecraft:enchantable") return {getEnchantments:()=>[{type:{id:"test"},level:3}]};
    }
}
function container(size) {
    const slots = Array(size);
    return {size,slots,getItem:i=>clone(slots[i]),setItem(i,v){slots[i]=clone(v)},clearAll(){slots.fill(undefined)}};
}
const realm = {
    id:DIM,heightRange:{min:0,max:256},isChunkLoaded:()=>true,getEntities:()=>[],
    getBlock(location) {
        const k = key(location);
        if (!tiles.has(k)) tiles.set(k,{
            location,typeId:"minecraft:air",get isAir(){return this.typeId==="minecraft:air"},
            setType(t){this.typeId=t;this.inventory=container(27)},
            getComponent(){return {container:this.inventory}},
            above(){return {isAir:true,above:()=>({isAir:true}),bottomCenter:()=>location}}
        });
        return tiles.get(k);
    },
    getBlocks(){return {getBlockLocationIterator:()=>[{x:155,y:65,z:155}]}},
    containsBlock(){if (failCell) throw Error("Unloaded cell");return false},
    fillBlocks(){},playSound(){},spawnParticle(){},getPlayers:()=>[]
};
const home = {...realm,id:"minecraft:overworld"};
const world = {
    getPlayers:()=>[],
    beforeEvents:signals(),afterEvents:signals(),
    getDynamicProperty:k=>properties.get(k),setDynamicProperty:(k,v)=>properties.set(k,v),
    getDimension:id=>id===DIM?realm:home,getEntity:id=>players.get(id),
    getDifficulty:()=>"Peaceful",
    scoreboard:{
        getObjective:id=>scores.get(id),
        addObjective(id) {
            const values = new Map();
            const idOf = x => x.id ?? x;
            const b={getScore:k=>values.get(idOf(k)),setScore:(k,v)=>values.set(idOf(k),v),
                removeParticipant:k=>values.delete(idOf(k))};
            scores.set(id,b);
            return b;
        }
    },
    tickingAreaManager:{
        hasCapacity:()=>true,hasTickingArea:k=>areas.has(k),
        async createTickingArea(k){areas.add(k)},removeTickingArea:k=>areas.delete(k)
    },
    structureManager:{
        placeJigsawStructure(id,d,origin){
            generations++;
            if (failGeneration) throw Error("Jigsaw error");
            return {min:{x:130,y:38,z:130},max:{x:180,y:80,z:180}};
        },
        get:k=>structures.get(k),delete:k=>structures.delete(k),
        createFromWorld(k,d,a,b) {
            structures.set(k,[a,b].map(pos=>d.getBlock(pos).inventory.slots.map(clone)));
        },
        place(saved,d,pos) {
            saved.forEach((slots,dx)=>{
                const b=d.getBlock({...pos,x:pos.x+dx});
                b.setType("minecraft:barrel");
                slots.forEach((item,i)=>b.inventory.setItem(i,item));
            });
        }
    }
};
const system = {
    currentTick:0,beforeEvents:signals(),afterEvents:signals(),
    runInterval(fn){tick=fn},runTimeout(){},waitTicks:async()=>{},
    sendScriptEvent(id,message) {
        const b=scores.get("mm_expedition");
        if (id==="mm:exp_probe") for (const k of ["ms","mfs"]) b.setScore(k,Number(message));
        if (id==="mm:exp_sync") b.setScore(message,b.getScore(message)+1);
    }
};
class Form {
    title(){return this} textField(){return this} submitButton(){return this}
    button(){return this} body(){return this}
    async show(){return forms.shift() ?? {selection:0}}
}
globalThis.bedrock = {world,system,Form};
registerHooks({resolve(name,context,next) {
    if (!name.startsWith("@minecraft/")) return next(name,context);
    const code = `export const {world,system,Form:ActionFormData,Form:ModalFormData}=globalThis.bedrock,
        StructureSaveMode={World:1},InputPermissionCategory={Movement:2},
        CommandPermissionLevel={Admin:2},CustomCommandStatus={Success:0};
        export class BlockVolume {constructor(min,max){this.min=min;this.max=max}}`;
    return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(code)};
}});
world.scoreboard.addObjective("mm:altered_time");
properties.set("mm:disablealterrealm",false);
let controller,boot=0;
const state = () => JSON.parse(properties.get("mm:expedition_v1") ?? "null");
async function restart(){
    world.beforeEvents=signals(); world.afterEvents=signals();
    system.beforeEvents=signals(); system.afterEvents=signals();
    areas.clear();
    controller=await import("../BP/scripts/expedition/controller.js?boot="+ ++boot);
    system.beforeEvents.startup.emit({customCommandRegistry:{registerCommand(_,fn){command=fn}}});
    world.afterEvents.worldLoad.emit();
    assert.equal(controller.enabled(),false);
    command();
    assert.equal(controller.enabled(),true);
}
function makePlayer(id) {
    const tags=new Set(),props=new Map(),inventory=container(36),equipment={Head:new Stack("mm:awakened_azsilva_helmet")};
    inventory.setItem(0,new Stack("mm:altered_key"));
    inventory.setItem(2,new Stack("minecraft:experience_bottle",5));
    const p={id,typeId:"minecraft:player",isValid:true,health:20,inventory,equipment,
        getGameMode:()=>"Survival",selectedSlotIndex:0,xp:98,location:{x:20,y:61,z:55},dimension:home,
        getDynamicProperty:k=>props.get(k),setDynamicProperty:(k,v)=>props.set(k,v),
        hasTag:k=>tags.has(k),addTag:k=>tags.add(k),removeTag:k=>tags.delete(k),
        inputPermissions:{isPermissionCategoryEnabled:()=>true,setPermissionCategory(){}},
        getTotalXp(){return this.xp},resetLevel(){this.xp=0},addExperience(n){this.xp+=n},
        teleport(pos,{dimension}){this.location=pos;this.dimension=dimension},
        getComponent(name){
            return {"minecraft:inventory":{container:inventory},
                "minecraft:health":{currentValue:this.health},"minecraft:equippable":{
                    getEquipment:k=>k==="Mainhand"?inventory.getItem(0):clone(equipment[k]),
                    setEquipment(k,item){writes++;equipment[k]=clone(item);return true}
                }}[name];
        },
        startItemCooldown(){},playSound(){},runCommand(){},spawnParticle(){},addEffect(){},getEffect(){}
    };
    players.set(id,p);
    return p;
}
async function step(n=1) {
    for (let i=0;i<n;i++) {system.currentTick++;tick();await new Promise(resolve=>setImmediate(resolve))}
}
test("formula, arbitrary unlocked levels, deadline, geometry and immutable outcome",()=>{
    const box={min:{x:0,y:0,z:0},max:{x:3,y:4,z:12}};
    assert.equal(duration(box),2660);
    const r={phase:"generating",level:8,id:1,box,party:[]};
    enter(r,123);
    assert.ok(canJoin(r,1,8,8,722));
    for(const level of [-1,1.5,NaN,14]) assert.equal(validLevel(level,13),false);
    assert.equal(canJoin(r,1,8,7,125),false);
    assert.equal(canJoin(r,1,8,8,723),false);
    assert.ok(finish(r,"success","ok"));
    assert.equal(finish(r,"failure","late"),false);
    const bounds=region({x:155,z:155},realm.heightRange);
    const chunks=cells(bounds);
    assert.equal(chunks.reduce((n,{min,max})=>n+(max.x-min.x+1)*(max.z-min.z+1),0),
        (bounds.max.x-bounds.min.x+1)*(bounds.max.z-bounds.min.z+1));
});
test("simultaneous leaders, joins, collective success, restart while extracting",async()=>{
    await restart();
    const a=makePlayer("a"), b=makePlayer("b");
    forms.push({canceled:true});
    await controller.openExpedition(a);
    assert.equal(state(),null);
    await Promise.all([a,b].map(controller.openExpedition));
    assert.equal(generations,1);
    const original=state();
    assert.equal(original.party.length,1);
    assert.ok(b.inventory.getItem(0));
    system.currentTick+=599;
    b.setDynamicProperty("mm:exp_unlocked",13);
    await controller.openExpedition(b);
    assert.equal(state().expires,original.expires);
    assert.equal(state().party.length,2);
    await step();
    const c=makePlayer("late");
    await controller.openExpedition(c);
    assert.ok(c.inventory.getItem(0));
    assert.equal(state().phase,"active");
    const pvp={hurtEntity:a,damageSource:{damagingEntity:b}};
    world.beforeEvents.entityHurt.emit(pvp);
    assert.ok(pvp.cancel);
    a.inventory.setItem(9,new Stack("mm:loot"));
    a.equipment.Head.damage=80;
    system.currentTick=original.expires;
    await step();
    assert.equal(state().phase,"completed");
    await restart();
    await step(5);
    assert.equal(state(),null);
    assert.equal(a.getDynamicProperty("mm:exp_unlocked"),5);
    assert.equal(b.getDynamicProperty("mm:exp_unlocked"),13);
    assert.equal(a.equipment.Head.damage,80);
    assert.equal(a.inventory.getItem(9).typeId,"mm:loot");
    assert.equal(areas.size,0);
});
test("death, transfers, bottles, reconnect, replay and interrupted cleanup",async()=>{
    const a=makePlayer("dead"), b=makePlayer("offline");
    a.equipment.Chest=new Stack("mm:meteor_chestplate");
    a.equipment.Chest.nameTag="Astralith";
    a.equipment.Head.props["mm:azsilva_source"]="original";
    await controller.openExpedition(a);
    await controller.openExpedition(b);
    b.inventory.setItem(8,a.equipment.Head);
    a.equipment.Head=undefined;
    a.equipment.Chest.damage=119;
    a.inventory.setItem(7,new Stack("loot"));
    a.xp=201;
    world.afterEvents.itemUse.emit({source:a,itemStack:a.inventory.getItem(2)});
    a.health=0;
    world.afterEvents.entityDie.emit({deadEntity:a});
    world.afterEvents.entityDie.emit({deadEntity:b});
    players.delete(b.id);
    world.afterEvents.playerLeave.emit({playerId:b.id});
    await step();
    assert.equal(state().phase,"failed");
    a.health=20;
    world.afterEvents.playerSpawn.emit({player:a});
    await step();
    const restored=writes;
    await restart();
    await step(2);
    assert.equal(writes,restored);
    assert.equal(a.xp,98);
    assert.equal(a.inventory.getItem(2).amount,4);
    assert.equal(a.inventory.getItem(7),undefined);
    assert.equal(a.equipment.Head.trim,"gold");
    assert.equal(a.equipment.Head.props["mm:azsilva_source"],"original");
    assert.equal(a.equipment.Chest.typeId,"mm:meteor_chestplate");
    assert.equal(a.equipment.Chest.nameTag,"Astralith");
    assert.equal(a.equipment.Chest.damage,23);
    assert.equal(a.equipment.Head.props.mythic,57);
    assert.equal(a.inventory.getItem(0),undefined);
    players.set(b.id,b);
    world.afterEvents.playerSpawn.emit({player:b});
    failCell=true;
    await step(3);
    assert.equal(b.inventory.getItem(8),undefined);
    assert.equal(state().phase,"cleaning");
    assert.equal(areas.size,0);
    failCell=false;
    await restart();
    await step(2);
    assert.equal(state(),null);
    assert.equal(structures.size,0);
});
test("solo disconnect, active restart and technical generation refund",async()=>{
    for (const reason of ["disconnect","restart","technical","exit","fall"]) {
        const a=makePlayer(reason);
        failGeneration=reason==="technical";
        if (failGeneration) await assert.rejects(controller.openExpedition(a),/Jigsaw error/);
        else await controller.openExpedition(a);
        if (reason==="restart") { await step(600);await restart(); }
        if (reason==="disconnect") world.afterEvents.playerLeave.emit({playerId:a.id});
        if (reason==="exit") world.afterEvents.playerDimensionChange.emit({player:a,toDimension:home});
        if (reason==="fall") { a.location={...a.location,y:9};await step(); }
        await step(5);
        assert.equal(state(),null);
        assert.equal(Boolean(a.inventory.getItem(0)),failGeneration);
        assert.equal(a.getDynamicProperty("mm:exp_unlocked"),undefined);
    }
});
test("corrupt structure quarantines before replacement, recovery retries",async()=>{
    failGeneration=false;
    const a=makePlayer("vault");
    await controller.openExpedition(a);
    const saved=structures.get(state().party[0].snapshot);
    const original=saved[1][9].damage;
    saved[1][9].damage=99;
    a.equipment.Head=undefined;
    await restart();
    await step(2);
    assert.equal(state().party[0].stage,"restore");
    assert.equal(a.equipment.Head,undefined);
    assert.equal(a.hasTag("mm:exp_member"),true);
    saved[1][9].damage=original;
    assert.equal(controller.retryRecovery(),true);
    await step(4);
    assert.equal(a.equipment.Head.damage,original);
    assert.equal(state(),null);
});
test("interrupted generation cleans reserved envelope and locks new entry",async()=>{
    const origin={x:155,y:65,z:155};
    properties.set("mm:expedition_v1",JSON.stringify({id:99,phase:"generating",dirty:true,party:[],
        cursor:0,origin,region:region(origin,realm.heightRange)}));
    await restart();
    const p=makePlayer("busy");
    await controller.openExpedition(p);
    assert.ok(p.inventory.getItem(0));
    await step(2);
    assert.equal(state(),null);
    assert.equal(areas.size,0);
});
test("level selection, locked join, remaining clock, time rewards and group unlocks",async()=>{
    const a=makePlayer("leader"), b=makePlayer("guest");
    a.setDynamicProperty("mm:exp_unlocked",10);
    forms.push({formValues:["8.5"]});
    await controller.openExpedition(a);
    assert.equal(state(),null);
    forms.push({formValues:["8"]});
    await controller.openExpedition(a);
    assert.equal(scores.get("mm_expedition").getScore("level"),8);
    await controller.openExpedition(b);
    assert.equal(state().party.length,1);
    assert.ok(b.inventory.getItem(0));
    b.setDynamicProperty("mm:exp_unlocked",8);
    await controller.openExpedition(b);
    const deadline=state().expires;
    controller.extend(a.id,200);
    system.currentTick=deadline;
    await step();
    assert.equal(scores.get("mm:altered_time").getScore(a),199);
    assert.equal(scores.get("mm:altered_time").getScore(b),199);
    system.currentTick=deadline+200;
    await step(6);
    assert.equal(a.getDynamicProperty("mm:exp_unlocked"),13);
    assert.equal(b.getDynamicProperty("mm:exp_unlocked"),13);
    assert.equal(state(),null);
});
test("cleanup batches delete contents, resume a cell and leave outside actors alone",async()=>{
    const {clean}=await import("../BP/scripts/expedition/region.js");
    const job={region:{min:{x:0,y:0,z:0},max:{x:63,y:63,z:31}},cursor:0};
    const actors=[["item",0],["alterbeast",6],["chest_minecart",50],["other",64]].map(([typeId,x])=>({
        typeId,location:{x,y:10,z:2},isValid:true,remove(){this.isValid=false}
    }));
    const original={...realm};
    const contents=new Set([0,32]);
    let failure=true;
    realm.getEntities=()=>actors.filter(e=>e.isValid);
    realm.containsBlock=volume=>{
        if (failure && volume.min.x===32) throw Error("simulated unload");
        return contents.has(volume.min.x);
    };
    realm.fillBlocks=(volume,type)=>{
        assert.equal(type,"minecraft:air");
        assert.ok(volume.max.y-volume.min.y<32);
        contents.delete(volume.min.x);
    };
    try {
        await assert.rejects(clean(job,()=>{}),/simulated unload/);
        assert.equal(areas.size,0);
        assert.equal(job.cursor,1);
        failure=false;
        await clean(job,()=>{});
        assert.equal(job.cursor,4);
        assert.equal(contents.size,0);
        assert.deepEqual(actors.filter(e=>e.isValid).map(e=>e.typeId),["other"]);
    } finally {Object.assign(realm,original)}
});
