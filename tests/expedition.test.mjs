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
let tick, commands, generations = 0, failGeneration = false, failCell = false, writes = 0, answers = true;
const key = p => JSON.stringify([p.x,p.y,p.z]);
const clone = i => i && Object.assign(new Stack(i.typeId),structuredClone(i),{inside:i.inside?.map(clone)});
class Stack {
    constructor(typeId,amount=1,inside) {
        Object.assign(this,{typeId,amount,lockMode:"slot",keepOnDeath:true,nameTag:"Test",
            props:{mythic:57},trim:"gold",damage:23,inside});
    }
    getRawLore(){return [{text:"custom"}]}
    getCanDestroy(){return []}
    getCanPlaceOn(){return []}
    getDynamicPropertyIds(){return Object.keys(this.props)}
    getDynamicProperty(k){return this.props[k]}
    getComponent(id) {
        // Handed out for reading. Any script that writes into a stored Tome fails the test.
        if (id==="minecraft:inventory") return this.inside && {container:{size:this.inside.length,
            getItem:i=>clone(this.inside[i]),setItem(){throw Error("a Tome was written")}}};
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
    getPlayers:()=>[],getDefaultSpawnLocation:()=>({x:0,y:64,z:0}),
    beforeEvents:signals(),afterEvents:signals(),
    getDynamicProperty:k=>properties.get(k),getDynamicPropertyIds:()=>[...properties.keys()],
    setDynamicProperty(k,v){
        if (typeof v==="string") assert.ok(v.length<=32767,k+" is too long for the game");
        v===undefined?properties.delete(k):properties.set(k,v);
    },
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
            (typeof saved==="string"?structures.get(saved):saved).forEach((slots,dx)=>{
                const b=d.getBlock({...pos,x:pos.x+dx});
                b.setType("minecraft:barrel");
                slots.forEach((item,i)=>b.inventory.setItem(i,item));
            });
        }
    }
};
const system = {
    currentTick:0,beforeEvents:signals(),afterEvents:signals(),
    runInterval(fn){tick=fn;return 1},clearRun(){tick=undefined},run:fn=>fn(),runTimeout(){},waitTicks:async()=>{},
    sendScriptEvent(id,message) {
        const b=scores.get("mm_expedition");
        if (id==="mm:exp_probe") for (const k of ["ms","mfs"]) b.setScore(k,Number(message));
        if (id==="mm:exp_sync" && answers) b.setScore(message,b.getScore(message)+1);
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
        CommandPermissionLevel={GameDirectors:1},CustomCommandParamType={Boolean:1,String:2},CustomCommandStatus={Success:0,Failure:1};
        export class BlockVolume {constructor(min,max){this.min=min;this.max=max}}`;
    return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(code)};
}});
world.scoreboard.addObjective("mm:altered_time");
properties.set("mm:disablealterrealm",false);
let controller,boot=0;
const record = () => JSON.parse(properties.get("mm:expedition_v1") ?? "null");
const state = () => record()?.run ?? null;
const owed = () => record()?.owed ?? [];
async function restart(){
    world.beforeEvents=signals(); world.afterEvents=signals();
    system.beforeEvents=signals(); system.afterEvents=signals();
    areas.clear();
    controller=await import("../BP/scripts/expedition/controller.js?boot="+ ++boot);
    tick=undefined;
    commands={};
    system.beforeEvents.startup.emit({customCommandRegistry:{registerCommand({name},fn){commands[name]=fn}}});
    world.afterEvents.worldLoad.emit();
    // The switch is set once and survives restarts.
    if (boot===1) { assert.equal(controller.enabled(),false); commands["mm:alterrealmruns"]({},true); }
    assert.equal(controller.enabled(),true);
}
function makePlayer(id) {
    const tags=new Set(),props=new Map(),inventory=container(36),equipment={Head:new Stack("mm:awakened_azsilva_helmet")};
    inventory.setItem(0,new Stack("mm:altered_key"));
    inventory.setItem(2,new Stack("minecraft:experience_bottle",5));
    const messages=[];
    const p={id,name:id,messages,sendMessage:m=>messages.push(m),onScreenDisplay:{setActionBar:m=>messages.push(m)},
        getSpawnPoint(){},typeId:"minecraft:player",isValid:true,health:20,inventory,equipment,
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
    for (let i=0;i<n;i++) {system.currentTick++;tick?.();await new Promise(resolve=>setImmediate(resolve))}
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
    assert.equal(tick,undefined,"nothing ticks while the Alterrealm is empty");
    const a=makePlayer("a"), b=makePlayer("b");
    forms.push({canceled:true});
    await controller.openExpedition(a);
    assert.equal(state(),null);
    await Promise.all([a,b].map(controller.openExpedition));
    assert.equal(generations,1);
    const original=state();
    assert.equal(original.party.length,1);
    assert.ok(b.inventory.getItem(0));
    system.currentTick+=595;
    b.setDynamicProperty("mm:exp_unlocked",13);
    await controller.openExpedition(b);
    assert.equal(state().expires,original.expires);
    assert.equal(state().party.length,2);
    await step(10);
    const c=makePlayer("late");
    await controller.openExpedition(c);
    assert.ok(c.inventory.getItem(0));
    assert.match(c.messages.at(-1),/already going/);
    assert.equal(state().phase,"active");
    const pvp={hurtEntity:a,damageSource:{damagingEntity:b}};
    world.beforeEvents.entityHurt.emit(pvp);
    assert.ok(pvp.cancel);
    a.inventory.setItem(9,new Stack("mm:loot"));
    a.equipment.Head.damage=80;
    const written=writes;
    system.currentTick=original.expires-1;
    tick();
    system.currentTick++; tick();
    assert.equal(owed().length,2);
    await restart();
    await step(6);
    assert.equal(record(),null);
    assert.equal(writes,written,"a win never touches the inventory");
    assert.equal(a.getDynamicProperty("mm:exp_unlocked"),5);
    assert.equal(b.getDynamicProperty("mm:exp_unlocked"),13);
    assert.equal(a.inventory.getItem(9).typeId,"mm:loot");
    assert.equal(a.dimension,home);
    assert.equal(areas.size,0);
    assert.equal(tick,undefined);
});
const relic = (id,xp) => { const s=new Stack("pskills:"+id+"_mythic"); s.props={xp}; return s; };
const fullTome = () => new Stack("passiveskills:soul_vessel_7",1,Array.from({length:40},(_,i)=>relic("r"+i,i*37)));
test("a lost run puts a full Tome back exactly, also when someone else has it",async()=>{
    const a=makePlayer("dead"), b=makePlayer("offline"), tome=fullTome();
    a.equipment.Offhand=clone(tome);
    a.equipment.Chest=new Stack("mm:requiem_chestplate");
    a.equipment.Head.props["mm:source"]="original";
    await controller.openExpedition(a);
    await controller.openExpedition(b);
    assert.equal(state().party.length,2);
    b.inventory.setItem(8,a.equipment.Offhand);
    a.equipment.Offhand=undefined;
    a.equipment.Chest.damage=119;
    a.inventory.setItem(7,new Stack("loot"));
    a.xp=201;
    world.afterEvents.itemUse.emit({source:a,itemStack:a.inventory.getItem(2)});
    a.health=0; a.inventory.clearAll(); a.equipment.Head=a.equipment.Chest=undefined;
    world.afterEvents.entityDie.emit({deadEntity:a});
    players.delete(b.id);
    world.afterEvents.playerLeave.emit({playerId:b.id});
    await step();
    assert.equal(owed().length,2);
    a.health=20; a.dimension=home;
    world.afterEvents.playerSpawn.emit({player:a});
    await step(5);
    assert.deepEqual(a.equipment.Offhand,tome);
    assert.equal(a.xp,98);
    assert.equal(a.inventory.getItem(2).amount,4);
    assert.equal(a.inventory.getItem(7),undefined);
    assert.equal(a.equipment.Head.trim,"gold");
    assert.equal(a.equipment.Head.props["mm:source"],"original");
    assert.equal(a.equipment.Chest.damage,23);
    assert.equal(a.inventory.getItem(0),undefined,"the key is the price");
    assert.match(a.messages.at(-1),/without the key/);
    assert.equal(a.hasTag("mm:exp_member"),false);
    // The absent player does not hold up the Alterrealm.
    await step(3);
    assert.equal(state(),null);
    assert.deepEqual(owed().map(m=>m.id),["offline"]);
    assert.equal(tick,undefined);
    const c=makePlayer("next");
    await controller.openExpedition(c);
    assert.equal(state().party.length,1);
    // Back during someone else's run, still where they logged out. No Tome was duplicated.
    await restart();
    players.set(b.id,b);
    world.afterEvents.playerSpawn.emit({player:b});
    await step(8);
    assert.equal(b.inventory.getItem(8),undefined);
    assert.equal(b.dimension,home);
    assert.equal(record(),null);
    assert.equal(areas.size,0);
    assert.equal([...properties.keys()].filter(k=>k.includes("_audit_")).length,0);
});
test("restart at every stage of a lost run gives everything back once",async()=>{
    const tome=fullTome();
    for (let stop=0;stop<7;stop++) {
        const a=makePlayer("cut"+stop);
        a.equipment.Offhand=clone(tome);
        await controller.openExpedition(a);
        assert.equal(state().party.length,1);
        a.equipment.Offhand=undefined;
        a.inventory.setItem(20,new Stack("loot"));
        world.afterEvents.playerDimensionChange.emit({player:a,toDimension:home});
        await step(stop);
        await restart();
        await step(8);
        assert.deepEqual(a.equipment.Offhand,tome,"cut after "+stop);
        assert.equal(a.inventory.getItem(20),undefined);
        assert.equal(a.hasTag("mm:exp_member"),false);
        assert.equal(record(),null);
    }
});
test("disconnect, restart, fall and a dungeon that fails to generate",async()=>{
    for (const reason of ["disconnect","restart","technical","exit","fall","switched"]) {
        const a=makePlayer(reason);
        failGeneration=reason==="technical";
        const before=JSON.stringify(a.inventory.slots);
        if (reason==="switched") {
            const place=world.structureManager.placeJigsawStructure;
            world.structureManager.placeJigsawStructure=(...args)=>{a.inventory.setItem(0,new Stack("stick"));return place(...args)};
            await controller.openExpedition(a);
            world.structureManager.placeJigsawStructure=place;
            assert.match(a.messages.at(-1),/Your key is not lost/);
        } else await controller.openExpedition(a);
        if (failGeneration) assert.equal(JSON.stringify(a.inventory.slots),before,"nothing was touched");
        if (reason==="restart") { await step(600); await restart(); }
        if (reason==="disconnect") world.afterEvents.playerLeave.emit({playerId:a.id});
        if (reason==="exit") world.afterEvents.playerDimensionChange.emit({player:a,toDimension:home});
        if (reason==="fall") { a.location={...a.location,y:9}; await step(5); }
        await step(8);
        assert.equal(record(),null,reason);
        assert.equal(a.inventory.getItem(0)?.typeId,{technical:"mm:altered_key",switched:"stick"}[reason]);
        assert.equal(a.getDynamicProperty("mm:exp_unlocked"),undefined);
    }
});
test("an unreadable copy never touches the inventory, and the player is let go with the copy kept",async()=>{
    failGeneration=false;
    const a=makePlayer("vault");
    await controller.openExpedition(a);
    const name=state().party[0].snapshot, saved=structures.get(name), original=saved[1][9].damage;
    saved[1][9].damage=99;
    a.equipment.Head=undefined;
    const before=writes;
    await restart();
    await step(2);
    assert.equal(owed()[0].stage,"restore");
    assert.equal(writes,before);
    await step(400);
    assert.equal(record(),null);
    assert.equal(a.hasTag("mm:exp_member"),false);
    assert.ok(a.messages.some(m=>m.includes('/mm:alterrealmbackup "vault"')));
    assert.ok(structures.has(name));
    saved[1][9].damage=original;
    a.location={x:300.5,y:70.2,z:300.5}; a.dimension=realm;
    commands["mm:alterrealmbackup"]({sourceEntity:a},"VAULT");
    assert.match(a.messages.at(-1),/Placed/);
    assert.equal(realm.getBlock({x:301,y:70,z:300}).inventory.getItem(9).damage,original);
    a.dimension=home;
    commands["mm:alterrealmbackup"]({sourceEntity:a},"nobody");
    assert.match(a.messages.at(-1),/no copy/);
});
test("a failed read that clears up restores normally, and one copy per player is kept",async()=>{
    const a=makePlayer("again");
    for (let i=0;i<2;i++) {
        a.inventory.setItem(0,new Stack("mm:altered_key"));
        await controller.openExpedition(a);
        const saved=structures.get(state().party[0].snapshot), bad=saved[1][9];
        saved[1][9]=undefined;
        a.equipment.Head=undefined;
        world.afterEvents.playerDimensionChange.emit({player:a,toDimension:home});
        await step(2);
        assert.equal(a.equipment.Head,undefined);
        saved[1][9]=bad;
        assert.equal(controller.retryRecovery(),true);
        await step(8);
        assert.equal(a.equipment.Head.damage,23);
        assert.equal(record(),null);
    }
    assert.equal(properties.get("mm:exp_backup_again")!==undefined,true);
    const kept=JSON.parse(properties.get("mm:exp_backup_again")).snapshot;
    assert.equal([...structures.keys()].filter(k=>k===kept).length,1);
    assert.equal(structures.size,[...properties.keys()].filter(k=>k.startsWith("mm:exp_backup_")).length);
});
test("MineScape not answering refuses entry, and never holds a returning player",async()=>{
    const a=makePlayer("quiet");
    answers=false;
    await controller.openExpedition(a);
    assert.ok(a.inventory.getItem(0));
    await step(4);
    assert.equal(record(),null);
    answers=true;
    await controller.openExpedition(a);
    answers=false;
    a.equipment.Head=undefined;
    world.afterEvents.playerDimensionChange.emit({player:a,toDimension:home});
    await step(420);
    assert.equal(a.equipment.Head.damage,23);
    assert.equal(a.hasTag("mm:exp_member"),false);
    answers=true;
    await step(5);
    assert.equal(record(),null);
});
test("interrupted generation is cleared before anyone enters again",async()=>{
    const origin={x:155,y:65,z:155};
    properties.set("mm:expedition_v1",JSON.stringify({owed:[],run:{id:99,phase:"generating",dirty:true,party:[],
        cursor:0,origin,region:region(origin,realm.heightRange)}}));
    failCell=true;
    await restart();
    const p=makePlayer("busy");
    await controller.openExpedition(p);
    assert.ok(p.inventory.getItem(0));
    assert.match(p.messages.at(-1),/cleared away/);
    await step(3);
    assert.equal(state().phase,"cleaning");
    failCell=false;
    await step(110);
    assert.equal(record(),null);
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
    system.currentTick=deadline+199;
    await step(8);
    assert.equal(a.getDynamicProperty("mm:exp_unlocked"),13);
    assert.equal(b.getDynamicProperty("mm:exp_unlocked"),13);
    assert.equal(record(),null);
});
test("things a lost run cannot undo are refused inside only",async()=>{
    const a=makePlayer("user");
    const use=typeId=>{const e={source:a,itemStack:new Stack(typeId)};e.itemStack.hasTag=()=>false;world.beforeEvents.itemUse.emit(e);return Boolean(e.cancel)};
    const refused=["5fs_br:legendary_accessory_bag","5fs_br:sky_star","5fs_br:full_mob_net","pskills:bonewick_lamp_small","minecraft:ender_pearl"];
    for (const id of refused) assert.equal(use(id),false,id);
    await controller.openExpedition(a);
    for (const id of refused) assert.equal(use(id),true,id);
    for (const id of ["minecraft:golden_apple","5fs_br:mob_net","mm:staff"]) assert.equal(use(id),false,id);
    world.afterEvents.playerLeave.emit({playerId:a.id});
    await step(8);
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
