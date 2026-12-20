// Node 24. Load the real subscriptions and active-work scheduler with a tick clock.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
const api = `
export const DimensionTypes = {};
export const EntityDamageCause = {magic:"magic", entityAttack:"entityAttack", projectile:"projectile", maceSmash:"maceSmash"};
export class MolangVariableMap { setFloat(k,v){ this[k]=v; } }
export const world = {afterEvents:{}, getDynamicProperty(){return this.reduced;}};
for(const event of ["entityHurt","entityHitEntity","playerSpawn","playerLeave","playerDimensionChange","worldLoad"])
    world.afterEvents[event] = {subscribe(fn){this.emit=fn}};
export const system = {
    currentTick:1, intervals:new Set(), timers:new Map(),
    runInterval(fn,n){if(n!==1)throw Error(); this.intervals.add(fn); return fn;},
    clearRun(fn){this.intervals.delete(fn)},
    runTimeout(fn,delay){this.timers.set(fn,this.currentTick+delay)},
    advance(n){
        while(n--){
            ++this.currentTick;
            for(const fn of [...this.intervals])fn();
            for(const [fn,at] of this.timers)if(at<=this.currentTick){this.timers.delete(fn);fn()}
        }
    }
};
`;
registerHooks({resolve(name, context, next) {
    return name === "@minecraft/server" ? {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(api)} : next(name,context);
}});
const {system,world} = await import("@minecraft/server");
const {onGravityWellChallenge} = await import("../BP/scripts/itemBehaviour/meteorArmour.js");
const events = world.afterEvents;
const slots = ["Head","Chest","Legs","Feet"], parts = ["helmet","chestplate","leggings","boots"];
let serial = 0;
function arena(pieces = 4) {
    const dim = {
        id:"mm:alterrealm", queries:[], mobs:[], sounds:[], particles:[],
        getEntities(options){this.queries.push(options);return this.mobs},
        playSound(id,pos){this.sounds.push([id,{...pos}])},
        spawnParticle(id,pos,vars){this.particles.push([id,{...pos},vars?.["variable.radius"]])}
    };
    const player = {
        id:"player"+serial++, typeId:"minecraft:player", isValid:true, dimension:dim,
        gear:parts.slice(0,pieces), tags:new Set(), props:new Map(),
        getComponent(){return {getEquipment:key=>({typeId:"mm:meteor_"+this.gear[slots.indexOf(key)]})}},
        hasTag(key){return this.tags.has(key)}, removeTag(key){this.tags.delete(key)},
        getDynamicProperty(key){return this.props.get(key)},
        setDynamicProperty(key,v){assert.equal(v,undefined);this.props.delete(key)}
    };
    function mob(x=0,typeId="minecraft:zombie",families=["monster"]) {
        const entity={
            id:"mob"+serial++, isValid:true, typeId, families, dimension:dim,
            location:{x,y:5,z:0}, tags:new Set(), effects:[], hits:[], impulses:[],
            health:{effectiveMax:500,currentValue:230,defaultValue:20},
            hasComponent(key){return key==="minecraft:is_tamed" && !!this.pet},
            hasTag(key){return this.tags.has(key)},
            getComponent(key){
                if(key==="minecraft:health") return this.health;
                if(key==="minecraft:type_family")return {hasTypeFamily:f=>this.families.includes(f)};
            },
            getVelocity(){return {x:0,y:0,z:0}},
            applyImpulse(v){this.impulses.push(v)},
            getEffect(){return this.existing},
            addEffect(id,time,options){this.effects.push([id,time,options.amplifier])},
            applyDamage(damage,damageSource){
                this.hits.push([damage,damageSource.cause,damageSource.damagingEntity.id]);
                events.entityHurt.emit({hurtEntity:this,damageSource,damage});
            }
        };
        dim.mobs.push(entity);
        return entity;
    }
    return {dim,player,mob};
}
function hurt(player,target,cause="entityAttack",damage=1,projectile){
    events.entityHurt.emit({hurtEntity:target,damage,damageSource:{cause,damagingEntity:player,damagingProjectile:projectile}});
}
function strike(player,target,reverse=false,cause="entityAttack"){
    const contact=()=>events.entityHitEntity.emit({damagingEntity:player,hitEntity:target});
    if(reverse)contact();
    hurt(player,target,cause);
    if(!reverse)contact();
}
function roll(value,fn){
    const original=Math.random;
    let calls=0;
    try{Math.random=()=>{calls++;return value};fn()}finally{Math.random=original}
    return calls;
}

