import { world, system, CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus, InputPermissionCategory } from "@minecraft/server";
import { ModalFormData, ActionFormData } from "@minecraft/server-ui";
import { BOARD, DIM, TAG, LEVEL, PLAYING, live, canJoin, validLevel, enter, finish, region, contains } from "./state.js";
import { loadCenter, loadVault, release, releaseVault, generate, spawnPoint, clean } from "./region.js";
import { capture, restore, keepBackup, settleBackup, placeBackup } from "./vault.js";
import { countdown, spawnRevoid } from "./effects.js";

// One record holds the run and everyone still owed their return: {run, owed}.
const RECORD = "mm:expedition_v1";
const OPEN = "mm:alterrealm_runs";
const TITLE = "Alterrealm Run";
const move = InputPermissionCategory.Movement;
const board = () => world.scoreboard.getObjective(BOARD);
const clock = () => world.scoreboard.getObjective("mm:altered_time");
const now = () => system.currentTick;
const dimension = () => world.getDimension(DIM);
const maximum = p => p.getDynamicProperty(LEVEL) ?? 0;
const member = id => live(run) ? run.party.find(m=>m.id === id) : undefined;
const debt = id => owed.find(m=>m.id === id);
const alive = p => p?.isValid && p.getComponent("minecraft:health")?.currentValue > 0;
let run, owed = [], ready = false, busy = false, settling = false, retryAt = 0, timer, quietAt = 0;
export const enabled = () => ready && world.getDynamicProperty(OPEN) === true && world.getDynamicProperty("mm:disablealterrealm") === false;
// True during a run and for ten seconds after, so music can stop itself.
export const inUse = () => Boolean(run || owed.length) || now() < quietAt;

function save() {
    world.setDynamicProperty(RECORD,run || owed.length ? JSON.stringify({run,owed}) : undefined);
}

function warn(error) {
    console.warn("[Alterrealm " + (run?.id ?? "idle") + " / " + (run?.phase ?? "inactive") + "] " + error);
}

function refuse(p, text) {
    if (!p.isValid) return;
    p.playSound("item.altered_key.fail");
    p.sendMessage("§c" + text);
}

// Nothing runs on a timer while the Alterrealm is empty.
function wake() {
    timer ??= system.runInterval(loop,1);
}

function stop(outcome, reason) {
    if (!finish(run,outcome,reason)) return;
    owed.push(...run.party);
    run.party = [];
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
    return enabled() && alive(p) && p.dimension.id !== DIM && !member(p.id) && !debt(p.id) &&
        !p.getDynamicProperty("mm:altered") && !p.hasTag(TAG) &&
        p.getComponent("minecraft:equippable").getEquipment("Mainhand")?.typeId === "mm:altered_key";
}

// Only the leader awaits chunk loading. Reserve the singleton before yielding.
// The dungeon and its spawn exist before a key or an inventory is touched.
async function start(p, level) {
    const id = Number(world.getDynamicProperty("mm:exp_serial") ?? 0) + 1;
    world.setDynamicProperty("mm:exp_serial",id);
    const coord = () => 130 + Math.round(Math.random()*50);
    const origin = {x:coord(), y:65, z:coord()};
    run = {id, phase:"generating", level, origin, party:[], cursor:0,
        region:region(origin,dimension().heightRange), dirty:false};
    save();
    busy = true;
    wake();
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
        await loadVault();
        await system.waitTicks(5);
        if (b.getScore("ms") !== id) throw Error("MineScape is missing or too old");
        if (b.getScore("mfs") !== id && level > 0) throw Error("Mob Far Scaling is off, so only Level 0 can be run");
        run.dirty = true;
        save();
        publishBounds();
        b.setScore("live",1);
        generate(run);
        publishBounds();
        save();
        run.spawn = await findSpawn();
        world.setDynamicProperty("mm:alter_location",run.spawn);
        if (!keyReady(p) || !validLevel(level,maximum(p))) throw Error("Keep holding the key until you are inside");
        await prepare(p,true);
        // The party keeps its own surroundings loaded. Only the arrival point stays.
        await loadCenter(run,[24]).catch(warn);
    } catch (error) {
        stop("technical",String(error));
        throw error;
    } finally { busy = false; }
}

async function findSpawn() {
    for (let i=0;;i++) {
        try { return spawnPoint(run); }
        catch (error) { if (i === 3) throw error; }
        await system.waitTicks(10);
    }
}

