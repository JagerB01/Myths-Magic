import { world, system, CommandPermissionLevel, CustomCommandStatus, InputPermissionCategory } from "@minecraft/server";
import { ModalFormData, ActionFormData } from "@minecraft/server-ui";
import { BOARD, DIM, TAG, LEVEL, PLAYING, live, canJoin, validLevel, enter, finish, region, contains } from "./state.js";
import { loadCenter, release, generate, spawnPoint, clean } from "./region.js";
import { capture, restore, discard } from "./vault.js";
import { countdown, spawnRevoid } from "./effects.js";

const RECORD = "mm:expedition_v1";
const TITLE = "Alterrealm Expedition";
const move = InputPermissionCategory.Movement;
const board = () => world.scoreboard.getObjective(BOARD);
const clock = () => world.scoreboard.getObjective("mm:altered_time");
const now = () => system.currentTick;
const dimension = () => world.getDimension(DIM);
const maximum = p => p.getDynamicProperty(LEVEL) ?? 0;
const member = id => run?.party.find(m=>m.id === id && m.stage !== "done");
const alive = p => p?.isValid && p.getComponent("minecraft:health")?.currentValue > 0;
let run, ready = false, testing = false, busy = false, retryAt = 0;
export const enabled = () => ready && testing && world.getDynamicProperty("mm:disablealterrealm") === false;

function save() {
    world.setDynamicProperty(RECORD,run ? JSON.stringify(run) : undefined);
}

function warn(error) {
    console.warn("[Alterrealm " + (run?.id ?? "idle") + " / " + (run?.phase ?? "inactive") + "] " + error);
}

function stop(outcome, reason) {
    if (!finish(run,outcome,reason)) return;
    save(); // Commit the outcome before touching inventories, XP or terrain.
    board().setScore("live",0);
    world.setDynamicProperty("mm:revoid_spawn_countdown",-1);
    if (outcome !== "success") warn(reason);
}

function lock(p) {
    if (!p.hasTag(TAG)) p.addTag(TAG);
    if (p.inputPermissions.isPermissionCategoryEnabled(move)) p.inputPermissions.setPermissionCategory(move,false);
}

function requestSync(p,stage) {
    if (board().getScore(p) !== stage) board().setScore(p,stage);
    system.sendScriptEvent("mm:exp_sync",p.id);
}

function keyReady(p) {
    return enabled() && alive(p) && p.dimension.id !== DIM && !member(p.id) &&
        !p.getDynamicProperty("mm:altered") && !p.hasTag(TAG) &&
        p.getComponent("minecraft:equippable").getEquipment("Mainhand")?.typeId === "mm:altered_key";
}

// Only the leader awaits chunk loading. Reserve the singleton before yielding.
async function start(p, level) {
    const id = Number(world.getDynamicProperty("mm:exp_serial") ?? 0) + 1;
    world.setDynamicProperty("mm:exp_serial",id);
    const coord = () => 130 + Math.round(Math.random()*50);
    const origin = {x:coord(), y:65, z:coord()};
    run = {id, phase:"generating", level, origin, party:[], cursor:0,
        region:region(origin,dimension().heightRange), dirty:false};
    save();
    busy = true;
    try {
        const b = board();
        b.setScore("live",0);
        b.setScore("reserved",1);
        b.setScore("serial",id);
        b.setScore("level",level);
        b.setScore("ms",0);
        b.setScore("mfs",0);
        system.sendScriptEvent("mm:exp_probe",String(id));
        await loadCenter(run);
        await system.waitTicks(5);
        if (b.getScore("ms") !== id || b.getScore("mfs") !== id)
            throw Error("MineScape or enabled Mob Far Scaling did not acknowledge");
        if (!keyReady(p) || !validLevel(level,maximum(p))) throw Error("Entry changed");
        await prepare(p,true);
    } catch (error) {
        stop("technical",String(error));
        throw error;
    } finally { busy = false; }
}

// MineScape stamps each original Mythic in its own namespace before the
// native snapshot. This handshake is not admission and cannot spend a key.
async function prepare(p,leader) {
    const expected = run;
    if (p.hasTag("mm:exp_prepare")) throw Error("Preparation already pending");
    p.addTag("mm:exp_prepare");
    try {
        requestSync(p,1);
        for (let i=0;i<40 && p.isValid && board().getScore(p) !== 2;i++) await system.waitTicks(1);
        if (run !== expected || !keyReady(p) || board().getScore(p) !== 2 ||
            !validLevel(expected.level,maximum(p)) ||
            (leader ? run.phase !== "generating" : !canJoin(run,expected.id,expected.level,maximum(p),now())))
            throw Error("Stale confirmation or MineScape preparation failed");
        admit(p);
    } finally {
        if (p.isValid) {
            p.removeTag("mm:exp_prepare");
            if (!member(p.id)) board().removeParticipant(p);
        }
    }
}