test("all chance boundaries, all damage coefficients, unique captures and scaled HP",()=>{
    for(let pieces=1;pieces<=4;pieces++)for(let count=1;count<=7;count++){
        const {dim,player,mob}=arena(pieces);
        const targets=Array.from({length:count},(_,i)=>mob(i));
        dim.mobs.push(targets[0]);
        assert.equal(roll(pieces/20,()=>strike(player,targets[0])),1);
        assert.equal(dim.queries.length,0);
        system.advance(1);
        assert.equal(roll(pieces/20-0.000001,()=>strike(player,targets[0],true)),1);
        player.gear=parts.slice();
        system.advance(39);
        assert.equal(targets[0].hits.length,0);
        system.advance(1);
        for(const target of targets){
            assert.equal(target.hits.length,1);
            const [damage,cause,owner]=target.hits[0];
            assert.ok(Math.abs(damage-500*pieces*1.5*Math.min(count,5)/100)<1e-9);
            assert.deepEqual([cause,owner],["magic",player.id]);
        }
        assert.equal(dim.queries.length,1);
        assert.equal(system.intervals.size,0);
    }
});
test("fixed centre, inward impulses, short slows, live max HP, radius and invalid targets",()=>{
    const {player,dim,mob}=arena(2);
    const victim=mob(), near=mob(6), far=mob(6.01), left=mob(), dead=mob(), changed=mob(), tamed=mob();
    roll(0,()=>strike(player,victim));
    victim.location.x=3;
    left.dimension={id:"other"};dead.health.currentValue=0;changed.isValid=false;tamed.pet=true;
    near.health.effectiveMax=1000;
    system.advance(40);
    assert.deepEqual(dim.queries,[{location:{x:0,y:5,z:0},maxDistance:6}]);
    assert.ok(dim.particles.every(([,pos])=>pos.x===0));
    assert.deepEqual(dim.particles.filter(([id])=>id==="mm:gravity_ring").map(p=>p[2]),[6,4.5,3,1.5]);
    assert.equal(dim.particles.at(-1)[0],"mm:gravity_collapse");
    assert.deepEqual(dim.sounds.map(s=>s[0]),["item.astralith.resonance","item.astralith.collapse"]);
    assert.equal(near.impulses.length,20);
    assert.ok(near.impulses.every(v=>v.x<0 && Math.hypot(v.x,v.y,v.z)<=0.26));
    assert.deepEqual(near.effects,Array(10).fill(["slowness",4,1]));
    assert.equal(near.hits[0][0],60);
    assert.equal(victim.hits[0][0],30);
    for(const target of [far,left,dead,changed,tamed])assert.equal(target.hits.length,0);
    assert.equal(far.impulses.length,0);
});
test("boss identities, MFS tag, one-third damage and immunity to pull and slow",()=>{
    const {player,mob}=arena();
    const enemies=[mob(0,"minecraft:warden",[]),mob(1,"mm:sacred_statue"),mob(2,"mod:custom",["boss"]),
        mob(3,"mm:guardian_myth",["miniboss"]),mob(4),mob(5,"dungeons:nameless_one")];
    enemies[4].tags.add("mobfarscaling_boss_scaled");
    let grants=0;
    onGravityWellChallenge(()=>grants++);
    roll(0,()=>strike(player,enemies[0]));
    system.advance(40);
    for(const boss of enemies){
        assert.deepEqual(boss.hits,[[50,"magic",player.id]]);
        assert.deepEqual(boss.impulses,[]);assert.deepEqual(boss.effects,[]);
    }
    assert.equal(grants,1);
    onGravityWellChallenge(undefined);
});
test("friendly, passive, player, companion and dropped items never affect the count or roll",()=>{
    const {player,mob}=arena();
    const ignored=[mob(0,"minecraft:player"),mob(0,"minecraft:item"),mob(0,"mscompanion:vannaka"),
        mob(0,"minecraft:cow",["animal"]),mob(0),mob(0),mob(0,"addon:pet",["friendly","monster"])];
    ignored[4].tags.add("friendly");ignored[5].pet=true;
    const enemy=mob();enemy.existing={duration:60,amplifier:2};
    assert.equal(roll(0,()=>ignored.forEach(t=>strike(player,t))),0);
    roll(0,()=>strike(player,enemy));
    system.advance(40);
    assert.equal(enemy.hits[0][0],30);
    assert.equal(enemy.effects.length,0);
    for(const t of ignored)assert.equal(t.hits.length+t.impulses.length+t.effects.length,0);
});
test("ranged owner, piercing and repeated hits, secondary damage, spell imitation and zero gear",()=>{
    const {dim,player,mob}=arena(0);
    const a=mob(), b=mob(2), companion=mob(0,"mscompanion:veyr");
    const projectile={id:"arrow",getComponent:()=>({owner:player})};
    assert.equal(roll(0,()=>strike(player,a)),0);
    player.gear=[,,, "boots"];
    system.advance(1);
    assert.equal(roll(0,()=>{
        for(const cause of ["fireTick","magic","fall","override","entityExplosion","entityAttack"])hurt(player,a,cause);
        hurt(player,a,"projectile",0,projectile);
        hurt(player,a,"projectile",2,{id:"pet",getComponent:()=>({owner:companion})});
        strike(companion,a);
    }),0);
    assert.equal(roll(.1,()=>{hurt(undefined,a,"projectile",1,projectile);hurt(player,b,"projectile",1,projectile)}),1);
    system.advance(1);
    assert.equal(roll(.3,()=>{strike(player,a);strike(player,a)}),1);
    assert.equal(dim.queries.length,0);
    assert.equal(roll(.02,()=>hurt(undefined,a,"projectile",3,{...projectile,id:"fresh"})),1);
    assert.equal(roll(0,()=>system.advance(40)),0);
    assert.equal(a.hits[0][0],15);
});
test("independent players, mode settings, equipment swaps, cancellation and exact cooldown",()=>{
    const a=arena(1), b=arena(4), first=a.mob(), second=b.mob();
    world.reduced=true;
    roll(0,()=>strike(a.player,first,false,"maceSmash"));
    world.reduced=false;
    system.advance(7);
    roll(0,()=>strike(b.player,second));
    a.player.gear=[];
    system.advance(3);
    assert.equal(system.intervals.size,1);
    assert.ok(!a.dim.particles.some(p=>p[0]==="mm:gravity_fragments"));
    events.playerDimensionChange.emit({player:a.player});
    a.player.gear=parts;
    system.advance(37);
    assert.equal(first.hits.length,0);assert.equal(second.hits.length,1);
    assert.equal(system.intervals.size,0);
    system.advance(152);
    assert.equal(roll(0,()=>strike(a.player,first)),0);
    system.advance(1);
    assert.equal(roll(0,()=>strike(a.player,first)),1);
    events.playerLeave.emit({playerId:a.player.id});
    system.advance(40);
    assert.equal(first.hits.length,0);
    assert.equal(system.intervals.size,0);
    assert.equal(a.dim.queries.length,2);
    system.advance(300);
    assert.equal(system.timers.size,0);
});
test("legacy cleanup is idempotent and preserves unrelated data and inventory",()=>{
    const {player}=arena();
    player.tags=new Set(["mm:meteor_armour_drop_active","mm:meteor_armour_temp","other"]);
    player.props=new Map([["mm:airtime",42],["mm:airtime_o",41],["mm:former_height",200],["mm:mana",15]]);
    world.getAllPlayers=()=>[player];
    events.worldLoad.emit();
    events.playerSpawn.emit({player});
    assert.deepEqual([...player.tags],["other"]);
    assert.deepEqual([...player.props],[["mm:mana",15]]);
    assert.deepEqual(player.gear,parts);
    assert.equal(system.intervals.size,0);
});