// MineScape and Bedrock Reimagined put their own things in order before the
// copy is made. This handshake is not admission and cannot spend a key.
async function prepare(p,leader) {
    const expected = run;
    if (p.hasTag("mm:exp_prepare")) throw Error("Already entering");
    p.addTag("mm:exp_prepare");
    try {
        await loadVault();
        requestSync(p,1);
        for (let i=0;i<40 && p.isValid && board().getScore(p) !== 2;i++) await system.waitTicks(1);
        if (!p.isValid || run !== expected || !keyReady(p) || board().getScore(p) !== 2 ||
            !validLevel(expected.level,maximum(p)) ||
            (leader ? run.phase !== "generating" : !canJoin(run,expected.id,expected.level,maximum(p),now())))
            throw Error("Keep holding the key until you are inside");
        admit(p);
    } finally {
        if (p.isValid) {
            p.removeTag("mm:exp_prepare");
            if (!member(p.id) && !debt(p.id)) board().removeParticipant(p);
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
    capture(m,p);
    run.party.push(m);
    try {
        save();
        keepBackup(m,p.name);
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
        p.teleport(run.spawn,{dimension:dimension()});
        if (p.dimension.id !== DIM) throw Error("Transport failed");
        if (leader) {
            run.revoidAt = now()+2400;
            world.setDynamicProperty("mm:revoid_spawn_countdown",2400);
        }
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
    if (!enabled()) return refuse(p,"The Alterrealm is closed. An operator can open it with /mm:alterrealmruns true.");
    if (!keyReady(p)) return refuse(p,"The key does nothing right now.");
    const existing = run;
    let level = existing?.level ?? 0;
    let body;
    if (existing) {
        if (existing.phase !== "accepting" || now() >= existing.joinUntil)
            return refuse(p,live(existing) ? "A run is already going. Try again once it is over." :
                "The last dungeon is still being cleared away. Try again in a few minutes.");
        if (level > maximum(p)) return refuse(p,"This run is Level "+level+". You have unlocked Level "+maximum(p)+".");
        body = "Level "+level+"\n"+Math.ceil((existing.joinUntil-now())/20)+"s left to join\nParty: "+existing.party.length;
    } else {
        if (maximum(p)>0) {
            const select = await new ModalFormData().title(TITLE)
                .textField("Level 0 to Level "+maximum(p),"Level 0",{defaultValue:String(maximum(p))})
                .submitButton("Continue").show(p);
            if (select.canceled) return;
            const input = String(select.formValues[0]).trim();
            if (!/^\d+$/.test(input) || !validLevel(Number(input),maximum(p)))
                return refuse(p,"Type a whole number from 0 to "+maximum(p)+".");
            level = Number(input);
        }
        body = "Level "+level;
    }
    body += "\n\nIf anyone in the party dies or leaves, the run is lost. You go back exactly as you came in, without the key.\nAccessory bags stay closed inside.";
    const confirm = await new ActionFormData().title(TITLE).body(body)
        .button(existing ? "Join" : "Enter").button("Cancel").show(p);
    if (confirm.canceled || confirm.selection !== 0) return;
    if (!keyReady(p) || existing !== run || !canJoin(run,existing?.id,level,maximum(p),now()))
        return refuse(p,"Too late. Your key was not used.");
    try {
        if (existing) await prepare(p,false);
        else await start(p,level);
    } catch (error) {
        warn("Entry: "+error);
        refuse(p,"You could not enter: "+String(error.message ?? error)+". Your key is not lost.");
    }
}

// Do not lose the existing Alterbeast time reward. Each kill contributes
// exactly the original twenty 10-tick increments to the common deadline.
export function extend(id,ticks) {
    if (!PLAYING.includes(run?.phase) || !member(id) || now() >= run.expires) return;
    run.expires += ticks;
}

function play() {
    const tick = now(), left = run.expires-tick;
    // Deaths, exits and disconnects arrive as events. The rest is looked at four times a second;
    // the countdown sounds need a remainder of 39 ticks, so the steps line up with that.
    if (left > 0 && left%5 !== 4) return;
    if (run.phase === "accepting" && tick >= run.joinUntil) {
        run.phase = "active";
        save();
        if (!owed.length) releaseVault();
    }
    const party = run.party.map(m=>world.getEntity(m.id));
    for (const p of party) {
        if (!alive(p) || p.dimension.id !== DIM || p.location.y <= 10 || !inside(p.location))
            return stop("failure","Departure, death or boundary breach");
    }
    if (left <= 0) return stop("success","Timer expired");
    if (run.revoidAt !== undefined) {
        const revoid = run.revoidAt-tick;
        world.setDynamicProperty("mm:revoid_spawn_countdown",Math.max(-1,revoid));
        if (revoid <= 0) {
            delete run.revoidAt;
            save();
            spawnRevoid(dimension(),run.spawn);
        }
    }
    for (const p of party) {
        clock().setScore(p,left);
        countdown(p,left);
    }
}

// Every stage is saved before the next begins, so a restart repeats at most one harmless step.
function resolve(m,p) {
    lock(p);
    if (m.stage === "restore") {
        try { restore(m,p); }
        catch (error) {
            // Nobody stays frozen forever. The copy made at entry is kept for /mm:alterrealmbackup.
            if ((m.tries = (m.tries ?? 0)+1) < 10) throw error;
            warn("Gave up restoring "+m.id+": "+error);
            p.sendMessage("§cYour items could not be put back. A copy from when you entered is safe: ask an operator to use /mm:alterrealmbackup \""+p.name+"\".");
            m.stuck = true;
        }
        m.stage = "merge";
        m.since = 0;
        save();
        requestSync(p,3);
        return;
    }
    if (m.stage === "return") {
        p.teleport(m.from,{dimension:world.getDimension(m.dimension)});
        if (p.dimension.id !== m.dimension) throw Error("Success return pending");
        m.stage = "companion";
        m.since = 0;
        save();
    }
    if (m.stage === "merge" || m.stage === "companion") {
        const stage = m.stage === "merge" ? 3 : 5;
        if (board().getScore(p) !== stage+1) {
            m.since = (m.since ?? 0)+1;
            if (board().getScore(p) !== stage || m.since%40 === 0) requestSync(p,stage);
            if (m.since < 400) return;
            warn("MineScape did not answer stage "+stage+" for "+m.id);
        }
        m.stage = "transport";
        save();
    }
    const won = m.outcome === "success";
    if (m.stage === "transport") {
        if (!won || p.dimension.id !== m.dimension) p.teleport(m.from,{dimension:world.getDimension(m.dimension)});
        if (p.dimension.id !== m.dimension) throw Error("Return pending for "+m.id);
        if (won && maximum(p) < m.level+5) p.setDynamicProperty(LEVEL,Math.min(2147483647,m.level+5));
        p.setDynamicProperty("mm:altered",false);
        p.setDynamicProperty("mm:alter_loc",undefined);
        p.setDynamicProperty("mm:alter_dim",undefined);
        clock().setScore(p,-1);
        p.startItemCooldown("power_item",0);
        m.stage = "retire";
        save();
    }
    settleBackup(m);
    board().removeParticipant(p);
    p.inputPermissions.setPermissionCategory(move,m.movement);
    p.removeTag(TAG);
    owed.splice(owed.indexOf(m),1);
    save();
    system.sendScriptEvent("mm:exp_done",p.id);
    p.playSound("alterrealm.return");
    p.runCommand("stopsound @s mob.revoid.chase");
    if (won) p.sendMessage("§aRun complete. You can now start Level "+maximum(p)+".");
    else if (m.outcome === "technical") p.sendMessage("§eThe run could not go on. You are back as you were, key included.");
    else if (!m.stuck) p.sendMessage("§cThe run is lost. You are back as you were, without the key.");
}

async function settle() {
    const here = owed.map(m=>[m,world.getEntity(m.id)]).filter(([,p])=>alive(p));
    if (!here.length) return;
    settling = true;
    try {
        if (here.some(([m])=>m.stage === "restore")) await loadVault();
        for (const [m,p] of here) {
            if (!alive(p)) continue;
            try { resolve(m,p); }
            catch (error) { warn("Pending recovery "+m.id+": "+error); retryAt = now()+40; }
        }
    } catch (error) {
        warn("Recovery paused: "+error);
        retryAt = now()+40;
    } finally { settling = false; }
}

async function sweep() {
    busy = true;
    try {
        if (run.dirty) await clean(run,save);
        else release();
        board().setScore("reserved",0);
        run = undefined;
        save();
    } catch (error) {
        warn("Cleanup paused: "+error);
        retryAt = now()+100;
    } finally { busy = false; }
}

function loop() {
    if (now()%20 === 0) for (const p of dimension().getPlayers()) if (!member(p.id) && !debt(p.id)) eject(p);
    if (owed.length && !settling && now() >= retryAt) settle();
    if (busy) return;
    if (PLAYING.includes(run?.phase)) {
        try { play(); }
        catch (error) { stop("technical","Controller: "+error); }
        return;
    }
    // Nobody may be standing in the dungeon while it is removed.
    if (run && now() >= retryAt && !owed.some(m=>world.getEntity(m.id)?.dimension.id === DIM)) sweep();
    // Players who left are settled when they return; playerSpawn wakes this again.
    if (!run && !settling && !owed.some(m=>world.getEntity(m.id))) {
        releaseVault();
        system.clearRun(timer);
        timer = undefined;
        quietAt = now()+200;
    }
}

system.beforeEvents.startup.subscribe(({customCommandRegistry})=>{
    customCommandRegistry.registerCommand({name:"mm:alterrealmruns",description:"Open or close Alterrealm runs. Stays set until changed.",
        permissionLevel:CommandPermissionLevel.GameDirectors,cheatsRequired:true,
        mandatoryParameters:[{name:"open",type:CustomCommandParamType.Boolean}]},(_,open)=>{
        system.run(()=>world.setDynamicProperty(OPEN,open));
        return {status:CustomCommandStatus.Success,message:open ? "Alterrealm runs are open." : "Alterrealm runs are closed. A run in progress can finish."};
    });
    customCommandRegistry.registerCommand({name:"mm:alterrealmbackup",
        description:"Place a player's items from when they last entered the Alterrealm in two barrels where you stand.",
        permissionLevel:CommandPermissionLevel.GameDirectors,cheatsRequired:true,
        mandatoryParameters:[{name:"player",type:CustomCommandParamType.String}]},({sourceEntity:p},name)=>{
        if (p?.typeId !== "minecraft:player") return {status:CustomCommandStatus.Failure,message:"Use this as a player."};
        system.run(()=>{
            try { p.sendMessage(placeBackup(name,p.dimension,p.location) ? "Placed the copy for "+name+"." : "There is no copy for "+name+"."); }
            catch (error) { p.sendMessage("§c"+String(error.message ?? error)); }
        });
        return {status:CustomCommandStatus.Success};
    });
});

world.afterEvents.worldLoad.subscribe(()=>{
    const data = world.getDynamicProperty(RECORD);
    if (data) ({run,owed} = JSON.parse(String(data)));
    if (!board()) world.scoreboard.addObjective(BOARD);
    board().setScore("live",0);
    board().setScore("reserved",run ? 1 : 0);
    ready = true;
    if (live(run)) stop("failure","Interrupted run");
    for (const p of world.getPlayers({tags:["mm:exp_prepare"]})) p.removeTag("mm:exp_prepare");
    if (run || owed.length) wake();
});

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
    if (toDimension.id === DIM && !debt(p.id)) eject(p);
});
world.afterEvents.playerSpawn.subscribe(({player:p})=>{
    p.removeTag("mm:exp_prepare");
    if (member(p.id)) stop("failure","Unexpected respawn");
    if (debt(p.id)) {
        retryAt = 0;
        // The dungeon may be gone already. Bring them out before their items go back.
        eject(p);
        wake();
    } else if (p.dimension.id === DIM && !p.getDynamicProperty("mm:altered")) eject(p);
    else if (p.hasTag(TAG)) {
        // A tag without a record would leave the player unable to act.
        p.removeTag(TAG);
        p.inputPermissions.setPermissionCategory(move,true);
    }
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

// These change something a lost run cannot undo: mana for good, skill XP, a caught mob, a bag's contents.
const lasting = id => /(?:_accessory_bag|backpack|:full_mob_net|:sky_star)$|:bonewick_lamp_/.test(id);
const escape = id => /:(?:.*waystone.*|.*warp_key.*|ender_chest|ender_pearl|chorus_fruit|nether_portal|portal|end_portal|end_gateway|ender_eye|end_portal_frame|nether_portal_frame|gateway_key|teleport_scroll|recall_potion)$/.test(id);
world.beforeEvents.itemUse.subscribe(e=>{
    const p = e.source, id = e.itemStack.typeId;
    if (locked(p)) { e.cancel = true; return; }
    if (!member(p.id)) return;
    if (lasting(id)) system.run(()=>{ if (p.isValid) p.onScreenDisplay.setActionBar("§cYou can't use this during a run."); });
    else if (!escape(id) && !e.itemStack.hasTag("mm:external_transport")) return;
    e.cancel = true;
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
        (!inside(e.block.location) || escape(e.block.typeId) || escape(e.itemStack?.typeId) || lasting(e.itemStack?.typeId) ||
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
    if ((!run || live(run)) && !owed.length || busy) return false;
    retryAt = 0;
    wake();
    return true;
}