function publishBounds() {
    for (const axis of ["x","y","z"]) {
        board().setScore(axis+"0",run.region.min[axis]);
        board().setScore(axis+"1",run.region.max[axis]);
    }
}

function admit(p) {
    const leader = run.phase === "generating";
    const m = {id:p.id, from:p.location, dimension:p.dimension.id,
        movement:p.inputPermissions.isPermissionCategoryEnabled(move),
        snapshot:"mm:exp_"+run.id+"_"+run.party.length, stage:"arming"};
    capture(run,m,p);
    run.party.push(m);
    try {
        save();
        lock(p);
        p.setDynamicProperty("mm:alter_loc",m.from);
        p.setDynamicProperty("mm:alter_dim",m.dimension);
        p.setDynamicProperty("mm:altered",true);
        p.dimension.playSound("item.altered_key.use",p.location);
        p.playSound("item.altered_key.use");
        for (const i of [0,1]) p.dimension.spawnParticle("mm:altered_key_use_"+i,p.location);
        p.addEffect("nausea",140,{showParticles:false});
        p.runCommand("camera @s fade time 0 5 5 color 0 0 0");
        for (const effect of ["resistance","slow_falling","blindness","darkness"])
            p.addEffect(effect,effect === "resistance" || effect === "slow_falling" ? 66 : 86,
                {amplifier:effect === "resistance" ? 5 : 0,showParticles:false});
        if (leader) {
            run.dirty = true;
            save();
            publishBounds();
            board().setScore("live",1);
            run.revoidAt = now()+2400;
            world.setDynamicProperty("mm:revoid_spawn_countdown",2400);
            generate(run);
            publishBounds();
            save();
            run.spawn = spawnPoint(run);
            world.setDynamicProperty("mm:alter_location",run.spawn);
        }
        p.teleport(run.spawn,{dimension:dimension()});
        if (p.dimension.id !== DIM) throw Error("Transport failed");
        enter(run,now());
        m.stage = "inside";
        save();
        p.inputPermissions.setPermissionCategory(move,m.movement);
        system.runTimeout(()=>{ if (p.isValid && member(m.id) === m) p.playSound("item.altered_key.use"); },40);
    } catch (error) {
        // A broken transport must never make the rest of the party eligible
        // for a second successful extraction.
        stop("technical","Entry failed: "+error);
        throw error;
    }
}

export async function openExpedition(p) {
    if (!keyReady(p)) {
        if (p.isValid) p.playSound("item.altered_key.fail");
        return;
    }
    const existing = run;
    let level = existing?.level ?? 0;
    let body;
    if (existing) {
        if (existing.phase !== "accepting" || now() >= existing.joinUntil) {
            p.playSound("item.altered_key.fail");
            return;
        }
        body = "Level "+level+"\n"+Math.ceil((existing.joinUntil-now())/20)+"s\nParticipants: "+existing.party.length;
    } else {
        if (maximum(p)>0) {
            const select = await new ModalFormData().title(TITLE)
                .textField("Level 0 – Level "+maximum(p),"Level 0",{defaultValue:"0"})
                .submitButton("Continue").show(p);
            if (select.canceled) return;
            const input = String(select.formValues[0]).trim();
            if (!/^\d+$/.test(input) || !validLevel(Number(input),maximum(p))) return;
            level = Number(input);
        }
        body = "Level "+level;
    }
    const confirm = await new ActionFormData().title(TITLE).body(body)
        .button(existing ? "Join" : "Confirm").button("Cancel").show(p);
    if (confirm.canceled || confirm.selection !== 0) return;
    if (!keyReady(p) || existing !== run || !canJoin(run,existing?.id,level,maximum(p),now())) {
        if (p.isValid) p.playSound("item.altered_key.fail");
        return;
    }
    if (existing) await prepare(p,false);
    else await start(p,level);
}

// Do not lose the existing Alterbeast time reward. Each kill contributes
// exactly the original twenty 10-tick increments to the common deadline.
export function extend(id,ticks) {
    if (!PLAYING.includes(run?.phase) || !member(id) || now() >= run.expires) return;
    run.expires += ticks;
}

function play() {
    const tick = now();
    if (run.phase === "accepting" && tick >= run.joinUntil) {
        run.phase = "active";
        save();
    }
    for (const m of run.party) {
        const p = world.getEntity(m.id);
        if (!alive(p) || p.dimension.id !== DIM || p.location.y <= 10 || !inside(p.location))
            return stop("failure","Departure, death or boundary breach");
    }
    if (tick >= run.expires) return stop("success","Timer expired");
    const left = run.expires-tick, revoid = run.revoidAt-tick;
    if (revoid >= -1) world.setDynamicProperty("mm:revoid_spawn_countdown",revoid);
    if (revoid === -2) spawnRevoid(dimension(),run.spawn);
    for (const m of run.party) {
        const p = world.getEntity(m.id);
        clock().setScore(p,left);
        countdown(p,left);
    }
}