test("velocity feedback draws a moving target inward without repeated scans",()=>{
    const {player,mob,dim}=arena();
    const centre=mob(), target=mob(5.9);
    let speed=0.11;
    target.getVelocity=()=>({x:speed,y:0,z:0});
    target.applyImpulse=v=>{speed+=v.x};
    roll(0,()=>strike(player,centre));
    for(let i=0;i<40;i++){
        target.location.x+=speed;
        speed*=0.6; // Approximate drag, not a Bedrock collision simulation.
        system.advance(1);
    }
    assert.ok(Math.abs(target.location.x)<1);
    assert.equal(target.hits.length,1);
    assert.equal(dim.queries.length,1);
});

test("eight simultaneous 24-mob fields share a timer and leave no scans or tasks behind",()=>{
    const groups=Array.from({length:8},()=>arena());
    for(const {player,mob} of groups){
        const targets=Array.from({length:24},(_,i)=>mob(i/5));
        roll(0,()=>strike(player,targets[0]));
    }
    assert.equal(system.intervals.size,1);
    system.advance(40);
    assert.equal(system.intervals.size,0);
    system.advance(500);
    for(const {dim} of groups){
        assert.equal(dim.queries.length,1);
        assert.equal(dim.particles.length,9);
        for(const target of dim.mobs)assert.deepEqual(target.hits.map(hit=>hit[0]),[150]);
    }
    assert.equal(system.timers.size,0);
});