function resolve(m,p) {
    lock(p);
    if (m.stage === "restore") {
        restore(run,m,p);
        m.stage = "merge";
        save();
        requestSync(p,3);
        return;
    }
    if (m.stage === "return") {
        p.teleport(m.from,{dimension:world.getDimension(m.dimension)});
        if (p.dimension.id !== m.dimension) throw Error("Success return pending");
        m.stage = "companion";
        save();
    }
    if (m.stage === "merge" || m.stage === "companion") {
        const stage = m.stage === "merge" ? 3 : 5;
        if (board().getScore(p) !== stage+1) {
            if (board().getScore(p) !== stage || now()%40 === 0) {
                if (board().getScore(p) === stage && now()%400 === 0) warn("Waiting for MineScape stage "+stage+" for "+m.id);
                requestSync(p,stage);
            }
            return;
        }
        m.stage = "transport";
        save();
    }
    if (m.stage === "transport") {
        if (run.outcome !== "success" || p.dimension.id !== m.dimension) p.teleport(m.from,{dimension:world.getDimension(m.dimension)});
        if (p.dimension.id !== m.dimension) throw Error("Return pending for "+m.id);
        if (run.outcome === "success" && maximum(p) < run.level+5) p.setDynamicProperty(LEVEL,Math.min(2147483647,run.level+5));
        p.setDynamicProperty("mm:altered",false);
        p.setDynamicProperty("mm:alter_loc",undefined);
        p.setDynamicProperty("mm:alter_dim",undefined);
        clock().setScore(p,-1);
        p.startItemCooldown("power_item",0);
        m.stage = "retire";
        save();
    }
    discard(m);
    board().removeParticipant(p);
    p.inputPermissions.setPermissionCategory(move,m.movement);
    p.removeTag(TAG);
    m.stage = "done";
    save();
    p.playSound("alterrealm.return");
    p.runCommand("stopsound @s mob.revoid.chase");
}

async function recover() {
    busy = true;
    try {
        if (run.phase !== "cleaning") {
            const pending = run.party.filter(m=>m.stage !== "done");
            if (pending.length && pending.every(m=>!alive(world.getEntity(m.id)))) {
                release();
                retryAt = now()+40;
                return;
            }
            if (pending.some(m=>m.stage === "restore" && alive(world.getEntity(m.id))) && !world.tickingAreaManager.hasTickingArea("mm_exp_center"))
                await loadCenter(run);
            for (const m of run.party) {
                if (m.stage === "done") continue;
                const p = world.getEntity(m.id);
                if (!alive(p)) continue;
                try { resolve(m,p); }
                catch (error) { warn("Pending recovery "+m.id+": "+error); retryAt = now()+40; }
            }
            if (run.party.some(m=>m.stage !== "done")) return;
            run.phase = "cleaning";
            save();
        }
        if (run.dirty) await clean(run,save);
        else release();
        board().setScore("reserved",0);
        world.setDynamicProperty(RECORD,undefined);
        run = undefined;
    } catch (error) {
        warn("Recovery paused: "+error);
        retryAt = now()+100;
    } finally { busy = false; }
}

system.beforeEvents.startup.subscribe(({customCommandRegistry})=>{
    customCommandRegistry.registerCommand({name:"mm:expeditiontest",description:"Enable expeditions for this test session only",
        permissionLevel:CommandPermissionLevel.Admin,cheatsRequired:true},()=>{
        testing = true;
        return {status:CustomCommandStatus.Success,message:"Expeditions enabled for this session. Use disposable worlds only."};
    });
});

world.afterEvents.worldLoad.subscribe(()=>{
    const data = world.getDynamicProperty(RECORD);
    if (data) run = JSON.parse(String(data));
    if (!board()) world.scoreboard.addObjective(BOARD);
    board().setScore("live",0);
    board().setScore("reserved",run ? 1 : 0);
    if (live(run)) stop("failure","Interrupted expedition");
    for (const p of world.getPlayers({tags:["mm:exp_prepare"]})) p.removeTag("mm:exp_prepare");
    ready = true;
});

system.runInterval(()=>{
    if (!ready || !run) return;
    if (now()%10 === 0) {
        for (const p of dimension().getPlayers()) {
            if (!member(p.id)) eject(p);
        }
    }
    if (busy || now()<retryAt) return;
    if (!live(run)) { recover(); return; }
    try { play(); }
    catch (error) { stop("technical","Controller: "+error); }
},1);

function inside(pos) {
    const {min,max} = run.region;
    return contains(run.region,pos) && pos.x >= min.x+16 && pos.x < max.x-15 &&
        pos.z >= min.z+16 && pos.z < max.z-15 && pos.y < max.y-16;
}

function locked(p) {
    const m = member(p.id);
    if (m) return m.stage !== "inside" || p.dimension.id !== DIM || !inside(p.location);
    return p.dimension.id === DIM || p.hasTag(TAG) || p.hasTag("mm:exp_prepare");
}

function eject(p) {
    if (!p.isValid || p.dimension.id !== DIM || member(p.id)) return;
    const home = p.getSpawnPoint();
    const fallback = world.getDefaultSpawnLocation();
    if (home && home.dimension.id !== DIM) p.teleport(home,{dimension:home.dimension});
    else {
        const overworld = world.getDimension("overworld");
        const y = Math.max(overworld.heightRange.min+1,Math.min(fallback.y,overworld.heightRange.max-2));
        p.addEffect("slow_falling",400,{showParticles:false});
        p.teleport({...fallback,y},{dimension:overworld});
    }
}

world.afterEvents.playerDimensionChange.subscribe(({player:p,toDimension})=>{
    if (member(p.id) && toDimension.id !== DIM) stop("failure","Unexpected dimension change");
    if (toDimension.id === DIM) eject(p);
});
world.afterEvents.playerSpawn.subscribe(({player:p})=>{
    p.removeTag("mm:exp_prepare");
    if (member(p.id)) {
        if (live(run)) stop("failure","Unexpected respawn");
        retryAt = 0;
    } else if (p.dimension.id === DIM && !p.getDynamicProperty("mm:altered")) eject(p);
});
world.afterEvents.playerLeave.subscribe(({playerId})=>{
    if (member(playerId)) stop("failure","Participant disconnected");
});
world.afterEvents.entityDie.subscribe(({deadEntity})=>{
    if (member(deadEntity.id)) stop("failure","Participant died");
},{entityTypes:["minecraft:player"]});
system.afterEvents.scriptEventReceive.subscribe(({id,sourceEntity})=>{
    if (id === "mm:return_failsafe" && sourceEntity && member(sourceEntity.id))
        stop("failure","Return failsafe");
});

const escape = id => /:(?:.*waystone.*|.*warp_key.*|ender_chest|ender_pearl|chorus_fruit|nether_portal|portal|end_portal|end_gateway|ender_eye|end_portal_frame|nether_portal_frame|gateway_key|teleport_scroll|recall_potion)$/.test(id);
world.beforeEvents.itemUse.subscribe(e=>{
    if (locked(e.source) || (member(e.source.id) && (escape(e.itemStack.typeId) || e.itemStack.hasTag("mm:external_transport")))) e.cancel = true;
});
world.afterEvents.itemUse.subscribe(({source,itemStack})=>{
    const m = member(source.id);
    if (m?.stage === "inside" && itemStack.typeId === "minecraft:experience_bottle" && source.getGameMode() !== "Creative") {
        m.thrown++;
        save();
    }
});
world.beforeEvents.playerInteractWithBlock.subscribe(e=>{
    if (locked(e.player) || (member(e.player.id) &&
        (!inside(e.block.location) || escape(e.block.typeId) || escape(e.itemStack?.typeId) ||
         e.itemStack?.hasTag("mm:external_transport") ||
         (e.block.typeId === "minecraft:obsidian" && ["minecraft:flint_and_steel","minecraft:fire_charge"].includes(e.itemStack?.typeId))))) e.cancel = true;
});
world.beforeEvents.playerInteractWithEntity.subscribe(e=>{
    if (locked(e.player) || (member(e.player.id) && (escape(e.target.typeId) || escape(e.itemStack?.typeId) || e.itemStack?.hasTag("mm:external_transport")))) e.cancel = true;
});
world.beforeEvents.playerBreakBlock.subscribe(e=>{
    if (locked(e.player) || (member(e.player.id) && !inside(e.block.location))) e.cancel = true;
});
world.beforeEvents.entityItemPickup.subscribe(e=>{
    if (e.entity.typeId === "minecraft:player" && locked(e.entity)) e.cancel = true;
});
world.beforeEvents.entityHurt.subscribe(e=>{
    const target = e.hurtEntity;
    if (locked(target)) { e.cancel = true; return; }
    if (!member(target.id)) return;
    const source = e.damageSource;
    const attacker = source.damagingProjectile?.getComponent("minecraft:projectile")?.owner ?? source.damagingEntity;
    if (attacker && attacker.id !== target.id && member(attacker.id)) e.cancel = true;
},{entityFilter:{type:"minecraft:player"}});

export function retryRecovery() {
    if (!run || live(run) || busy) return false;
    retryAt = 0;
    return true;
}
